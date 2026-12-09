/**
 * Completing the OIDC flows Hydra hands to this app — pure of HTTP concerns.
 *
 * Hydra asks three questions, each carrying a one-time challenge: who is
 * signing in (login), may the service know them (consent), and sign them out
 * (logout). This service answers with members from this app's database; the
 * pages (/login, /sign-up, /logout) only collect what a member types.
 */
import { appearanceFromParams } from '@shared/domain/appearance';
import type { LoginResumption, LogoutRequestInfo } from '@shared/domain/user';

import type { HydraClient } from '../identity/hydra';
import { NotFoundError } from '../lib/errors';
import type { MembershipRepository, UserRepository } from '../repositories/types';
import type { ProfilePictureService } from './profile-picture-service';

interface IdentityServiceDeps {
  /** `null` when no Hydra is configured: the flows below then answer 404. */
  hydra: HydraClient | null;
  users: UserRepository;
  memberships: MembershipRepository;
  pictures: Pick<ProfilePictureService, 'claimFor'>;
}

/**
 * Query parameter a sign-out carries through Hydra when the member already
 * confirmed it on this app's page, so the logout page doesn't ask twice.
 * Hydra ignores parameters it doesn't know and hands back the URL as is.
 */
const CONFIRMED_PARAM = 'confirmed';

/** The query of a URL Hydra hands back as requested (it may be relative). */
function queryOf(requestUrl: string): URLSearchParams {
  return new URL(requestUrl, 'http://hydra.invalid').searchParams;
}

export class IdentityService {
  constructor(private readonly deps: IdentityServiceDeps) {}

  private hydra(): HydraClient {
    if (!this.deps.hydra) throw new NotFoundError('identity provider', 'hydra');
    return this.deps.hydra;
  }

  /**
   * A service sent someone to sign in. When Hydra already remembers them, or
   * they are signed in to this app, they go straight back — no page.
   * Otherwise the page asks, tells them which service they are going to, and
   * looks the way that service asked (@shared/domain/appearance).
   */
  async resumeLogin(challenge: string, signedInUserId?: string): Promise<LoginResumption> {
    const request = await this.hydra().getLoginRequest(challenge);
    if (request.skip) {
      return { redirectTo: await this.finishLogin(challenge, request.clientId, request.subject) };
    }
    if (signedInUserId !== undefined && (await this.deps.users.findById(signedInUserId))) {
      return { redirectTo: await this.finishLogin(challenge, request.clientId, signedInUserId) };
    }
    return {
      redirectTo: null,
      service: { id: request.clientId, name: request.clientName },
      appearance: appearanceFromParams(queryOf(request.requestUrl)),
    };
  }

  /** The member signed in (or up) on the page: hand them back to the service. */
  async completeLogin(challenge: string, userId: string): Promise<string> {
    const request = await this.hydra().getLoginRequest(challenge);
    return this.finishLogin(challenge, request.clientId, userId);
  }

  /** First sign-in to a service is joining it (one person, many services). */
  private async finishLogin(challenge: string, service: string, userId: string): Promise<string> {
    await this.deps.memberships.ensure(userId, service);
    return this.hydra().acceptLogin(challenge, userId);
  }

  /**
   * No consent screen: the services are our own, and may know who signed in.
   * The id_token carries the standard `name` (the nickname) and `picture`
   * claims — the picture this service shows for the member: its own when
   * they set one, else theirs (profile-picture-service.ts).
   */
  async consent(challenge: string): Promise<string> {
    const request = await this.hydra().getConsentRequest(challenge);
    const user = await this.deps.users.findById(request.subject);
    const picture = await this.deps.pictures.claimFor(request.subject, request.clientId);
    return this.hydra().acceptConsent(challenge, {
      scope: request.requestedScope,
      audience: request.requestedAudience,
      idToken: {
        name: user?.displayName ?? request.subject,
        ...(picture === null ? {} : { picture }),
      },
    });
  }

  /** Who is signing out, whether they already confirmed it here, and how the page should look. */
  async logoutRequest(challenge: string): Promise<LogoutRequestInfo> {
    const request = await this.hydra().getLogoutRequest(challenge);
    const user = request.subject ? await this.deps.users.findById(request.subject) : null;
    const requested = queryOf(request.requestUrl);
    return {
      displayName: user?.displayName ?? request.subject,
      confirmed: requested.get(CONFIRMED_PARAM) === '1',
      appearance: appearanceFromParams(requested),
    };
  }

  /** Ends the Hydra session; Hydra then signs every service out (front-channel). */
  acceptLogout(challenge: string): Promise<string> {
    return this.hydra().acceptLogout(challenge);
  }

  /**
   * Where a sign-out the member confirmed on this app's page goes: through
   * Hydra (so every service signs out too), or — with no Hydra — straight to
   * the signed-out page.
   */
  confirmedLogoutUrl(): string {
    return this.deps.hydra ? this.deps.hydra.logoutUrl({ [CONFIRMED_PARAM]: '1' }) : '/logged-out';
  }
}
