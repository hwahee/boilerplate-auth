/**
 * Profile pictures end to end: the real app on an ephemeral port, in-memory
 * database and blob store — the default picture a member signs up with, and
 * changing it through the API.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import type { ProfilePictures, User } from '@shared/domain/user';

import { buildApp, type SocketData } from '../app';
import { loadServerConfig } from '../config';
import { createContainer, type Container } from '../container';
import { silentLogger } from '../lib/log';
import { createMemoryBlobStore } from '../storage/memory';
import type { BlobStore } from '../storage/types';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

let container: Container;
let server: Bun.Server<SocketData>;
let baseUrl: string;
let alice: string;
let bob: string;

/** The memory store, with the keys it was given, so tests can see which folder bytes went to. */
const memoryBlobs = createMemoryBlobStore();
const storedKeys: string[] = [];
const blobs: BlobStore = {
  ...memoryBlobs,
  put(key, bytes, contentType) {
    storedKeys.push(key);
    return memoryBlobs.put(key, bytes, contentType);
  },
};

async function signUp(userId: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/sign-up`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId, displayName: userId }),
  });
  expect(response.status).toBe(201);
  return (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

async function me(cookie: string): Promise<User> {
  return (await (await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie } })).json()) as User;
}

async function upload(cookie: string, bytes: Uint8Array<ArrayBuffer> = PNG): Promise<string> {
  const form = new FormData();
  form.set('file', new File([bytes], 'me.png'));
  form.set('purpose', 'profile-pictures');
  const response = await fetch(`${baseUrl}/api/files`, {
    method: 'POST',
    body: form,
    headers: { cookie },
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function setPicture(cookie: string | null, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/me/picture`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  container = createContainer(
    loadServerConfig({
      APP_ENV: 'local',
      DB_DRIVER: 'memory',
      AUTH_DRIVER: 'dev',
      STORAGE_DRIVER: 'memory',
    }),
    { log: silentLogger, blobs },
  );
  server = Bun.serve({ port: 0, ...buildApp(container, { shuttingDown: false }) });
  baseUrl = String(server.url).replace(/\/$/, '');
  alice = await signUp('alice');
  bob = await signUp('bob');
});

afterAll(async () => {
  await server.stop(true);
  await container.dispose();
});

describe('default pictures', () => {
  test('a new member has one, and it loads as a PNG', async () => {
    const { pictureUrl } = await me(alice);
    expect(pictureUrl).toMatch(/^\/avatars\/[a-z0-9-]+\.png$/);
    const response = await fetch(`${baseUrl}${pictureUrl}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
  });

  test('only names on the list are served', async () => {
    for (const path of [
      '/avatars/not-a-picture.png',
      '/avatars/LICENSE.md',
      '/avatars/..%2F..%2Fpackage.json',
    ]) {
      expect((await fetch(`${baseUrl}${path}`)).status).toBe(404);
    }
  });
});

describe('PUT /api/auth/me/picture', () => {
  test('a default picture, then an upload, become the member’s picture', async () => {
    const preset = await setPicture(alice, { preset: 'koala' });
    expect(preset.status).toBe(200);
    expect(((await preset.json()) as ProfilePictures).default.url).toBe('/avatars/koala.png');
    expect((await me(alice)).pictureUrl).toBe('/avatars/koala.png');

    const id = await upload(alice);
    expect(storedKeys).toContain(`profile-pictures/${id}`);
    expect((await setPicture(alice, { fileId: id })).status).toBe(200);
    expect((await me(alice)).pictureUrl).toBe(`/files/${id}.png`);

    // Replaced and used nowhere else: the upload is deleted.
    expect((await setPicture(alice, { preset: 'fox' })).status).toBe(200);
    expect((await fetch(`${baseUrl}/files/${id}.png`)).status).toBe(404);
  });

  test('someone else’s upload is 403, a file that is not an image 400', async () => {
    expect((await setPicture(alice, { fileId: await upload(bob) })).status).toBe(403);
    const text = new TextEncoder().encode('hello');
    expect((await setPicture(alice, { fileId: await upload(alice, text) })).status).toBe(400);
  });

  test('a malformed body is 400, a service not joined 404, a guest 401', async () => {
    expect((await setPicture(alice, { preset: 'no-such-picture' })).status).toBe(400);
    expect((await setPicture(alice, { preset: 'fox', fileId: crypto.randomUUID() })).status).toBe(
      400,
    );
    expect((await setPicture(alice, { service: 'never-joined', preset: 'fox' })).status).toBe(404);
    expect((await setPicture(null, { preset: 'fox' })).status).toBe(401);
  });
});

describe('GET /api/auth/me/pictures and DELETE /api/auth/me/picture', () => {
  test('the member’s pictures; clearing a service not joined is 404', async () => {
    const response = await fetch(`${baseUrl}/api/auth/me/pictures`, { headers: { cookie: bob } });
    expect(response.status).toBe(200);
    expect(((await response.json()) as ProfilePictures).services).toEqual([]);

    const cleared = await fetch(`${baseUrl}/api/auth/me/picture?service=never-joined`, {
      method: 'DELETE',
      headers: { cookie: bob },
    });
    expect(cleared.status).toBe(404);
  });
});
