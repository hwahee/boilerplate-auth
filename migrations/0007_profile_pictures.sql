-- 0007_profile_pictures: a member's profile picture, and a service's own
--
-- A picture is written as one reference: `preset:{name}` for a default
-- picture (src/shared/domain/avatar-presets.ts, served from /avatars) or
-- `file:{uuid}` for an image the member uploaded (a row in `files`).
--
-- users.picture is the member's own picture, shown by every service that
-- has none of its own. Sign-up assigns a default picture at random, so it is
-- never empty. memberships.picture is one service's own picture for the
-- member; NULL shows users.picture.

ALTER TABLE users ADD COLUMN picture text
  CHECK (picture ~ '^(preset:[a-z0-9-]{1,64}|file:[0-9a-f-]{36})$');

-- Members who signed up before pictures existed get one of a few animals.
UPDATE users
SET picture = 'preset:' || (ARRAY['dog-face', 'cat-face', 'fox', 'panda', 'rabbit-face',
                                  'bear', 'koala', 'tiger-face', 'frog', 'penguin'])[1 + floor(random() * 10)::int]
WHERE picture IS NULL;

ALTER TABLE users ALTER COLUMN picture SET NOT NULL;

ALTER TABLE memberships ADD COLUMN picture text
  CHECK (picture ~ '^(preset:[a-z0-9-]{1,64}|file:[0-9a-f-]{36})$');
