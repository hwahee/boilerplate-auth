/**
 * `GET /avatars/{name}.png` — the default profile pictures
 * (@shared/domain/avatar-presets), from `public/avatars/`.
 *
 * Read from disk like `public/sitemap.json` (see routes/sitemap.ts for why
 * the path is relative to the working directory). Only names on the list
 * are served, so the URL can never reach another file. A picture may be
 * redrawn under the same name, so it is cached for a day, not forever.
 */
import { isAvatarPreset } from '@shared/domain/avatar-presets';

import { apiRoute, type HttpDeps } from '../http/respond';
import { NotFoundError } from '../lib/errors';

const AVATARS_DIR = 'public/avatars';
const CACHE_CONTROL = 'public, max-age=86400';

export function avatarRoute(deps: HttpDeps) {
  return apiRoute<'/avatars/:name'>(
    {
      GET: async (req) => {
        const name = req.params.name.replace(/\.png$/, '');
        const file = isAvatarPreset(name) ? Bun.file(`${AVATARS_DIR}/${name}.png`) : null;
        if (!file || !(await file.exists())) throw new NotFoundError('avatar', req.params.name);
        return new Response(file, {
          headers: {
            'content-type': 'image/png',
            'cache-control': CACHE_CONTROL,
            'x-content-type-options': 'nosniff',
          },
        });
      },
    },
    deps,
  );
}
