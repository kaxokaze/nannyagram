// Optional light/dark theme. Vanilla (light) is the default canvas; dark is
// opt-in and remembered in localStorage. The tiny inline script in each HTML
// head applies the stored choice before first paint to avoid a flash.

export const THEME_STORAGE_KEY = 'nannya:theme';

export const THEME_COLORS = {
  light: '#F5E9D0',
  dark: '#1B1315',
};

/**
 * @typedef {Pick<Storage, 'getItem' | 'setItem'>} ThemeStorage
 */

/**
 * @param {ThemeStorage | null | undefined} storage
 * @returns {'dark' | 'light' | null}
 */
export function readStoredTheme(storage) {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

/**
 * @param {ThemeStorage | null | undefined} storage
 * @param {'dark' | 'light'} theme
 */
export function writeStoredTheme(storage, theme) {
  try {
    storage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Theme still switches for this page view; it just won't be remembered.
  }
}

/**
 * @param {Document} doc
 * @returns {'dark' | 'light'}
 */
export function currentTheme(doc) {
  return doc.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/**
 * Apply a theme to the document and keep the browser colour in sync.
 * @param {Document} doc
 * @param {'dark' | 'light'} theme
 */
export function applyTheme(doc, theme) {
  if (theme === 'dark') doc.documentElement.dataset.theme = 'dark';
  else delete doc.documentElement.dataset.theme;
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
}

/**
 * Wire an icon-only toggle button. The button carries a stable accessible
 * name ("Switch theme") and exposes its state through aria-pressed.
 *
 * @param {HTMLButtonElement | null} button
 * @param {Document} [doc]
 * @param {ThemeStorage | null} [storage]
 */
export function initThemeToggle(button, doc = document, storage = null) {
  if (!button) return;
  /** @type {HTMLButtonElement} */
  const el = button;

  /** @param {'dark' | 'light'} theme */
  function paint(theme) {
    const dark = theme === 'dark';
    el.setAttribute('aria-pressed', String(dark));
    el.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
    const use = el.querySelector('use');
    if (use) {
      const href = use.getAttribute('href') ?? '';
      const hash = href.indexOf('#');
      const prefix = hash >= 0 ? href.slice(0, hash + 1) : '#';
      use.setAttribute('href', `${prefix}${dark ? 'icon-sun' : 'icon-moon'}`);
    }
  }

  el.addEventListener('click', () => {
    const next = currentTheme(doc) === 'dark' ? 'light' : 'dark';
    applyTheme(doc, next);
    writeStoredTheme(storage, next);
    paint(next);
  });

  // Re-apply on init: the inline head script restores `data-theme` before
  // first paint, but the meta theme-color still holds the light default.
  const initial = currentTheme(doc);
  applyTheme(doc, initial);
  paint(initial);
}
