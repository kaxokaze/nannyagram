import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_FILTER,
  FAVOURITES_COLLECTION,
  buildReelsHref,
  clamp,
  clampIndex,
  filterReels,
  findReelIndex,
  formatCounter,
  formatTime,
  getCollections,
  getFilterOptions,
  initialIndex,
  joinMeta,
  normalizeReels,
  pickFeaturedReel,
  pickRandomReels,
  progressFraction,
  resolveFilterId,
  resolveMediaUrl,
} from '../site/assets/js/reel-model.js';

const BASE = 'https://reverie.test/assets/';

/** @param {Array<Record<string, unknown>>} records */
function reelsFrom(records) {
  return normalizeReels(records, BASE);
}

test('resolveMediaUrl resolves relative paths and passes through absolute ones', () => {
  assert.equal(resolveMediaUrl('media/clip.mp4', BASE), 'https://reverie.test/assets/media/clip.mp4');
  assert.equal(resolveMediaUrl('  img/p.jpg  ', BASE), 'https://reverie.test/assets/img/p.jpg');
  assert.equal(resolveMediaUrl('https://cdn.test/v.mp4', BASE), 'https://cdn.test/v.mp4');
  assert.equal(resolveMediaUrl('//cdn.test/v.mp4', BASE), '//cdn.test/v.mp4');
  assert.equal(resolveMediaUrl('data:video/mp4;base64,AAAA', BASE), 'data:video/mp4;base64,AAAA');
  assert.equal(resolveMediaUrl('blob:https://x.test/1', BASE), 'blob:https://x.test/1');
  assert.equal(resolveMediaUrl('', BASE), '');
  assert.equal(resolveMediaUrl('   ', BASE), '');
  assert.equal(resolveMediaUrl(null, BASE), '');
  assert.equal(resolveMediaUrl(42, BASE), '');
  assert.equal(resolveMediaUrl('media/a.mp4', 'not a base'), '');
});

test('normalizeReels tolerates junk input and non-array values', () => {
  assert.deepEqual(normalizeReels(null, BASE), []);
  assert.deepEqual(normalizeReels('nope', BASE), []);
  assert.deepEqual(normalizeReels({}, BASE), []);
  assert.deepEqual(normalizeReels([null, 3, 'x', undefined], BASE), []);
});

test('normalizeReels fills defaults and keeps only true flags', () => {
  const [reel] = reelsFrom([
    {
      id: '  a  ',
      videoUrl: ' media/a.mp4 ',
      posterUrl: 9,
      title: '  Title  ',
      caption: null,
      collection: 'Memories',
      createdAt: '2026-01-02',
      featured: 'yes',
      sample: 1,
    },
  ]);
  assert.deepEqual(reel, {
    id: 'a',
    videoUrl: 'https://reverie.test/assets/media/a.mp4',
    posterUrl: '',
    title: 'Title',
    caption: '',
    collection: 'Memories',
    createdAt: '2026-01-02',
    featured: false,
    isSample: false,
  });
});

test('normalizeReels generates ids for missing ones and de-duplicates collisions', () => {
  const reels = reelsFrom([
    { videoUrl: 'a.mp4' },
    { id: 'dup', videoUrl: 'b.mp4' },
    { id: 'dup', videoUrl: 'c.mp4' },
    { id: 'dup', videoUrl: 'd.mp4' },
    { id: 'dup-2', videoUrl: 'e.mp4' },
  ]);
  assert.deepEqual(
    reels.map((reel) => reel.id),
    ['reel-1', 'dup', 'dup-2', 'dup-3', 'dup-2-2'],
  );
});

test('normalizeReels treats Favourites as a virtual collection, not a stored one', () => {
  const [reel] = reelsFrom([{ id: 'x', collection: 'Favourites', videoUrl: 'a.mp4' }]);
  assert.equal(reel.collection, '');
});

test('normalizeReels resolves URLs against the supplied base', () => {
  const [reel] = reelsFrom([
    { id: 'x', videoUrl: 'media/x.mp4', posterUrl: 'img/x.jpg', sample: true, featured: true },
  ]);
  assert.equal(reel.videoUrl, 'https://reverie.test/assets/media/x.mp4');
  assert.equal(reel.posterUrl, 'https://reverie.test/assets/img/x.jpg');
  assert.equal(reel.isSample, true);
  assert.equal(reel.featured, true);
});

test('getCollections uses preferred order, appends unknown names, and drops blanks', () => {
  const reels = reelsFrom([
    { id: '1', collection: 'Confessions' },
    { id: '2', collection: 'Zines' },
    { id: '3', collection: '' },
    { id: '4', collection: 'Memories' },
    { id: '5', collection: 'Zines' },
    { id: '6', collection: 'Love Notes' },
  ]);
  assert.deepEqual(getCollections(reels), ['Memories', 'Love Notes', 'Confessions', 'Zines']);
  assert.deepEqual(getCollections([]), []);
});

test('getFilterOptions returns only All and the virtual Favourites filter', () => {
  const reels = reelsFrom([
    { id: 'a', collection: 'Memories' },
    { id: 'b', collection: 'Moments' },
    { id: 'c', collection: 'Memories' },
  ]);
  const options = getFilterOptions(reels, ['a', 'c', 'not-a-reel']);
  assert.deepEqual(options, [
    { id: 'all', label: 'All', count: 3, virtual: false },
    { id: 'Favourites', label: 'Favourites', count: 2, virtual: true },
  ]);
});

test('filterReels handles all, collection, favourites, and unknown filters', () => {
  const reels = reelsFrom([
    { id: 'a', collection: 'Memories' },
    { id: 'b', collection: 'Love Notes' },
    { id: 'c', collection: 'Memories' },
  ]);
  /** @param {import('../site/assets/js/reel-model.js').Reel[]} list */
  const ids = (list) => list.map((reel) => reel.id);

  assert.deepEqual(ids(filterReels(reels, ALL_FILTER, [])), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterReels(reels, '', [])), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterReels(reels, 'Memories', [])), ['a', 'c']);
  assert.deepEqual(ids(filterReels(reels, FAVOURITES_COLLECTION, ['b', 'zzz'])), ['b']);
  assert.deepEqual(ids(filterReels(reels, FAVOURITES_COLLECTION, [])), []);
  assert.deepEqual(ids(filterReels(reels, 'Missing', [])), []);

  const all = filterReels(reels, ALL_FILTER, []);
  all.pop();
  assert.equal(reels.length, 3, 'All filter must return a copy, not the source array');
});

test('resolveFilterId matches case-insensitively and falls back to all', () => {
  const reels = reelsFrom([
    { id: 'a', collection: 'Love Notes' },
    { id: 'b', collection: 'Memories' },
  ]);
  assert.equal(resolveFilterId('love notes', reels), 'Love Notes');
  assert.equal(resolveFilterId('  MEMORIES ', reels), 'Memories');
  assert.equal(resolveFilterId('favourites', reels), FAVOURITES_COLLECTION);
  assert.equal(resolveFilterId(ALL_FILTER, reels), ALL_FILTER);
  assert.equal(resolveFilterId('All', reels), ALL_FILTER);
  assert.equal(resolveFilterId('unknown', reels), ALL_FILTER);
  assert.equal(resolveFilterId('', reels), ALL_FILTER);
  assert.equal(resolveFilterId(null, reels), ALL_FILTER);
  assert.equal(resolveFilterId(undefined, reels), ALL_FILTER);
  assert.equal(resolveFilterId('memories', []), ALL_FILTER);
});

test('findReelIndex and initialIndex honour a reel id when present', () => {
  const reels = reelsFrom([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.equal(findReelIndex(reels, 'b'), 1);
  assert.equal(findReelIndex(reels, ' b '), 1);
  assert.equal(findReelIndex(reels, 'missing'), -1);
  assert.equal(findReelIndex(reels, ''), -1);
  assert.equal(findReelIndex(reels, null), -1);
  assert.equal(initialIndex(reels, 'c'), 2);
  assert.equal(initialIndex(reels, 'missing'), 0);
  assert.equal(initialIndex([], 'a'), 0);
});

test('clamp and clampIndex keep values in range', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-2, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(clamp(Number.NaN, 1, 4), 1);
  assert.equal(clamp(Number.POSITIVE_INFINITY, 1, 4), 1);

  assert.equal(clampIndex(0, 4), 0);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(2.9, 4), 2);
  assert.equal(clampIndex(1, 0), -1);
  assert.equal(clampIndex(1, -2), -1);
});

test('pickFeaturedReel prefers featured playable reels, then the first playable one', () => {
  const featured = reelsFrom([
    { id: 'no-poster', featured: true, videoUrl: 'a.mp4' },
    { id: 'no-video', featured: true, posterUrl: 'b.jpg' },
    { id: 'plain', videoUrl: 'c.mp4', posterUrl: 'c.jpg' },
    { id: 'hero', featured: true, videoUrl: 'd.mp4', posterUrl: 'd.jpg' },
  ]);
  assert.equal(pickFeaturedReel(featured)?.id, 'hero');

  const fallback = reelsFrom([
    { id: 'missing', videoUrl: 'a.mp4' },
    { id: 'first', videoUrl: 'b.mp4', posterUrl: 'b.jpg' },
    { id: 'second', videoUrl: 'c.mp4', posterUrl: 'c.jpg' },
  ]);
  assert.equal(pickFeaturedReel(fallback)?.id, 'first');

  assert.equal(pickFeaturedReel(reelsFrom([{ id: 'x', videoUrl: 'a.mp4' }])), null);
  assert.equal(pickFeaturedReel([]), null);
});

/**
 * Small deterministic PRNG so shuffle assertions are reproducible.
 * @param {number} seed
 */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('pickRandomReels picks unique poster reels and is deterministic for a seed', () => {
  const reels = reelsFrom([
    { id: 'a', posterUrl: 'a.jpg', videoUrl: 'a.webm' },
    { id: 'b', posterUrl: '', videoUrl: 'b.webm' },
    { id: 'c', posterUrl: 'c.jpg', videoUrl: 'c.webm' },
    { id: 'd', posterUrl: 'd.jpg', videoUrl: 'd.webm' },
    { id: 'e', posterUrl: 'e.jpg', videoUrl: 'e.webm' },
  ]);
  const picks = pickRandomReels(reels, 3, { random: seeded(7) });
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map((reel) => reel.id)).size, 3);
  assert.equal(picks.some((reel) => reel.id === 'b'), false);
  assert.deepEqual(reels.map((reel) => reel.id), ['a', 'b', 'c', 'd', 'e']);
  const again = pickRandomReels(reels, 3, { random: seeded(7) });
  assert.deepEqual(again.map((reel) => reel.id), picks.map((reel) => reel.id));
});

test('pickRandomReels avoids the previous picks when enough fresh reels exist', () => {
  const reels = reelsFrom(
    ['a', 'b', 'c', 'd'].map((id) => ({ id, posterUrl: `${id}.jpg`, videoUrl: `${id}.webm` })),
  );
  for (let seed = 1; seed <= 10; seed += 1) {
    const picks = pickRandomReels(reels, 2, { excludeIds: ['a', 'b'], random: seeded(seed) });
    assert.deepEqual(picks.map((reel) => reel.id).sort(), ['c', 'd']);
  }
  const short = pickRandomReels(reels, 3, { excludeIds: ['a', 'b'], random: seeded(3) });
  assert.equal(short.length, 3);
  assert.equal(new Set(short.map((reel) => reel.id)).size, 3);
  assert.equal(short.some((reel) => reel.id === 'c' || reel.id === 'd'), true);
});

test('pickRandomReels handles tiny libraries, missing posters, and invalid counts', () => {
  const reels = reelsFrom([
    { id: 'a', posterUrl: 'a.jpg', videoUrl: 'a.webm' },
    { id: 'b', posterUrl: 'b.jpg', videoUrl: 'b.webm' },
  ]);
  assert.deepEqual(pickRandomReels(reels, 5, { random: seeded(1) }).map((reel) => reel.id).sort(), ['a', 'b']);
  assert.deepEqual(pickRandomReels(reels, 0), []);
  assert.deepEqual(pickRandomReels(reels, -3), []);
  assert.deepEqual(pickRandomReels(reels, Number.NaN), []);
  assert.deepEqual(pickRandomReels([], 3), []);
  assert.deepEqual(pickRandomReels(reelsFrom([{ id: 'x', videoUrl: 'x.webm' }]), 3), []);
});

test('buildReelsHref encodes filters and reel deep links', () => {
  assert.equal(buildReelsHref(), 'reels/');
  assert.equal(buildReelsHref({}), 'reels/');
  assert.equal(buildReelsHref({ collection: ALL_FILTER }), 'reels/');
  assert.equal(buildReelsHref({ collection: 'all' }), 'reels/', '"all" is the default filter');
  assert.equal(buildReelsHref({ collection: 'Favourites' }), 'reels/?collection=Favourites');
  assert.equal(buildReelsHref({ collection: 'Love Notes' }), 'reels/?collection=Love+Notes');
  assert.equal(buildReelsHref({ reelId: 'sample-02' }), 'reels/?reel=sample-02');
  assert.equal(
    buildReelsHref({ collection: 'Love Notes', reelId: 'sample-02' }),
    'reels/?collection=Love+Notes&reel=sample-02',
  );
  assert.equal(buildReelsHref({ collection: '', reelId: '' }), 'reels/');
});

test('formatTime renders m:ss and h:mm:ss, flooring partial seconds', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(-5), '0:00');
  assert.equal(formatTime(Number.NaN), '0:00');
  assert.equal(formatTime(Number.POSITIVE_INFINITY), '0:00');
  assert.equal(formatTime(0.9), '0:00');
  assert.equal(formatTime(5.99), '0:05');
  assert.equal(formatTime(59), '0:59');
  assert.equal(formatTime(60), '1:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(3599), '59:59');
  assert.equal(formatTime(3600), '1:00:00');
  assert.equal(formatTime(3661), '1:01:01');
  assert.equal(formatTime(36_005), '10:00:05');
});

test('formatCounter zero-pads and handles empty or oversized lists', () => {
  assert.equal(formatCounter(0, 6), '01 / 06');
  assert.equal(formatCounter(5, 6), '06 / 06');
  assert.equal(formatCounter(0, 1), '01 / 01');
  assert.equal(formatCounter(0, 0), '00 / 00');
  assert.equal(formatCounter(-1, 0), '00 / 00');
  assert.equal(formatCounter(-1, 6), '00 / 06');
  assert.equal(formatCounter(0, 10), '01 / 10');
  assert.equal(formatCounter(99, 100), '100 / 100');
  assert.equal(formatCounter(0, 120), '001 / 120');
  assert.equal(formatCounter(119, 120), '120 / 120');
});

test('progressFraction clamps into [0, 1] and survives bad numbers', () => {
  assert.equal(progressFraction(0, 0), 0);
  assert.equal(progressFraction(5, 0), 0);
  assert.equal(progressFraction(5, -1), 0);
  assert.equal(progressFraction(Number.NaN, 10), 0);
  assert.equal(progressFraction(10, Number.POSITIVE_INFINITY), 0);
  assert.equal(progressFraction(-3, 10), 0);
  assert.equal(progressFraction(3, 12), 0.25);
  assert.equal(progressFraction(12, 12), 1);
  assert.equal(progressFraction(99, 12), 1);
});

test('joinMeta trims, drops empty parts, and joins with a middot', () => {
  assert.equal(joinMeta('a', 'b'), 'a · b');
  assert.equal(joinMeta(' a ', '', null, undefined, '  ', 'b'), 'a · b');
  assert.equal(joinMeta(), '');
  assert.equal(joinMeta(null, ''), '');
});
