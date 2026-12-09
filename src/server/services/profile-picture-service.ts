/**
 * A member's profile picture.
 *
 * A member always has one: sign-up assigns a default picture
 * (@shared/domain/avatar-presets), and they can pick another default or one
 * of their uploads. Every service shows the same picture, learned through the
 * standard `picture` claim (identity-service.ts).
 *
 * Stored as a reference (`preset:{name}` / `file:{uuid}`, migrations/0007),
 * turned into an address only on the way out — so moving the files behind a
 * CDN, or renaming this server, changes no row.
 */
import {
  AVATAR_PRESETS,
  type AvatarPreset,
  avatarPresetPath,
  isAvatarPreset,
} from '@shared/domain/avatar-presets';
import type { PictureSource } from '@shared/domain/user';

import type { ServerConfig } from '../config';
import { UnauthorizedError } from '../lib/errors';
import type { Logger } from '../lib/log';
import type { PictureRef, UserRepository } from '../repositories/types';
import type { FileService } from './file-service';

interface ProfilePictureServiceDeps {
  users: UserRepository;
  files: FileService;
  config: Pick<ServerConfig, 'publicUrl'>;
  log: Logger;
}

/**
 * The default picture shown in place of one that can no longer be shown (a
 * deleted upload, a default picture taken out of the list). Picked at random
 * like sign-up's, but from the reference itself, so it stays the same on
 * every load.
 */
function fallbackFor(ref: PictureRef): AvatarPreset {
  let hash = 0;
  for (const char of ref) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return AVATAR_PRESETS[hash % AVATAR_PRESETS.length]!;
}

function toPictureRef(source: PictureSource): PictureRef {
  return 'preset' in source ? `preset:${source.preset}` : `file:${source.fileId}`;
}

function sourceOf(ref: PictureRef): PictureSource {
  const [kind, value = ''] = ref.split(':', 2) as [string, string | undefined];
  if (kind === 'file') return { fileId: value };
  return { preset: isAvatarPreset(value) ? value : fallbackFor(ref) };
}

export class ProfilePictureService {
  constructor(private readonly deps: ProfilePictureServiceDeps) {}

  /** Where a picture is loaded from: a path on this server, or the CDN's address. */
  async urlOf(ref: PictureRef): Promise<string> {
    const source = sourceOf(ref);
    if ('preset' in source) return avatarPresetPath(source.preset);
    // A file deleted through DELETE /api/files: a default picture rather than nothing.
    return (await this.deps.files.urlOf(source.fileId)) ?? avatarPresetPath(fallbackFor(ref));
  }

  /**
   * The member's picture as an absolute address — the `picture` claim.
   * `null` when there is no member, or no PUBLIC_URL to make a path absolute
   * with (then the claim is left out).
   */
  async claimFor(userId: string): Promise<string | null> {
    const user = await this.deps.users.findById(userId);
    if (!user) return null;
    const url = await this.urlOf(user.picture);
    if (URL.canParse(url)) return url;
    const base = this.deps.config.publicUrl;
    return base === undefined ? null : new URL(url, base).href;
  }

  /**
   * Sets the member's picture: a default one, or an image they uploaded
   * (ForbiddenError for someone else's, ValidationError for one that is not
   * an image). The upload it replaces is deleted.
   */
  async set(userId: string, source: PictureSource): Promise<void> {
    if ('fileId' in source) await this.deps.files.requireOwnImage(source.fileId, userId);
    const user = await this.deps.users.findById(userId);
    if (!user) throw new UnauthorizedError();
    const ref = toPictureRef(source);
    if (!(await this.deps.users.setPicture(userId, ref))) throw new UnauthorizedError();
    if (user.picture !== ref) await this.discard(userId, user.picture);
  }

  /** Deletes a replaced upload — best effort: a leftover file is wasted space, not a failed request. */
  private async discard(userId: string, replaced: PictureRef): Promise<void> {
    const source = sourceOf(replaced);
    if (!('fileId' in source)) return;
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
