import { describe, expect, test } from 'bun:test';

import { AVATAR_PRESETS, isAvatarPreset, randomAvatarPreset } from './avatar-presets';

describe('default pictures', () => {
  test('every one has its picture in public/avatars', async () => {
    for (const preset of AVATAR_PRESETS) {
      expect(await Bun.file(`public/avatars/${preset}.png`).exists()).toBe(true);
    }
  });

  test('a random pick comes from the whole list', () => {
    const picks = new Set(Array.from({ length: 200 }, () => randomAvatarPreset()));
    expect([...picks].every(isAvatarPreset)).toBe(true);
    expect(picks.size).toBeGreaterThan(50);
  });

  test('members from before pictures existed are given one from the same list (migrations/0007)', async () => {
    const sql = await Bun.file('migrations/0007_profile_pictures.sql').text();
    const list = /ARRAY\[([^\]]*)\]/.exec(sql)?.[1] ?? '';
    expect([...list.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1])).toEqual([
      ...AVATAR_PRESETS,
    ]);
  });
});
