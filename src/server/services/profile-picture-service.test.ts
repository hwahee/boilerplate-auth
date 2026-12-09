import { beforeEach, describe, expect, test } from 'bun:test';

import { avatarPresetPath, isAvatarPreset } from '@shared/domain/avatar-presets';
import { nowUtc } from '@shared/time';
import { ValidationError } from '@shared/validation';

import { ForbiddenError, UnauthorizedError } from '../lib/errors';
import { silentLogger } from '../lib/log';
import {
  createMemoryFileRepository,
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
});

describe('ProfilePictureService — reading', () => {
  test('a default picture is served from this server', async () => {
    expect(await pictures.urlOf('preset:fox')).toBe('/avatars/fox.png');
  });

  test('the claim is the member’s picture as an absolute address', async () => {
    expect(await pictures.claimFor('alice')).toBe('https://auth.test/avatars/fox.png');
  });

  test('no claim without a way to make the address absolute, or without a member', async () => {
    expect(await makePictures(undefined).claimFor('alice')).toBeNull();
    expect(await pictures.claimFor('ghost')).toBeNull();
  });

  test('a picture that can no longer be shown falls back to a default one, the same every time', async () => {
    const urls = await Promise.all(
      ['preset:no-such-animal', `file:${crypto.randomUUID()}`, `file:${crypto.randomUUID()}`].map(
        (ref) => pictures.urlOf(ref as `preset:${string}`),
      ),
    );
    for (const url of urls) {
      expect(isAvatarPreset(url.replace(/^\/avatars\/(.+)\.png$/, '$1'))).toBe(true);
    }
    expect(await pictures.urlOf('preset:no-such-animal')).toBe(urls[0] ?? '');
  });

  test('those fallbacks are spread over the default pictures, not one fixed picture', async () => {
    const urls = new Set(
      await Promise.all(
        Array.from({ length: 40 }, () => pictures.urlOf(`file:${crypto.randomUUID()}`)),
      ),
    );
    expect(urls.size).toBeGreaterThan(10);
  });
});

describe('ProfilePictureService — changing', () => {
  test('a default picture becomes the member’s picture', async () => {
    await pictures.set('alice', { preset: 'koala' });
    expect(await pictures.claimFor('alice')).toBe(`https://auth.test${avatarPresetPath('koala')}`);
  });

  test('an upload of the member’s own becomes their picture, at its file address', async () => {
    const id = await uploadAs('alice');
    await pictures.set('alice', { fileId: id });
    expect(store.users.get('alice')?.picture).toBe(`file:${id}`);
    expect(await pictures.claimFor('alice')).toBe(`https://auth.test/files/${id}.png`);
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

  test('no member, no picture', async () => {
    await expect(pictures.set('ghost', { preset: 'koala' })).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  test('a replaced upload is deleted; setting the same one again keeps it', async () => {
    const id = await uploadAs('alice');
    await pictures.set('alice', { fileId: id });
    await pictures.set('alice', { fileId: id });
    expect(store.files.has(id)).toBe(true);

    await pictures.set('alice', { preset: 'koala' });
    expect(store.files.has(id)).toBe(false);
  });

  test('a picture whose file was deleted shows a default picture instead', async () => {
    const id = await uploadAs('alice');
    await pictures.set('alice', { fileId: id });
    await files.delete(id, { kind: 'member', userId: 'alice' });
    expect(await pictures.claimFor('alice')).toStartWith('https://auth.test/avatars/');
  });
});
