// Favourites ("likes") persisted in localStorage, with an in-memory fallback
// when storage is unavailable or full (private windows, blocked cookies).

export const FAVOURITES_STORAGE_KEY = 'nannya:favourites:v1';

/**
 * @typedef {Pick<Storage, 'getItem' | 'setItem'>} StorageLike
 */

/**
 * Parse the stored JSON into a clean, de-duplicated list of ids.
 * @param {string | null | undefined} raw
 * @returns {string[]}
 */
export function parseFavouriteIds(raw) {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    /** @type {string[]} */
    const ids = [];
    for (const item of data) {
      if (typeof item !== 'string') continue;
      const id = item.trim();
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  } catch {
    return [];
  }
}

/**
 * In-memory Storage drop-in used by tests and as a fallback.
 * @returns {StorageLike}
 */
export function createMemoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

/**
 * Return localStorage when it is actually usable, otherwise null (never throws).
 * @param {unknown} [scope] Global object to probe; defaults to globalThis.
 * @returns {StorageLike | null}
 */
export function getBrowserStorage(scope = globalThis) {
  try {
    const candidate = /** @type {{ localStorage?: Storage }} */ (scope).localStorage;
    if (!candidate) return null;
    const probe = `${FAVOURITES_STORAGE_KEY}:probe`;
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Favourite store: one source of truth for saved reel ids.
 * @param {StorageLike | null} [storage]
 */
export function createFavouriteStore(storage = null) {
  /** @type {string[]} */
  let ids = [];
  try {
    ids = parseFavouriteIds(storage?.getItem(FAVOURITES_STORAGE_KEY));
  } catch {
    ids = [];
  }

  function persist() {
    try {
      storage?.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // Keep working in memory when storage refuses the write.
    }
  }

  return {
    /** @returns {string[]} */
    all() {
      return [...ids];
    },
    /** @param {string} id */
    has(id) {
      return ids.includes(id);
    },
    count() {
      return ids.length;
    },
    /**
     * Flip the saved state for one reel id. Blank / non-string ids are ignored.
     * @param {unknown} id
     * @returns {{ saved: boolean, ids: string[] }}
     */
    toggle(id) {
      const key = String(id ?? '').trim();
      if (!key) return { saved: false, ids: [...ids] };
      const at = ids.indexOf(key);
      let saved;
      if (at >= 0) {
        ids.splice(at, 1);
        saved = false;
      } else {
        ids.push(key);
        saved = true;
      }
      persist();
      return { saved, ids: [...ids] };
    },
    /** Re-read from storage (e.g. after a storage event from another tab). */
    reload() {
      try {
        ids = parseFavouriteIds(storage?.getItem(FAVOURITES_STORAGE_KEY));
      } catch {
        ids = [];
      }
      return [...ids];
    },
  };
}
