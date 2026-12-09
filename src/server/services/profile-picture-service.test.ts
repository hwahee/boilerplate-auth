import { beforeEach, describe, expect, test } from 'bun:test';

import { nowUtc } from '@shared/time';
import { ValidationError } from '@shared/validation';

import { ForbiddenError, NotFoundError } from '../lib/errors';
import { silentLogger } from '../lib/log';
import {
  createMemoryFileRepository,
  createMemoryMembershipRepository,
  createMemoryUserRepository,
  MemoryStore,
} from '../repositories/memory';
import { createMemoryBlobStore } from '../storage/memory';
import { FileService } from './file-service';
import { ProfilePictureService } from './profile-picture-service';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const TEXT = new TextEncoder().encode('not an image');

let store: MemoryStore;
let files: FileService;
let pictures: ProfilePictureService;

function makePictures(publicUrl: string | undefined) {
  return new ProfilePictureService({
    users: createMemoryUserRepository(store),
    memberships: createMemoryMembershipRepository(store),
    files,
    config: { publicUrl },
    log: silentLogger,
  });
}

const uploadAs = async (ownerId: string, bytes: Uint8Array<ArrayBuffer> = PNG) =>
  (await files.upload({ name: 'me.png', bytes, ownerId, purpose: 'profile-pictures' })).id;

beforeEach(async () => {
  store = new MemoryStore();
  files = new FileService({
    files: createMemoryFileRepository(store),
    blobs: createMemoryBlobStore(),
    config: { uploadMaxBytes: 1024, cdnBaseUrl: undefined },
    log: silentLogger,
  });
  pictures = makePictures('https://auth.test');
  await createMemoryUserRepository(store).insert({
    id: 'alice',
    displayName: 'Alice',
    bio: null,
    picture: 'preset:fox',
    createdAt: nowUtc(),
  });
  const memberships = createMemoryMembershipRepository(store);
  await memberships.ensure('alice', 'todo');
  await memberships.ensure('alice', 'chat');
});

describe('ProfilePictureService — reading', () => {
  test('the member’s own picture, and every joined service on it until it has its own', async () => {
    expect(await pictures.picturesOf('alice')).toEqual({
      default: { preset: 'fox', url: '/avatars/fox.png' },
      services: [
        { id: 'todo', picture: null },
        { id: 'chat', picture: null },
      ],
    });
  });

  test('the claim is the service’s own picture, else the member’s, as an absolute address', async () => {
    await pictures.set('alice', { service: 'todo', preset: 'koala' });
    expect(await pictures.claimFor('alice', 'todo')).toBe('https://auth.test/avatars/koala.png');
    expect(await pictures.claimFor('alice', 'chat')).toBe('https://auth.test/avatars/fox.png');
    expect(await pictures.claimFor('alice', 'never-joined')).toBe(
      'https://auth.test/avatars/fox.png',
    );
  });

  test('no claim without a way to make the address absolute, or without a member', async () => {
    expect(await makePictures(undefined).claimFor('alice', 'todo')).toBeNull();
    expect(await pictures.claimFor('ghost', 'todo')).toBeNull();
  });
});

describe('ProfilePictureService — changing', () => {
  test('an upload of the member’s own becomes their picture, at its file address', async () => {
    const id = await uploadAs('alice');
    const result = await pictures.set('alice', { fileId: id });
    expect(result.default).toEqual({ fileId: id, url: `/files/${id}.png` });
    expect(await pictures.claimFor('alice', 'todo')).toBe(`https://auth.test/files/${id}.png`);
  });

  test('someone else’s upload is forbidden, a file that is not an image is invalid', async () => {
    await expect(pictures.set('alice', { fileId: await uploadAs('bob') })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      pictures.set('alice', { fileId: await uploadAs('alice', TEXT) }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(store.users.get('alice')?.picture).toBe('preset:fox');
  });

  test('a service the member has not joined is not found', async () => {
    await expect(
      pictures.set('alice', { service: 'never-joined', preset: 'koala' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(pictures.clear('alice', 'never-joined')).rejects.toBeInstanceOf(NotFoundError);
  });

  test('clearing a service’s picture puts it back on the member’s own', async () => {
    await pictures.set('alice', { service: 'todo', preset: 'koala' });
    const result = await pictures.clear('alice', 'todo');
    expect(result.services).toContainEqual({ id: 'todo', picture: null });
  });

  test('a replaced upload is deleted, unless it is still used elsewhere', async () => {
    const id = await uploadAs('alice');
    await pictures.set('alice', { fileId: id });
    await pictures.set('alice', { service: 'todo', fileId: id });

    await pictures.set('alice', { preset: 'koala' });
    expect(store.files.has(id)).toBe(true); // still todo's picture

    await pictures.clear('alice', 'todo');
    expect(store.files.has(id)).toBe(false);
  });

  test('a picture whose file was deleted shows a default picture instead', async () => {
    const id = await uploadAs('alice');
    await pictures.set('alice', { fileId: id });
    await files.delete(id, { kind: 'member', userId: 'alice' });
    expect((await pictures.picturesOf('alice')).default.url).toStartWith('/avatars/');
  });
});
