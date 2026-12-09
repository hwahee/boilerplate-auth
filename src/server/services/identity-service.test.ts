import { beforeEach, describe, expect, test } from 'bun:test';

import { nowUtc } from '@shared/time';

import { createFakeHydra } from '../identity/fake-hydra';
import { NotFoundError } from '../lib/errors';
import {
  createMemoryMembershipRepository,
  createMemoryUserRepository,
  MemoryStore,
} from '../repositories/memory';
import { IdentityService } from './identity-service';

/** The picture claim as a stub: which member, for which service. */
const pictures = {
  claimFor: (userId: string, service: string) =>
    Promise.resolve(`https://auth.test/${userId}/${service}.png`),
};

let store: MemoryStore;
let hydra: ReturnType<typeof createFakeHydra>;
let service: IdentityService;

beforeEach(async () => {
  store = new MemoryStore();
  hydra = createFakeHydra();
  const users = createMemoryUserRepository(store);
  service = new IdentityService({
    hydra,
    users,
    memberships: createMemoryMembershipRepository(store),
    pictures,
  });
  await users.insert({
    id: 'alice',
    displayName: 'Alice',
    bio: null,
    picture: 'preset:fox',
    createdAt: nowUtc(),
  });
});

const servicesOf = async (userId: string) =>
  (await createMemoryMembershipRepository(store).listOf(userId)).map(({ service }) => service);

describe('IdentityService — login', () => {
  test('someone Hydra remembers goes straight back, joining the service', async () => {
    const challenge = hydra.startLogin({ clientId: 'todo-app', rememberedAs: 'alice' });
    const resumed = await service.resumeLogin(challenge);
    expect(resumed.redirectTo).toContain(challenge);
    expect(hydra.answers.get(challenge)).toEqual({ subject: 'alice' });
    expect(await servicesOf('alice')).toEqual(['todo-app']);
  });

  test('a member signed in here goes straight back too', async () => {
    const challenge = hydra.startLogin();
    const resumed = await service.resumeLogin(challenge, 'alice');
    expect(resumed.redirectTo).not.toBeNull();
    expect(hydra.answers.get(challenge)).toEqual({ subject: 'alice' });
  });

  test('otherwise the page asks, naming the service', async () => {
    const challenge = hydra.startLogin({ clientId: 'todo-app', clientName: 'Todo App' });
    expect(await service.resumeLogin(challenge)).toEqual({
      redirectTo: null,
      service: { id: 'todo-app', name: 'Todo App' },
      appearance: {},
    });
    // A session naming a member that no longer exists doesn't count.
    expect((await service.resumeLogin(challenge, 'ghost')).redirectTo).toBeNull();
    expect(hydra.answers.has(challenge)).toBe(false);
  });

  test('the page looks the way the service asked on its authorization request', async () => {
    const challenge = hydra.startLogin({
      requestUrl: 'http://hydra.test/oauth2/auth?client_id=todo-app&theme=dark&ui_locales=ko',
    });
    const resumption = await service.resumeLogin(challenge);
    expect(resumption.redirectTo === null && resumption.appearance).toEqual({
      theme: 'dark',
      locale: 'ko',
    });
  });

  test('signing in on the page answers the request and joins the service once', async () => {
    const first = hydra.startLogin({ clientId: 'chat-app' });
    await service.completeLogin(first, 'alice');
    const second = hydra.startLogin({ clientId: 'chat-app' });
    await service.completeLogin(second, 'alice');
    expect(await servicesOf('alice')).toEqual(['chat-app']);
  });

  test('a request answered once is gone', async () => {
    const challenge = hydra.startLogin();
    await service.completeLogin(challenge, 'alice');
    await expect(service.completeLogin(challenge, 'alice')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('IdentityService — consent and logout', () => {
  test("consent is granted as asked, with the nickname and the service's picture as claims", async () => {
    const challenge = hydra.startConsent('alice', ['openid', 'profile'], 'todo-app');
    await service.consent(challenge);
    expect(hydra.answers.get(challenge)).toEqual({
      scope: ['openid', 'profile'],
      audience: [],
      idToken: { name: 'Alice', picture: 'https://auth.test/alice/todo-app.png' },
    });
  });

  test('without an absolute picture address the picture claim is left out', async () => {
    const alone = new IdentityService({
      hydra,
      users: createMemoryUserRepository(store),
      memberships: createMemoryMembershipRepository(store),
      pictures: { claimFor: () => Promise.resolve(null) },
    });
    const challenge = hydra.startConsent('alice');
    await alone.consent(challenge);
    expect(hydra.answers.get(challenge)).toMatchObject({ idToken: { name: 'Alice' } });
    expect(hydra.answers.get(challenge)).not.toHaveProperty('idToken.picture');
  });

  test('the logout request names who is signing out, and whether it was confirmed here', async () => {
    const asked = hydra.startLogout({ subject: 'alice' });
    expect(await service.logoutRequest(asked)).toEqual({
      displayName: 'Alice',
      confirmed: false,
      appearance: {},
    });

    const confirmed = hydra.startLogout({
      subject: 'alice',
      requestUrl: service.confirmedLogoutUrl(),
    });
    expect((await service.logoutRequest(confirmed)).confirmed).toBe(true);

    const unknown = hydra.startLogout({ subject: null });
    expect(await service.logoutRequest(unknown)).toEqual({
      displayName: null,
      confirmed: false,
      appearance: {},
    });

    const styled = hydra.startLogout({
      subject: 'alice',
      requestUrl: '/oauth2/sessions/logout?design=office&ui_locales=en',
    });
    expect((await service.logoutRequest(styled)).appearance).toEqual({
      design: 'office',
      locale: 'en',
    });

    // A service that hasn't taken the skin rename still sends the old name.
    const renamed = hydra.startLogout({
      subject: 'alice',
      requestUrl: '/oauth2/sessions/logout?design=b',
    });
    expect((await service.logoutRequest(renamed)).appearance).toEqual({ design: 'contrast' });
  });

  test('without Hydra the flows are 404 and a confirmed sign-out ends on /logged-out', async () => {
    const alone = new IdentityService({
      hydra: null,
      users: createMemoryUserRepository(store),
      memberships: createMemoryMembershipRepository(store),
      pictures,
    });
    await expect(alone.resumeLogin('login-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(alone.confirmedLogoutUrl()).toBe('/logged-out');
  });
});
