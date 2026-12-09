-- 0007_profile_pictures: a member's profile picture
--
-- A picture is written as one reference: `preset:{name}` for a default
-- picture (src/shared/domain/avatar-presets.ts, served from /avatars) or
-- `file:{uuid}` for an image the member uploaded (a row in `files`).
--
-- Every service shows the member's one picture. Sign-up assigns a default
-- picture at random, so it is never empty.

ALTER TABLE users ADD COLUMN picture text
  CHECK (picture ~ '^(preset:[a-z0-9-]{1,64}|file:[0-9a-f-]{36})$');

-- Members who signed up before pictures existed get a default picture at
-- random, as sign-up does: every name in AVATAR_PRESETS.
WITH presets (names) AS (SELECT ARRAY[
  'monkey-face', 'monkey', 'gorilla', 'orangutan', 'dog-face', 'dog', 'guide-dog', 'service-dog',
  'poodle', 'wolf', 'fox', 'raccoon', 'cat-face', 'cat', 'black-cat', 'lion', 'tiger-face',
  'tiger', 'leopard', 'horse-face', 'moose', 'donkey', 'horse', 'unicorn', 'zebra', 'deer',
  'bison', 'cow-face', 'ox', 'water-buffalo', 'cow', 'pig-face', 'pig', 'boar', 'pig-nose', 'ram',
  'ewe', 'goat', 'camel', 'two-hump-camel', 'llama', 'giraffe', 'elephant', 'mammoth',
  'rhinoceros', 'hippopotamus', 'mouse-face', 'mouse', 'rat', 'hamster', 'rabbit-face', 'rabbit',
  'chipmunk', 'beaver', 'hedgehog', 'bat', 'bear', 'polar-bear', 'koala', 'panda', 'sloth',
  'otter', 'skunk', 'kangaroo', 'badger', 'paw-prints', 'turkey', 'chicken', 'rooster',
  'hatching-chick', 'baby-chick', 'front-facing-baby-chick', 'bird', 'penguin', 'dove', 'eagle',
  'duck', 'swan', 'owl', 'dodo', 'feather', 'flamingo', 'peacock', 'parrot', 'wing', 'black-bird',
  'goose', 'phoenix', 'frog', 'crocodile', 'turtle', 'lizard', 'snake', 'dragon-face', 'dragon',
  'sauropod', 't-rex', 'spouting-whale', 'whale', 'dolphin', 'seal', 'fish', 'tropical-fish',
  'blowfish', 'shark', 'octopus', 'spiral-shell', 'coral', 'jellyfish', 'crab', 'lobster',
  'shrimp', 'squid', 'oyster', 'snail', 'butterfly', 'bug', 'ant', 'honeybee', 'beetle',
  'lady-beetle', 'cricket', 'cockroach', 'spider', 'spider-web', 'scorpion', 'mosquito', 'fly',
  'worm', 'microbe', 'bouquet', 'cherry-blossom', 'white-flower', 'lotus', 'rosette', 'rose',
  'wilted-flower', 'hibiscus', 'sunflower', 'blossom', 'tulip', 'hyacinth', 'seedling',
  'potted-plant', 'evergreen-tree', 'deciduous-tree', 'palm-tree', 'cactus', 'sheaf-of-rice',
  'herb', 'shamrock', 'four-leaf-clover', 'maple-leaf', 'fallen-leaf', 'leaf-fluttering-in-wind',
  'empty-nest', 'nest-with-eggs', 'mushroom', 'leafless-tree'
])
UPDATE users
SET picture = 'preset:' || names[1 + floor(random() * cardinality(names))::int]
FROM presets
WHERE picture IS NULL;

ALTER TABLE users ALTER COLUMN picture SET NOT NULL;
