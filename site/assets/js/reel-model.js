// Pure reel logic: normalisation, filtering, ordering, and formatting.
// No DOM access here, so every export is unit-testable under Node.

/** Virtual collection that filters by saved favourite ids. */
export const FAVOURITES_COLLECTION = 'Favourites';

/** Preferred display order for known collections; unknown names follow. */
export const COLLECTION_ORDER = ['Memories', 'Love Notes', 'Moments', 'Confessions'];

export const ALL_FILTER = 'all';

/**
 * @typedef {import('../data/reels.js').ReelRecord} ReelRecord
 *
 * @typedef {Object} Reel
 * @property {string} id
 * @property {string} videoUrl       Absolute URL, or '' when missing.
 * @property {string} posterUrl      Absolute URL, or '' when missing.
 * @property {string} title
 * @property {string} caption
 * @property {string} collection
 * @property {string} createdAt
 * @property {boolean} featured
 * @property {boolean} isSample
 *
 * @typedef {Object} FilterOption
 * @property {string} id
 * @property {string} label
 * @property {number} count
 * @property {boolean} virtual
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Resolve a media reference against the site's assets base URL.
 * Absolute http(s) URLs and data URIs pass through untouched.
 *
 * @param {unknown} value
 * @param {string} baseUrl
 * @returns {string}
 */
export function resolveMediaUrl(value, baseUrl) {
  const raw = cleanText(value);
  if (!raw) return '';
  if (/^(https?:)?\/\//i.test(raw) || /^data:/i.test(raw) || /^blob:/i.test(raw)) return raw;
  try {
    return new URL(raw, baseUrl).href;
  } catch {
    return '';
  }
}

/**
 * Turn raw records into safe, fully-resolved Reel objects.
 * Invalid entries are skipped; non-string fields fall back to ''.
 * Duplicate ids are made unique so DOM lookups never collide.
 *
 * @param {unknown} records
 * @param {string} baseUrl
 * @returns {Reel[]}
 */
export function normalizeReels(records, baseUrl) {
  if (!Array.isArray(records)) return [];
  /** @type {Reel[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();

  records.forEach((record, index) => {
    if (!record || typeof record !== 'object') return;
    const raw = /** @type {Record<string, unknown>} */ (record);

    let id = cleanText(raw.id);
    if (!id) id = `reel-${index + 1}`;
    let unique = id;
    let suffix = 2;
    while (seen.has(unique)) {
      unique = `${id}-${suffix}`;
      suffix += 1;
    }
    seen.add(unique);

    out.push({
      id: unique,
      videoUrl: resolveMediaUrl(raw.videoUrl, baseUrl),
      posterUrl: resolveMediaUrl(raw.posterUrl, baseUrl),
      title: cleanText(raw.title),
      caption: cleanText(raw.caption),
      collection: cleanText(raw.collection) === FAVOURITES_COLLECTION ? '' : cleanText(raw.collection),
      createdAt: cleanText(raw.createdAt),
      featured: raw.featured === true,
      isSample: raw.sample === true,
    });
  });

  return out;
}

/**
 * Collections present in the reel list, in preferred order.
 * @param {Reel[]} reels
 * @returns {string[]}
 */
export function getCollections(reels) {
  const present = new Set();
  for (const reel of reels) {
    if (reel.collection) present.add(reel.collection);
  }
  const ordered = COLLECTION_ORDER.filter((name) => present.has(name));
  const extras = [...present].filter((name) => !COLLECTION_ORDER.includes(name));
  return [...ordered, ...extras];
}

/**
 * Filter options for the Reels toolbar: All and the virtual Favourites filter.
 *
 * @param {Reel[]} reels
 * @param {Iterable<string>} favouriteIds
 * @returns {FilterOption[]}
 */
export function getFilterOptions(reels, favouriteIds) {
  const favourites = new Set(favouriteIds);
  return [
    { id: ALL_FILTER, label: 'All', count: reels.length, virtual: false },
    {
      id: FAVOURITES_COLLECTION,
      label: FAVOURITES_COLLECTION,
      count: reels.filter((reel) => favourites.has(reel.id)).length,
      virtual: true,
    },
  ];
}

/**
 * Apply a filter id to the reel list.
 * @param {Reel[]} reels
 * @param {string} filterId
 * @param {Iterable<string>} favouriteIds
 * @returns {Reel[]}
 */
export function filterReels(reels, filterId, favouriteIds) {
  if (!filterId || filterId === ALL_FILTER) return [...reels];
  if (filterId === FAVOURITES_COLLECTION) {
    const favourites = new Set(favouriteIds);
    return reels.filter((reel) => favourites.has(reel.id));
  }
  return reels.filter((reel) => reel.collection === filterId);
}

/**
 * Resolve a possibly messy filter name (URL param, link) to a valid filter id.
 * Matching is case-insensitive on collection names; anything unknown → 'all'.
 *
 * @param {string | null | undefined} value
 * @param {Reel[]} reels
 * @returns {string}
 */
export function resolveFilterId(value, reels) {
  const wanted = cleanText(value).toLowerCase();
  if (!wanted) return ALL_FILTER;
  const names = [ALL_FILTER, ...getCollections(reels), FAVOURITES_COLLECTION];
  const match = names.find((name) => name.toLowerCase() === wanted);
  return match ?? ALL_FILTER;
}

/**
 * @param {Reel[]} reels
 * @param {string | null | undefined} reelId
 * @returns {number} index, or -1 when not found
 */
export function findReelIndex(reels, reelId) {
  const wanted = cleanText(reelId);
  if (!wanted) return -1;
  return reels.findIndex((reel) => reel.id === wanted);
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Clamp an index into [0, length - 1]; returns -1 for an empty list.
 * @param {number} index
 * @param {number} length
 * @returns {number}
 */
export function clampIndex(index, length) {
  if (length <= 0) return -1;
  return clamp(Math.trunc(index), 0, length - 1);
}

/**
 * Starting index when opening a filtered list, honouring a ?reel= deep link
 * when that reel is part of the filtered set.
 *
 * @param {Reel[]} visible
 * @param {string | null | undefined} reelId
 * @returns {number}
 */
export function initialIndex(visible, reelId) {
  const index = findReelIndex(visible, reelId);
  return index >= 0 ? index : 0;
}

/**
 * Shuffle a copy of the list with Fisher–Yates. Never mutates the input.
 * @template T
 * @param {T[]} items
 * @param {() => number} [random]
 * @returns {T[]}
 */
function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = clamp(Math.floor(random() * (i + 1)), 0, i);
    const swap = out[i];
    out[i] = out[j];
    out[j] = swap;
  }
  return out;
}

/**
 * Pick up to `count` random reels for the homepage cards. Only reels with a
 * poster qualify. Reels in `excludeIds` are skipped when enough fresh reels
 * exist, so a shuffle never repeats the previous round needlessly.
 *
 * @param {Reel[]} reels
 * @param {number} count
 * @param {{ excludeIds?: Iterable<string>, random?: () => number }} [options]
 * @returns {Reel[]}
 */
export function pickRandomReels(reels, count, options = {}) {
  const wanted = Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0));
  if (!Array.isArray(reels) || wanted === 0) return [];
  const eligible = reels.filter((reel) => Boolean(reel) && Boolean(reel.posterUrl));
  if (eligible.length <= wanted) return shuffle(eligible, options.random);

  const excluded = new Set(options.excludeIds ?? []);
  const fresh = eligible.filter((reel) => !excluded.has(reel.id));
  const pool = fresh.length >= wanted ? fresh : eligible;
  return shuffle(pool, options.random).slice(0, wanted);
}

/**
 * Best reel for the homepage preview: featured first, then any reel that has
 * both a poster and a playable video. Returns null when nothing qualifies.
 *
 * @param {Reel[]} reels
 * @returns {Reel | null}
 */
export function pickFeaturedReel(reels) {
  const playable = reels.filter((reel) => reel.videoUrl && reel.posterUrl);
  return playable.find((reel) => reel.featured) ?? playable[0] ?? null;
}

/**
 * Link to the Reels page, optionally pre-filtered / deep-linked.
 * Relative to the homepage.
 *
 * @param {{ collection?: string, reelId?: string }} [options]
 * @returns {string}
 */
export function buildReelsHref(options = {}) {
  const params = new URLSearchParams();
  if (options.collection && options.collection !== ALL_FILTER) {
    params.set('collection', options.collection);
  }
  if (options.reelId) params.set('reel', options.reelId);
  const query = params.toString();
  return query ? `reels/?${query}` : 'reels/';
}

/**
 * Format seconds as m:ss (h:mm:ss above an hour). Invalid input → 0:00.
 * @param {number} seconds
 * @returns {string}
 */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

/**
 * Counter label like "01 / 06". Returns "00 / 00" for an empty list.
 * @param {number} index Zero-based index of the active item.
 * @param {number} total
 * @returns {string}
 */
export function formatCounter(index, total) {
  const width = Math.max(2, String(Math.max(total, 0)).length);
  const pad = (/** @type {number} */ n) => String(n).padStart(width, '0');
  if (total <= 0 || index < 0) return `${pad(0)} / ${pad(Math.max(total, 0))}`;
  return `${pad(index + 1)} / ${pad(total)}`;
}

/**
 * Played fraction in [0, 1].
 * @param {number} current
 * @param {number} duration
 * @returns {number}
 */
export function progressFraction(current, duration) {
  if (!Number.isFinite(current) || !Number.isFinite(duration) || duration <= 0) return 0;
  return clamp(current / duration, 0, 1);
}

/**
 * Join non-empty parts with a middot for compact meta lines.
 * @param {...(string | null | undefined)} parts
 * @returns {string}
 */
export function joinMeta(...parts) {
  return parts.map((part) => cleanText(part)).filter(Boolean).join(' · ');
}
