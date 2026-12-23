import test from 'node:test';
import assert from 'node:assert/strict';

import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  currentTheme,
  readStoredTheme,
  writeStoredTheme,
} from '../site/assets/js/theme.js';
import { createMemoryStorage } from '../site/assets/js/favourites.js';

/** Minimal Document stand-ins so these pure helpers run under Node. */
function fakeDocument() {
  const root = { dataset: /** @type {Record<string, string>} */ ({}) };
  const meta = { content: '', setAttribute: (/** @type {string} */ _n, /** @type {string} */ v) => { meta.content = v; } };
  return {
    documentElement: root,
    querySelector: (/** @type {string} */ selector) => (selector === 'meta[name="theme-color"]' ? meta : null),
    meta,
  };
}

test('theme defaults to light and prefers nothing from the OS', () => {
  const doc = fakeDocument();
  assert.equal(THEME_STORAGE_KEY, 'nannya:theme');
  assert.equal(currentTheme(/** @type {any} */ (doc)), 'light');
  assert.equal(THEME_COLORS.light, '#F5E9D0');
  assert.equal(THEME_COLORS.dark, '#1B1315');
});

test('applyTheme toggles the data-theme attribute and theme-color meta', () => {
  const doc = fakeDocument();
  const asDoc = /** @type {any} */ (doc);

  applyTheme(asDoc, 'dark');
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.meta.content, '#1B1315');
  assert.equal(currentTheme(asDoc), 'dark');

  applyTheme(asDoc, 'light');
  assert.equal('theme' in doc.documentElement.dataset, false);
  assert.equal(doc.meta.content, '#F5E9D0');
  assert.equal(currentTheme(asDoc), 'light');
});

test('theme storage helpers round-trip and tolerate missing or broken storage', () => {
  const storage = createMemoryStorage();
  assert.equal(readStoredTheme(storage), null);
  writeStoredTheme(storage, 'dark');
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'dark');
  assert.equal(readStoredTheme(storage), 'dark');
  writeStoredTheme(storage, 'light');
  assert.equal(readStoredTheme(storage), 'light');

  storage.setItem(THEME_STORAGE_KEY, 'sepia');
  assert.equal(readStoredTheme(storage), null);

  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  assert.equal(readStoredTheme(broken), null);
  assert.doesNotThrow(() => writeStoredTheme(broken, 'dark'));
  assert.equal(readStoredTheme(null), null);
  assert.doesNotThrow(() => writeStoredTheme(null, 'dark'));
});
