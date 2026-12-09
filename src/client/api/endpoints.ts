/**
 * ═══════════════════════════════════════════════════════════════════════════
 * API CATALOG — every server endpoint the client uses, in ONE place.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Conventions (shared with the server, see src/shared/api):
 *   - List endpoints take `page`, `pageSize`, `sortBy`, `sortOrder` plus
 *     endpoint-specific flat filter params, and return the `Page<T>` envelope.
 *   - Errors always arrive as `{ error: { code, message, details? } }` and are
 *     surfaced as `ApiRequestError` (src/client/api/http.ts).
 *   - All timestamps are UTC ISO strings; format them for display with
 *     `formatUtcInTimeZone` (@shared/time) — never re-interpret on the client.
 *
 * Adding an endpoint? Define it here with a doc comment like the ones below;
 * components must import from this module (or the query hooks built on it in
 * ./queries.ts), never call `fetch` directly.
 */
import type { Page } from '@shared/api/pagination';
import type {
  ChatHistory,
  ChatHistoryQuery,
  ChatMessage,
  SendChatMessageInput,
} from '@shared/domain/chat';
import {
  UPLOAD_FIELD,
  UPLOAD_PURPOSE_FIELD,
  type FilePurpose,
  type StoredFile,
} from '@shared/domain/file';
import type { Sitemap } from '@shared/domain/sitemap';
import type { CreateTodoInput, Todo, TodoListQuery, UpdateTodoInput } from '@shared/domain/todo';
import type {
  LoginInput,
  LoginResumption,
  LogoutRequestInfo,
  ProfilePictures,
  SetPictureInput,
  SignInResult,
  SignUpInput,
  User,
} from '@shared/domain/user';

import { ApiRequestError, apiFetch } from './http';

/** The client may send a partial list query; the server applies the defaults. */
export type TodoListQueryInput = Partial<TodoListQuery>;

export const todosApi = {
  /**
   * `GET /api/todos`
   *
   * Paginated todo list.
   * - Filters: `status` ('open' | 'done'), `q` (case-insensitive title search)
   * - Sort:    `sortBy` ('createdAt' | 'title') + `sortOrder` ('asc' | 'desc')
   * - Returns: `Page<Todo>` — `items`, `page`, `pageSize`, `totalItems`,
   *            `totalPages`, `hasNextPage`
   */
  list(query: TodoListQueryInput = {}): Promise<Page<Todo>> {
    return apiFetch('/api/todos', { searchParams: query });
  },

  /**
   * `GET /api/todos/:id`
   *
   * Single todo by id.
   * - Errors: 404 `NOT_FOUND` when the id does not exist.
   */
  get(id: string): Promise<Todo> {
    return apiFetch(`/api/todos/${id}`);
  },

  /**
   * `POST /api/todos`
   *
   * Creates a todo (status starts as 'open').
   * - Body:   `{ title: string }` — 1–200 chars, not blank.
   * - Errors: 400 `VALIDATION_ERROR` with issue details.
   * - Returns 201 with the created `Todo`.
   */
  create(input: CreateTodoInput): Promise<Todo> {
    return apiFetch('/api/todos', { method: 'POST', body: input });
  },

  /**
   * `PATCH /api/todos/:id`
   *
   * Partial update; at least one of `title` / `status` must be present.
   * - Errors: 400 `VALIDATION_ERROR`, 404 `NOT_FOUND`.
   * - Returns the updated `Todo`.
   */
  update(id: string, patch: UpdateTodoInput): Promise<Todo> {
    return apiFetch(`/api/todos/${id}`, { method: 'PATCH', body: patch });
  },

  /**
   * `DELETE /api/todos/:id`
   *
   * Deletes a todo.
   * - Errors: 404 `NOT_FOUND`.
   * - Returns 204 (void).
   */
  remove(id: string): Promise<void> {
    return apiFetch(`/api/todos/${id}`, { method: 'DELETE' });
  },
};

/**
 * Sign-in. The session travels as an httpOnly cookie the browser sends on its
 * own (same-origin), so none of these calls handle a token.
 *
 * These endpoints exist only when the server runs with `AUTH_DRIVER=dev`;
 * otherwise every one of them answers 404 `NOT_FOUND`.
 */
export const authApi = {
  /**
   * `POST /api/auth/sign-up`
   *
   * Registers a member — no password, by design — and signs them in.
   * - Body:   `{ userId, displayName, bio?, loginChallenge? }` — id: 1–50 chars
   *           of `a-z`, `0-9`, `_`, `-`; nickname: 1–30 chars, not blank; bio:
   *           up to 500 chars (blank counts as left out); `loginChallenge` when a
   *           service sent the visitor here.
   * - Errors: 400 `VALIDATION_ERROR`, 409 `CONFLICT` when the id is taken.
   * - Returns 201 with `{ user, redirectTo }` and sets the session cookie;
   *   `redirectTo` is where to send the browser to finish a service's sign-in.
   */
  signUp(input: SignUpInput): Promise<SignInResult> {
    return apiFetch('/api/auth/sign-up', { method: 'POST', body: input });
  },

  /**
   * `POST /api/auth/login`
   *
   * Signs in by a registered user id alone (development stage). Never
   * creates a member.
   * - Body:   `{ userId, loginChallenge? }`.
   * - Errors: 400 `VALIDATION_ERROR`, 404 `NOT_FOUND` when no member has that
   *           id (or the service's sign-in request expired).
   * - Returns `{ user, redirectTo }` and sets the session cookie.
   */
  login(input: LoginInput): Promise<SignInResult> {
    return apiFetch('/api/auth/login', { method: 'POST', body: input });
  },

  /**
   * `POST /api/auth/login/resume`
   *
   * A service sent the visitor to sign in (`login_challenge` on the page URL).
   * - Body:   `{ loginChallenge }`.
   * - Errors: 404 `NOT_FOUND` when the request expired or no Hydra is configured.
   * - Returns `{ redirectTo }` when no page is needed (already signed in), else
   *   `{ redirectTo: null, service }` — sign in on the page, for that service.
   */
  resumeLogin(loginChallenge: string): Promise<LoginResumption> {
    return apiFetch('/api/auth/login/resume', { method: 'POST', body: { loginChallenge } });
  },

  /**
   * `GET /api/auth/logout-request`
   *
   * Who a service's sign-out request (`logout_challenge`) is for.
   * - Errors: 404 `NOT_FOUND` when the request expired or no Hydra is configured.
   * - Returns `{ displayName, confirmed }` — `confirmed` when the member
   *   already confirmed on this app's page, so it is not asked twice.
   */
  logoutRequest(logoutChallenge: string): Promise<LogoutRequestInfo> {
    return apiFetch('/api/auth/logout-request', {
      searchParams: { logout_challenge: logoutChallenge },
    });
  },

  /**
   * `GET /api/auth/me`
   *
   * The signed-in user.
   * - Returns `null` when signed out (the server's 401 `UNAUTHORIZED`).
   */
  async me(): Promise<User | null> {
    try {
      return await apiFetch<User>('/api/auth/me');
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'UNAUTHORIZED') return null;
      throw error;
    }
  },

  /**
   * `GET /api/auth/me/pictures`
   *
   * The member's own profile picture, and each joined service's own one
   * (`null`: that service shows the member's own).
   * - Errors: 401 `UNAUTHORIZED` when signed out.
   */
  pictures(): Promise<ProfilePictures> {
    return apiFetch('/api/auth/me/pictures');
  },

  /**
   * `PUT /api/auth/me/picture`
   *
   * Sets a profile picture: a default one (`preset`) or an image the member
   * uploaded (`fileId`, from `POST /api/files`). With `service`, only that
   * service's; without, the member's own. A replaced upload no longer used
   * anywhere is deleted.
   * - Errors: 400 `VALIDATION_ERROR` (unknown preset, not an image),
   *           403 `FORBIDDEN` (someone else's upload), 404 `NOT_FOUND`
   *           (a service not joined, or no such file).
   * - Returns the updated `ProfilePictures`.
   */
  setPicture(input: SetPictureInput): Promise<ProfilePictures> {
    return apiFetch('/api/auth/me/picture', { method: 'PUT', body: input });
  },

  /**
   * `DELETE /api/auth/me/picture?service=`
   *
   * The service shows the member's own picture again.
   * - Errors: 404 `NOT_FOUND` for a service not joined.
   * - Returns the updated `ProfilePictures`.
   */
  clearServicePicture(service: string): Promise<ProfilePictures> {
    return apiFetch('/api/auth/me/picture', { method: 'DELETE', searchParams: { service } });
  },

  /**
   * `POST /api/auth/logout`
   *
   * Signs out of this app (clears the session cookie); succeeds when already
   * signed out. With a service's `logoutChallenge`, also ends the sign-in
   * every service shares.
   * - Returns 204 without a challenge, `{ redirectTo }` with one.
   */
  logout(logoutChallenge?: string): Promise<{ redirectTo: string } | undefined> {
    return apiFetch('/api/auth/logout', {
      method: 'POST',
      ...(logoutChallenge === undefined ? {} : { body: { logoutChallenge } }),
    });
  },
};

/**
 * Chat rooms — the HTTP half: catching up and sending. New messages and who
 * is in a room arrive over the `/ws/chat` socket instead, which the chat core
 * (src/client/chat) manages; features use its hooks (`useChatRoomState`, `useChatRoomActions`) rather than
 * calling these directly.
 */
export const chatApi = {
  /**
   * `GET /api/chat/rooms/:roomId/messages`
   *
   * The room's backlog, oldest first: its latest messages, as many and as far
   * back as the room's policy allows. Not the page/pageSize convention —
   * messages keep arriving, so the cursor is a message number.
   * - Query:  `after` — only messages with a higher `seq` (catching up after a reconnect).
   * - Errors: 400 `VALIDATION_ERROR`, 404 `NOT_FOUND` for an unknown room.
   * - Returns `{ items: ChatMessage[] }`.
   */
  history(roomId: string, query: ChatHistoryQuery = {}): Promise<ChatHistory> {
    return apiFetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
      searchParams: query,
    });
  },

  /**
   * `POST /api/chat/rooms/:roomId/messages`
   *
   * Sends a message; everyone in the room receives it over `/ws/chat`. Open to
   * guests, who name themselves with their tab's guest id.
   * - Body:   `{ text: string, guestId?: string }` — text 1–1000 chars, not
   *           blank; `guestId` (6 hex chars) required when not signed in.
   * - Errors: 400 `VALIDATION_ERROR`, 404 `NOT_FOUND`.
   * - Returns 201 with the stored `ChatMessage` (`seq` = the room's next number).
   */
  send(roomId: string, input: SendChatMessageInput): Promise<ChatMessage> {
    return apiFetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
      method: 'POST',
      body: input,
    });
  },
};

/**
 * Uploaded files. A file never changes after upload, and `StoredFile.url` is
 * where to load it — on the CDN when the server has one configured — so it
 * goes straight into `<img src>` or a link.
 */
export const filesApi = {
  /**
   * `POST /api/files`
   *
   * Uploads one file. Members only.
   * - Body:   multipart/form-data with the file in the `file` field, and
   *           optionally what it is for in `purpose` (one of `FILE_PURPOSES`;
   *           `attachments` when left out).
   * - Errors: 400 `VALIDATION_ERROR` (no file, empty, or an unknown purpose),
   *           401 `UNAUTHORIZED`
   *           for a guest, 413 `PAYLOAD_TOO_LARGE` with `details.maxBytes`.
   * - Returns 201 with the `StoredFile`. Its `contentType` is what the server
   *   found in the bytes: a known image format, or `application/octet-stream`
   *   (served as a download).
   */
  upload(file: File, purpose?: FilePurpose): Promise<StoredFile> {
    const form = new FormData();
    form.set(UPLOAD_FIELD, file);
    if (purpose) form.set(UPLOAD_PURPOSE_FIELD, purpose);
    return apiFetch('/api/files', { method: 'POST', body: form });
  },

  /**
   * `DELETE /api/files/:id`
   *
   * Deletes a file one uploaded. A CDN may keep serving its copy for a while.
   * - Errors: 401 `UNAUTHORIZED`, 403 `FORBIDDEN` for another member's file,
   *           404 `NOT_FOUND`.
   * - Returns 204 (void).
   */
  remove(id: string): Promise<void> {
    return apiFetch(`/api/files/${id}`, { method: 'DELETE' });
  },
};

export const sitemapApi = {
  /**
   * `GET /sitemap.json`
   *
   * The service directory rendered by the footer's "Other Services" column.
   * Served straight from `public/sitemap.json`, so the list changes with a
   * data edit — no client code involved.
   * - Errors: 404 `NOT_FOUND` when the file is absent (the footer then just
   *   renders without that column).
   * - Returns: `Sitemap` — `{ services: [{ name, url, description? }] }`
   */
  get(): Promise<Sitemap> {
    return apiFetch('/sitemap.json');
  },
};
