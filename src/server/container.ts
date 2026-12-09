/**
 * Composition root — a tiny, typed service container.
 *
 * Everything resolved through the container is a per-process SINGLETON:
 * the factory runs once (lazily, on first access) and the instance is
 * memoized. When a future service must be a singleton (a scheduler, a cache,
 * a metrics registry, …), register it here the same way — consumers never
 * construct services themselves.
 *
 * The container also owns driver selection (postgres vs memory persistence,
 * memory vs redis pub/sub, local vs S3 vs Google Drive file storage), so swapping infrastructure is invisible to
 * services and routes.
 */
import type { ServerConfig } from './config';
import { createPostgresDb, createPostgresUnitOfWork, type PostgresDb } from './db/postgres';
import { createHydraClient, type HydraClient } from './identity/hydra';
import { createLogger, type Logger } from './lib/log';
import { createPresenceStore, type PresenceStore } from './presence';
import { createPubSub, type PubSub } from './pubsub';
import { ChatGateway } from './realtime/chat-gateway';
import {
  createMemoryAuditLogRepository,
  createMemoryChatMessageRepository,
  createMemoryChatRoomRepository,
  createMemoryFileRepository,
  createMemoryTodoRepository,
  createMemoryUnitOfWork,
  createMemoryMembershipRepository,
  createMemoryUserRepository,
  MemoryStore,
} from './repositories/memory';
import {
  createPostgresAuditLogRepository,
  createPostgresChatMessageRepository,
  createPostgresChatRoomRepository,
  createPostgresFileRepository,
  createPostgresTodoRepository,
  createPostgresMembershipRepository,
  createPostgresUserRepository,
} from './repositories/postgres';
import type {
  AuditLogRepository,
  ChatMessageRepository,
  ChatRoomRepository,
  FileRepository,
  MembershipRepository,
  TodoRepository,
  UnitOfWork,
  UserRepository,
} from './repositories/types';
import { AuthService } from './services/auth-service';
import { ChatService } from './services/chat-service';
import { FileService } from './services/file-service';
import { ProfilePictureService } from './services/profile-picture-service';
import { IdentityService } from './services/identity-service';
import { TodoService } from './services/todo-service';
import { createBlobStore, type BlobStore } from './storage';

export interface Container {
  readonly config: ServerConfig;
  readonly log: Logger;
  todoService(): TodoService;
  authService(): AuthService;
  /** Answers the login / consent / logout requests Hydra hands this app. */
  identityService(): IdentityService;
  chatService(): ChatService;
  /** This process's chat sockets — one per process, like everything here. */
  chatGateway(): ChatGateway;
  /** Uploads: bytes in the blob store (STORAGE_DRIVER), the rest in the database. */
  fileService(): FileService;
  profilePictureService(): ProfilePictureService;
  pubsub(): PubSub;
  /** Health probe: is the persistence layer reachable? */
  dbPing(): Promise<boolean>;
  /** Closes every held resource (DB pool, pub/sub and presence connections). */
  dispose(): Promise<void>;
}

/** Memoizes a factory — the singleton primitive used for every service. */
function lazy<T>(factory: () => T): () => T {
  let created = false;
  let value: T;
  return () => {
    if (!created) {
      value = factory();
      created = true;
    }
    return value;
  };
}

export interface ContainerOverrides {
  log?: Logger;
  pubsub?: PubSub;
  presence?: PresenceStore;
  blobs?: BlobStore;
  /** Stands in for Hydra's admin API (tests); `null` = none configured. */
  hydra?: HydraClient | null;
}

export function createContainer(
  config: ServerConfig,
  overrides: ContainerOverrides = {},
): Container {
  const log = overrides.log ?? createLogger('app');

  // Persistence wiring, chosen once from configuration.
  let postgresCreated = false;
  const postgres = lazy<PostgresDb>(() => {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not configured');
    postgresCreated = true;
    return createPostgresDb(config.databaseUrl);
  });
  const memoryStore = lazy(() => new MemoryStore());

  const todoRepository = lazy<TodoRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresTodoRepository(postgres())
      : createMemoryTodoRepository(memoryStore()),
  );
  const userRepository = lazy<UserRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresUserRepository(postgres())
      : createMemoryUserRepository(memoryStore()),
  );
  const membershipRepository = lazy<MembershipRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresMembershipRepository(postgres())
      : createMemoryMembershipRepository(memoryStore()),
  );
  const auditLogRepository = lazy<AuditLogRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresAuditLogRepository(postgres())
      : createMemoryAuditLogRepository(memoryStore()),
  );
  const chatRoomRepository = lazy<ChatRoomRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresChatRoomRepository(postgres())
      : createMemoryChatRoomRepository(memoryStore()),
  );
  const chatMessageRepository = lazy<ChatMessageRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresChatMessageRepository(postgres())
      : createMemoryChatMessageRepository(memoryStore()),
  );
  const fileRepository = lazy<FileRepository>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresFileRepository(postgres())
      : createMemoryFileRepository(memoryStore()),
  );
  const unitOfWork = lazy<UnitOfWork>(() =>
    config.dbDriver === 'postgres'
      ? createPostgresUnitOfWork(postgres())
      : createMemoryUnitOfWork(memoryStore()),
  );

  const pubsub = lazy<PubSub>(() => overrides.pubsub ?? createPubSub(config));
  const presence = lazy<PresenceStore>(() => overrides.presence ?? createPresenceStore(config));

  const todoService = lazy(
    () =>
      new TodoService({
        todos: todoRepository(),
        auditLogs: auditLogRepository(),
        uow: unitOfWork(),
        events: pubsub(),
      }),
  );

  const authService = lazy(
    () =>
      new AuthService({
        users: userRepository(),
        auditLogs: auditLogRepository(),
        uow: unitOfWork(),
        pictures: profilePictureService(),
      }),
  );

  const identityService = lazy(
    () =>
      new IdentityService({
        hydra: overrides.hydra === undefined ? createHydraClient(config) : overrides.hydra,
        users: userRepository(),
        memberships: membershipRepository(),
        pictures: profilePictureService(),
      }),
  );

  const chatService = lazy(
    () =>
      new ChatService({
        rooms: chatRoomRepository(),
        messages: chatMessageRepository(),
        users: userRepository(),
        uow: unitOfWork(),
        events: pubsub(),
      }),
  );

  const chatGateway = lazy(
    () =>
      new ChatGateway({
        config,
        chat: chatService(),
        presence: presence(),
        events: pubsub(),
        log,
      }),
  );

  const fileService = lazy(
    () =>
      new FileService({
        files: fileRepository(),
        blobs: overrides.blobs ?? createBlobStore(config),
        config,
        log,
      }),
  );

  const profilePictureService = lazy(
    () =>
      new ProfilePictureService({
        users: userRepository(),
        memberships: membershipRepository(),
        files: fileService(),
        config,
        log,
      }),
  );

  return {
    config,
    log,
    todoService,
    authService,
    identityService,
    profilePictureService,
    chatService,
    chatGateway,
    fileService,
    pubsub,
    async dbPing() {
      if (config.dbDriver === 'memory') return true;
      return postgres().ping();
    },
    async dispose() {
      await pubsub().close();
      await presence().close();
      if (postgresCreated) await postgres().close();
    },
  };
}
