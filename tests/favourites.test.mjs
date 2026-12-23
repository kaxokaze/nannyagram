import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FAVOURITES_STORAGE_KEY,
  createFavouriteStore,
  createMemoryStorage,
  getBrowserStorage,
  parseFavouriteIds,
} from '../site/assets/js/favourites.js';

test('favourites storage key is namespaced to NABIYA', () => {
  assert.equal(FAVOURITES_STORAGE_KEY, 'nannya:favourites:v1');
});

test('parseFavouriteIds handles absent, malformed, and non-array payloads', () => {
  assert.deepEqual(parseFavouriteIds(null), []);
  assert.deepEqual(parseFavouriteIds(undefined), []);
  assert.deepEqual(parseFavouriteIds(''), []);
  assert.deepEqual(parseFavouriteIds('not json'), []);
  assert.deepEqual(parseFavouriteIds('{"a":1}'), []);
  assert.deepEqual(parseFavouriteIds('"string"'), []);
  assert.deepEqual(parseFavouriteIds('42'), []);
});

test('parseFavouriteIds trims, drops non-strings and blanks, and de-duplicates', () => {
  assert.deepEqual(
    parseFavouriteIds('["a", " b ", "a", "", "   ", 3, null, {"x":1}, "c", "b"]'),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(parseFavouriteIds('[]'), []);
});

test('createFavouriteStore works without storage and never throws', () => {
  const store = createFavouriteStore();
  assert.deepEqual(store.all(), []);
  assert.equal(store.count(), 0);
  assert.equal(store.has('a'), false);

  assert.deepEqual(store.toggle('a'), { saved: true, ids: ['a'] });
  assert.equal(store.has('a'), true);
  assert.equal(store.count(), 1);

  assert.deepEqual(store.toggle('a'), { saved: false, ids: [] });
  assert.equal(store.has('a'), false);
});

test('toggle ignores blank ids and trims real ones', () => {
  const store = createFavouriteStore(createMemoryStorage());
  assert.deepEqual(store.toggle('   '), { saved: false, ids: [] });
  assert.deepEqual(store.toggle(null), { saved: false, ids: [] });
  assert.deepEqual(store.toggle(undefined), { saved: false, ids: [] });

  assert.deepEqual(store.toggle('  reel-1  '), { saved: true, ids: ['reel-1'] });
  assert.equal(store.has('reel-1'), true);
  assert.equal(store.count(), 1);
});

test('store persists to storage and reloads what other tabs wrote', () => {
  const storage = createMemoryStorage();
  const store = createFavouriteStore(storage);

  store.toggle('one');
  store.toggle('two');
  assert.equal(storage.getItem(FAVOURITES_STORAGE_KEY), '["one","two"]');

  // A fresh store over the same storage sees the saved ids.
  const second = createFavouriteStore(storage);
  assert.deepEqual(second.all(), ['one', 'two']);

  // Another tab removes one and adds another; reload picks it up.
  storage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(['two', 'three']));
  assert.deepEqual(store.reload(), ['two', 'three']);
  assert.equal(store.has('one'), false);
  assert.equal(store.has('three'), true);
});

test('all() and toggle() return copies, not live internal arrays', () => {
  const store = createFavouriteStore(createMemoryStorage());
  store.toggle('one');
  const snapshot = store.all();
  snapshot.push('injected');
  assert.deepEqual(store.all(), ['one']);

  const result = store.toggle('two');
  result.ids.push('mutated');
  assert.deepEqual(store.all(), ['one', 'two']);
});

test('store survives storage that throws on every call', () => {
  /** @type {import('../site/assets/js/favourites.js').StorageLike} */
  const hostile = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  const store = createFavouriteStore(hostile);
  assert.deepEqual(store.all(), []);
  assert.deepEqual(store.toggle('a'), { saved: true, ids: ['a'] });
  assert.equal(store.has('a'), true);
  assert.deepEqual(store.reload(), []);
});

test('store loads existing valid ids and tolerates corrupt stored JSON', () => {
  const storage = createMemoryStorage();
  storage.setItem(FAVOURITES_STORAGE_KEY, '{broken');
  const store = createFavouriteStore(storage);
  assert.deepEqual(store.all(), []);

  storage.setItem(FAVOURITES_STORAGE_KEY, '["x","x"," y ",5]');
  assert.deepEqual(store.reload(), ['x', 'y']);
});

test('getBrowserStorage probes localStorage and returns null when unusable', () => {
  assert.equal(getBrowserStorage({}), null);
  assert.equal(getBrowserStorage(null), null);

  const working = createMemoryStorage();
  const withRemove = {
    ...working,
    removeItem(/** @type {string} */ key) {
      working.setItem(key, '');
    },
  };
  const scope = {
    get localStorage() {
      return withRemove;
    },
  };
  assert.equal(getBrowserStorage(scope), withRemove);

  const throwing = {
    get localStorage() {
      throw new Error('denied');
    },
  };
  assert.equal(getBrowserStorage(throwing), null);

  const readOnly = {
    localStorage: {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    },
  };
  assert.equal(getBrowserStorage(readOnly), null);
});
