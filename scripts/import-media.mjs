// Media importer + data generator for NABIYA.
//
//   node scripts/import-media.mjs --source "<folder with videos>"
//       Moves videos from that folder into site/assets/media/ (named nabiya-NN.ext),
//       extracts a 9:16 poster for each, probes durations, and rewrites
//       site/assets/data/reels.js with captions.
//
//   node scripts/import-media.mjs
//       Re-scans site/assets/media/ (drop new files in there yourself), extracts any
//       missing posters, re-probes durations, and rewrites site/assets/data/reels.js
//       while keeping existing captions where the reel id already had one.
//
// Options: --copy (copy instead of move when importing), --force (re-extract posters),
//          --recaption (replace existing captions with the current caption list).
// Requires ffmpeg + ffprobe on PATH.

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  copyFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const assetsDir = path.join(repoRoot, 'site', 'assets');
const mediaDir = path.join(assetsDir, 'media');
const posterDir = path.join(assetsDir, 'img', 'posters');
const dataFile = path.join(assetsDir, 'data', 'reels.js');

const VIDEO_EXTS = new Set(['.webm', '.mp4', '.m4v', '.mov']);
const args = process.argv.slice(2);

/** @param {string} flag */
function argValue(flag) {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
}
const sourceDir = argValue('--source');
const copyMode = args.includes('--copy');
const force = args.includes('--force');
const recaption = args.includes('--recaption');

/** Cheesy love-note captions, cycled across the reels in order. */
const CAPTIONS = [
  "Behind the black mask, it's still you — my girl, my favourite mystery.",
  "Mint green floral, pink blossoms in your hair — my girl, you look like spring.",
  "Peach embroidery up close and that soft glow — my girl, every stitch suits you.",
  "That pink outfit and 'I hope you come' energy — you're my girl, always expected.",
  "Masked, henna on your hand, stealing hearts in every frame — my girl.",
  "That tilted mint-green smile with flowers nearby — my girl, you just glow.",
  "Peach dupatta, gentle eyes, zero effort — my girl, you are effortlessly you.",
  "Two frames of you in peach and both are perfect — my girl, doubled beauty.",
  "Gold bangles, hand over your laughing face on that patterned bed — my girl, pure joy.",
  "'Ikk vaari takk lai' with lilies and gold bangles — one look at you, my girl, is enough.",
  "White outfit, fresh henna on your palm, arm up like a queen — my girl, you give everything.",
  "Pale yellow sheer dupatta and that old-song glow — my girl, timeless like Lata.",
  "Yellow-green florals and those wavy waves — my girl, sunshine with a smile.",
  "Film-strip frames saying yes to heaven — my girl, every frame of you is a yes.",
  "Lying by the dark door under a lily — my girl, even shadows look soft on you.",
  "'And I'm stuck on you' in white on the patterned bed — good, because you're my girl.",
  "Mint outfit, door mirror, your reflection stealing the frame — my girl, twice the beauty.",
  "Black top on the patterned bed with that knowing look — my girl, you own every room.",
  "Purple-dim close-up, hand at your forehead, eyes on me — my girl, unforgettable.",
  "Dog-ears filter, hand on your cheek, too cute to handle — my girl, my soft spot.",
  "'That girl is real' — yes, and she's mine. My girl, in white and in red.",
  "Pink outfit, star stickers and glasses lying down — my girl, cute logic doesn't apply to you.",
  "Yellow sweater, dog-nose filter, peace sign — my girl, goofy looks good on you.",
  "Black embroidered outfit, dog ears, curtains behind you — my girl, dramatic and adorable.",
  "Black embroidery, hand in your hair by the curtains — my girl, I know you too well.",
  "Blurry, mid-laugh, hair flying everywhere — my girl, even your blur is beautiful.",
  "Soft light-blue top and that tiny bunny sticker — my girl, gentle as morning.",
  "Dog ears, earphones in, white lace — my girl, lost in a song I'd love to hear.",
  "Pink outfit, pointing at the camera mid-dance — my girl, you called, I answered.",
  "Pink blur, eyes closed laughing — my girl, your laugh is my favourite sound.",
  "Close-up lying down, face filling the frame — my girl, nowhere else I'd look.",
  "White blouse, little pout, straight-on stare — my girl, stop being this cute.",
  "Tilted close-up in yellow and black, lips parted mid-word — my girl, caught being you.",
  "Teal outfit, red flower in your hair, lying on floral sheets — my girl, spring itself.",
  "Hair up, lying back, that sleepy 'come here' look — my girl, even tired you shine.",
  "White outfit, big blurry smile, lily sticker in the corner — my girl, happiness suits you.",
  "Red lips, split frame, Hello Kitty energy — my girl, bold looks were invented for you.",
  "Wavy hair and deep red lips filling the frame — my girl, one look and I'm done.",
  "Blurry white-and-pink giggle fit — my girl, your laughs deserve their own reel.",
  "Teal outfit, yellow headscarf, two of you side by side — my girl, doubled and still mine.",
  "'I am addicted to you' energy in teal by the wallpaper — my girl, same, forever.",
  "Cream outfit, pearl hair pins, flowers at the corner — my girl, soft and regal.",
  "Double cream portraits with Hello Kitty stickers — my girl, sweet times two.",
  "Black top, Hello Kitty and a pink pony sticker — my girl, cute chaos energy.",
  "Two smiling yous in yellow, mirrors everywhere — my girl, you multiply my happiness.",
  "Yellow florals, head thrown back laughing — my girl, that laugh is home.",
  "Beige embroidery and that cheeky grin — my girl, we don't just like this, we love it.",
  "Black-and-white embroidery, seated proper by the framed art — my girl, you class up everything.",
  "Dark maroon outfit, sideways on the bed, mouth open mid-laugh — my girl, unfiltered joy.",
  "Dog ears, eyes closed mid-blink, totally unbothered — my girl, even your blinks are cute.",
  "Glasses on, lying back under that bold text — my girl, attitude looks incredible on you.",
  "Car selfie, pink hearts in your hair, green outfit — my girl, you ride shotgun in my heart.",
  "Car selfie again, flower in your hair, pink-trimmed green — my girl, windows-down glow.",
  "Golden frame, yellow outfit, tilted smile — my girl, you're the picture in every frame.",
  "'Mera acc, meri merzi' lying down with purple hearts — my girl, your account, your rules, my heart.",
  "Dark outfit framed by pink lilies in the corners — my girl, flowers compete with you and lose.",
  "'I said stop' with red lips in the dark — my girl, I never stop looking at you.",
  "Blue satin close-up, 'baby you' across the outfit — my girl, it's always been you.",
  "Shiny pink satin catching the light — my girl, you glow without even trying.",
  "Cream embroidery up close, every stitch delicate — my girl, like your smile, intricate and soft.",
  "Pink outfit standing shy behind the sticker — my girl, even hiding, you're radiant.",
  "Floral bedsheet, henna hands resting easy — my girl, at peace looks powerful on you.",
  "Full green sharara, dupatta draped, hand fixing your hair — my girl, whole occasion energy.",
  "Cream and gold embroidery with henna at the edge — my girl, festive even on a normal day.",
  "Black-and-white, striped top, laughing by the moon curtains — my girl, timeless smile.",
  "Red-glow close-up with 'usse zyada' — my girl, more than words, always more.",
  "Pixel collage saying 'I hate you, cool idc, I love myself' — my girl, confident queen energy.",
  "That meme frame of him staring at your pictures — same, my girl, same. Every time.",
  "Black-and-white portrait, white outfit, soft stare — my girl, art in monochrome.",
  "Lipstick-kiss filter all over in pink — my girl, leaving kisses on the whole internet.",
  "'Do it again like I'm pressing rewind' in blue, twice — my girl, I'd replay you forever.",
  "Green plaid lying down with star sparkles — my girl, constellation-level pretty.",
  "Your face in a laptop box roasting your own shakal — my girl, even your roast of yourself is cute.",
  "Blue outfit from behind, outdoors, flipping hair — my girl, mystery from every angle.",
  "Pink Hello Kitty filter over yellow — my girl, stickers can't outcute you.",
  "Double yellow portraits with flame effects — my girl, you're the fire in every frame.",
  "Four-frame collage with that grin inset — my girl, every frame is a keeper.",
  "Cat ears, tongue out, Korean stickers — my girl, playful is your middle name.",
  "Gold-bordered frame, lying tilted, big smile — my girl, sunshine in a border.",
  "Dark portrait, bold lips, 'I said stop' — my girl, I heard you, I'm never stopping.",
  "Red sunglasses, fake mustache, peace sign — my girl, your funny face is my favourite face.",
  "Black mask over maroon embroidery, eyes doing all the talking — my girl, mystery worked.",
  "Mask plus fuzzy yellow hat and glasses — my girl, cozy chaos, I love it.",
  "Back again under purple hearts, 'mera acc meri merzi' — my girl, replay value: infinite.",
];

for (const dir of [mediaDir, posterDir]) mkdirSync(dir, { recursive: true });

/** @param {string} file */
function probeDuration(file) {
  const result = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) return 0;
  const value = Number.parseFloat(String(result.stdout).trim());
  return Number.isFinite(value) && value > 0 ? Math.round(value * 10) / 10 : 0;
}

/**
 * @param {string} input
 * @param {string} output
 * @param {number} duration
 */
function extractPoster(input, output, duration) {
  const at = Math.max(0, Math.min(2.5, duration ? duration * 0.18 : 1));
  const attempts = [
    [
      '-ss', String(at), '-i', input, '-frames:v', '1',
      '-vf', 'scale=540:960:flags=lanczos', '-q:v', '5', '-y', output,
    ],
    ['-ss', '0', '-i', input, '-frames:v', '1', '-q:v', '5', '-y', output],
  ];
  for (const attempt of attempts) {
    const result = spawnSync('ffmpeg', ['-v', 'error', ...attempt], { encoding: 'utf8' });
    if (result.status === 0 && existsSync(output)) return true;
  }
  return false;
}

/** @param {string} value */
function slug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * @param {string} text
 * @returns {string}
 */
function jsString(text) {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

// ---------- 1. Import from a source folder (move by default) ----------

let imported = 0;
if (sourceDir) {
  const src = path.resolve(sourceDir);
  if (!existsSync(src) || !statSync(src).isDirectory()) {
    console.error(`Source folder not found: ${src}`);
    process.exit(1);
  }
  const sourceFiles = readdirSync(src, { withFileTypes: true })
    .filter((entry) => entry.isFile() && VIDEO_EXTS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

  if (sourceFiles.length === 0) {
    console.error(`No video files found in ${src}`);
    process.exit(1);
  }

  // Existing nabiya-NN files set the starting slot so adding a second batch never overwrites.
  let nextNumber = 1;
  const existing = readdirSync(mediaDir);
  for (const name of existing) {
    const match = /^nabiya-(\d+)\.[a-z0-9]+$/i.exec(name);
    if (match) nextNumber = Math.max(nextNumber, Number(match[1]) + 1);
  }
  const width = Math.max(2, String(nextNumber + sourceFiles.length - 1).length);

  for (const name of sourceFiles) {
    const from = path.join(src, name);
    const ext = path.extname(name).toLowerCase();
    const target = path.join(mediaDir, `nabiya-${String(nextNumber).padStart(width, '0')}${ext}`);
    nextNumber += 1;
    if (copyMode) {
      copyFileSync(from, target);
    } else {
      try {
        renameSync(from, target);
      } catch {
        copyFileSync(from, target);
        unlinkSync(from);
      }
    }
    imported += 1;
  }
  console.log(`Imported ${imported} video(s) from ${src} (${copyMode ? 'copied' : 'moved'}).`);
}

// ---------- 2. Scan media/ and build records ----------

const files = readdirSync(mediaDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && VIDEO_EXTS.has(path.extname(entry.name).toLowerCase()))
  .map((entry) => entry.name)
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

if (files.length === 0) {
  console.error('No videos in site/assets/media/ yet. Pass --source "<folder>" to import some.');
  process.exit(1);
}

/** Existing records, so captions/ids survive a re-scan.
 * @type {Array<{ id?: string, videoUrl?: string, caption?: string }>}
 */
let previous = [];
if (existsSync(dataFile)) {
  try {
    const mod = await import(`${pathToFileURL(dataFile).href}?t=${Date.now()}`);
    if (Array.isArray(mod.REELS)) previous = mod.REELS;
  } catch {
    previous = [];
  }
}
/** @type {Map<string, { id: string, caption?: string }>} */
const previousByVideo = new Map();
for (const record of previous) {
  if (record && typeof record.videoUrl === 'string' && record.videoUrl) {
    previousByVideo.set(record.videoUrl, { id: record.id ?? '', caption: record.caption });
  }
}

/** @type {Set<string>} */
const usedIds = new Set();
/** @type {{ id: string, file: string, ext: string }[]} */
const entries = [];

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  const base = path.basename(file, ext);
  const encoded = `media/${encodeURIComponent(file)}`;
  const prior = previousByVideo.get(encoded) ?? previousByVideo.get(`media/${file}`);
  let id = prior?.id ? String(prior.id) : slug(base);
  if (!id) id = 'reel';
  let unique = id;
  let suffix = 2;
  while (usedIds.has(unique)) {
    unique = `${id}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(unique);
  entries.push({ id: unique, file, ext });
}

/** @type {{ id: string, videoUrl: string, posterUrl: string, duration: number, caption: string }[]} */
const records = [];
let postersMade = 0;

entries.forEach((entry, index) => {
  const videoPath = path.join(mediaDir, entry.file);
  const duration = probeDuration(videoPath);
  const posterName = `${entry.id}.jpg`;
  const posterPath = path.join(posterDir, posterName);
  if (force || !existsSync(posterPath)) {
    if (extractPoster(videoPath, posterPath, duration)) postersMade += 1;
    else console.warn(`Could not extract a poster for ${entry.file}`);
  }
  const encodedVideo = `media/${encodeURIComponent(entry.file)}`;
  const prior = previousByVideo.get(encodedVideo) ?? previousByVideo.get(`media/${entry.file}`);
  const priorIndex = previous.findIndex((record) => record?.id === entry.id);
  const keptCaption = !recaption && typeof prior?.caption === 'string' && prior.caption.trim();
  const freshCaption =
    CAPTIONS[(recaption ? index : priorIndex >= 0 ? priorIndex : index) % CAPTIONS.length] ||
    'My girl, always.';
  const caption = keptCaption || freshCaption;
  records.push({
    id: entry.id,
    videoUrl: encodedVideo,
    posterUrl: `img/posters/${posterName}`,
    duration,
    caption,
  });
});

// ---------- 3. Write site/assets/data/reels.js ----------

const lines = [];
lines.push('// NABIYA — content data.');
lines.push('//');
lines.push('// Reels are listed in display order. Regenerate this file (and any missing');
lines.push('// posters + durations) with:');
lines.push('//');
lines.push('//   node scripts/import-media.mjs                 # after dropping videos in site/assets/media/');
lines.push('//   node scripts/import-media.mjs --source "<dir>" # import + move a folder of videos');
lines.push('//');
lines.push('// Record shape:');
lines.push('//   id        unique id used in links (?reel=<id>)');
lines.push('//   videoUrl  relative to site/assets/ (or an absolute https:// URL)');
lines.push('//   posterUrl 9:16 still shown before the video loads');
lines.push('//   duration  seconds (metadata only; the player prefers the video’s own value)');
lines.push('//   caption   cheesy love note shown in the reel overlay + homepage cards');
lines.push('//');
lines.push('/**');
lines.push(' * @typedef {Object} ReelRecord');
lines.push(' * @property {string} id');
lines.push(' * @property {string} videoUrl');
lines.push(' * @property {string} [posterUrl]');
lines.push(' * @property {string} [title]');
lines.push(' * @property {string} [caption]');
lines.push(' * @property {string} [collection]');
lines.push(' * @property {string} [createdAt]');
lines.push(' * @property {number} [duration]');
lines.push(' * @property {boolean} [featured]');
lines.push(' * @property {boolean} [sample]');
lines.push(' */');
lines.push('');
lines.push('/** @type {ReelRecord[]} */');
lines.push('export const REELS = [');
for (const record of records) {
  lines.push('  {');
  lines.push(`    id: ${jsString(record.id)},`);
  lines.push(`    videoUrl: ${jsString(record.videoUrl)},`);
  lines.push(`    posterUrl: ${jsString(record.posterUrl)},`);
  lines.push(`    duration: ${record.duration || 0},`);
  lines.push(`    caption: ${jsString(record.caption)},`);
  lines.push('  },');
}
lines.push('];');
lines.push('');
writeFileSync(dataFile, lines.join('\n'), 'utf8');

console.log(
  `Media folder: ${records.length} reel(s); ${postersMade} poster(s) extracted; data written to site/assets/data/reels.js.`,
);
