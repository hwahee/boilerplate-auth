/**
 * Profile pictures — a member's own, and each service's own for them.
 *
 * A member always has a picture of their own: sign-up assigns a default one
 * (@shared/domain/avatar-presets), and they can pick another default or one
 * of their uploads. A service they have joined can have its own picture for
 * them instead. Services learn which through the standard `picture` claim
 * (identity-service.ts): that service's own picture, else the member's.
 *
 * Stored as a reference (`preset:{name}` / `file:{uuid}`, migrations/0007),
 * turned into an address only on the way out — so moving the files behind a
 * CDN, or renaming this server, changes no row.
 */
import { AVATAR_PRESETS, avatarPresetPath, isAvatarPreset } from '@shared/domain/avatar-presets';
import type {
  PictureSource,
  ProfilePicture,
  ProfilePictures,
  SetPictureInput,
} from '@shared/domain/user';

import type { ServerConfig } from '../config';
import { NotFoundError, UnauthorizedError } from '../lib/errors';
import type { Logger } from '../lib/log';
import type { MembershipRepository, PictureRef, UserRepository } from '../repositories/types';
import type { FileService } from './file-service';

interface ProfilePictureServiceDeps {
  users: UserRepository;
  memberships: MembershipRepository;
  files: FileService;
  config: Pick<ServerConfig, 'publicUrl'>;
  log: Logger;
}

/** Shown in place of an uploaded picture whose file is gone. */
const MISSING_FILE_FALLBACK = AVATAR_PRESETS[0];

function toPictureRef(source: PictureSource): PictureRef {
  return 'preset' in source ? `preset:${source.preset}` : `file:${source.fileId}`;
}

function sourceOf(ref: PictureRef): PictureSource {
  const [kind, value = ''] = ref.split(':', 2) as [string, string | undefined];
  if (kind === 'file') return { fileId: value };
  return { preset: isAvatarPreset(value) ? value : MISSING_FILE_FALLBACK };
}

export class ProfilePictureService {
  constructor(private readonly deps: ProfilePictureServiceDeps) {}

  /** Where a picture is loaded from: a path on this server, or the CDN's address. */
  async urlOf(ref: PictureRef): Promise<string> {
    return (await this.describe(ref)).url;
  }

  /**
   * The member's picture for `service` as an absolute address — the
   * `picture` claim. `null` when there is no member, or no PUBLIC_URL to
   * make a path absolute with (then the claim is left out).
   */
  async claimFor(userId: string, service: string): Promise<string | null> {
    const user = await this.deps.users.findById(userId);
    if (!user) return null;
    const own = (await this.deps.memberships.listOf(userId)).find(
      (membership) => membership.service === service,
    )?.picture;
    const url = await this.urlOf(own ?? user.picture);
    const base = this.deps.config.publicUrl;
    if (URL.canParse(url)) return url;
    return base === undefined ? null : new URL(url, base).href;
  }

  /** The member's own picture and each joined service's. */
  async picturesOf(userId: string): Promise<ProfilePictures> {
    const user = await this.deps.users.findById(userId);
    if (!user) throw new UnauthorizedError();
    const memberships = await this.deps.memberships.listOf(userId);
    return {
      default: await this.describe(user.picture),
      services: await Promise.all(
        memberships.map(async ({ service, picture }) => ({
          id: service,
          picture: picture === null ? null : await this.describe(picture),
        })),
      ),
    };
  }

  /**
   * Sets the member's own picture, or — with `service` — that service's.
   * An upload must be the member's own image. Throws NotFoundError for a
   * service they have not joined.
   */
  async set(userId: string, input: SetPictureInput): Promise<ProfilePictures> {
    const { service, ...source } = input;
    if ('fileId' in source) await this.deps.files.requireOwnImage(source.fileId, userId);
    const ref = toPictureRef(source);
    const replaced = await this.refsOf(userId);
    const written =
      service === undefined
        ? await this.deps.users.setPicture(userId, ref)
        : await this.deps.memberships.setPicture(userId, service, ref);
    if (!written) {
      if (service === undefined) throw new UnauthorizedError();
      throw new NotFoundError('service', service);
    }
    await this.discardUnused(userId, replaced);
    return this.picturesOf(userId);
  }

  /** Puts `service` back on the member's own picture. */
  async clear(userId: string, service: string): Promise<ProfilePictures> {
    const replaced = await this.refsOf(userId);
    if (!(await this.deps.memberships.setPicture(userId, service, null))) {
      throw new NotFoundError('service', service);
    }
    await this.discardUnused(userId, replaced);
    return this.picturesOf(userId);
  }

  private async describe(ref: PictureRef): Promise<ProfilePicture> {
    const source = sourceOf(ref);
    if ('preset' in source) return { ...source, url: avatarPresetPath(source.preset) };
    const url = await this.deps.files.urlOf(source.fileId);
    if (url !== null) return { ...source, url };
    // Deleted through DELETE /api/files: show a default picture rather than nothing.
    return { preset: MISSING_FILE_FALLBACK, url: avatarPresetPath(MISSING_FILE_FALLBACK) };
  }

  /** Every picture the member uses anywhere. */
  private async refsOf(userId: string): Promise<Set<PictureRef>> {
    const user = await this.deps.users.findById(userId);
    const memberships = await this.deps.memberships.listOf(userId);
    const refs = memberships.flatMap(({ picture }) => (picture === null ? [] : [picture]));
    return new Set(user ? [user.picture, ...refs] : refs);
  }

  /**
   * Deletes the uploads among `before` the member no longer uses anywhere —
   * best effort: a leftover file is wasted space, not a failed request.
   */
  private async discardUnused(userId: string, before: Set<PictureRef>): Promise<void> {
    const now = await this.refsOf(userId);
    for (const ref of before) {
      const source = sourceOf(ref);
      if (now.has(ref) || !('fileId' in source)) continue;
      try {
        await this.deps.files.delete(source.fileId, { kind: 'member', userId });
      } catch (error) {
        this.deps.log.warn('could not delete a replaced profile picture', {
          fileId: source.fileId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
}
