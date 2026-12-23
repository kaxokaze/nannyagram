// Homepage: render three random reel cards with captions. Re-roll swaps
// in fresh picks. All content lives in assets/data/reels.js.

import { REELS } from '../data/reels.js';
import { buildReelsHref, normalizeReels, pickRandomReels } from './reel-model.js';
import { getBrowserStorage } from './favourites.js';
import { initThemeToggle } from './theme.js';
import { initCatWidget } from './cat-widget.js';
import { initPageTransitions } from './page-transition.js';
import { initLoadingVeil } from './loading-veil.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_SPRITE = './assets/img/icons.svg';
const ASSETS_BASE = new URL('../', import.meta.url).href;
const CARD_COUNT = 3;

/**
 * @template {Element} T
 * @param {string} id
 * @param {abstract new (...args: any[]) => T} ctor
 * @returns {T}
 */
function mustId(id, ctor) {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) throw new Error(`Home markup is missing #${id}`);
  return /** @type {T} */ (el);
}

const cardsEl = mustId('reel-cards', HTMLUListElement);
const emptyEl = mustId('moments-empty', HTMLElement);
const rollButton = mustId('roll-again', HTMLButtonElement);
const statusEl = document.getElementById('moments-status');
const themeButton = document.getElementById('theme-toggle');

const allReels = normalizeReels(REELS, ASSETS_BASE);
/** @type {string[]} */
let previousIds = [];

/**
 * @param {string} name
 * @param {string} className
 * @returns {SVGSVGElement}
 */
function createIcon(name, className) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${ICON_SPRITE}#${name}`);
  svg.append(use);
  return svg;
}

function renderCards() {
  const picks = pickRandomReels(allReels, CARD_COUNT, { excludeIds: previousIds });
  previousIds = picks.map((reel) => reel.id);
  cardsEl.replaceChildren();

  if (picks.length === 0) {
    emptyEl.hidden = false;
    rollButton.disabled = true;
    if (statusEl) statusEl.textContent = 'No reels available yet.';
    return;
  }

  emptyEl.hidden = true;
  rollButton.disabled = false;

  for (const reel of picks) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'reel-card';
    link.href = `./${buildReelsHref({ reelId: reel.id })}`;
    link.setAttribute('aria-label', reel.caption ? `Open reel: ${reel.caption}` : 'Open reel');

    const frame = document.createElement('span');
    frame.className = 'reel-card__frame';
    const poster = document.createElement('img');
    poster.className = 'reel-card__poster';
    poster.src = reel.posterUrl;
    poster.alt = '';
    poster.width = 540;
    poster.height = 960;
    poster.loading = 'lazy';
    poster.decoding = 'async';

    const play = document.createElement('span');
    play.className = 'reel-card__play';
    play.append(createIcon('icon-play', 'icon icon--sm'));

    frame.append(poster, play);

    const caption = document.createElement('span');
    caption.className = 'reel-card__caption';
    caption.textContent = reel.caption || 'A reel for you, my girl.';

    link.append(frame, caption);
    item.append(link);
    cardsEl.append(item);
  }

  if (statusEl) {
    const names = picks.map((reel) => reel.caption).filter(Boolean).join(' ');
    statusEl.textContent = `Showing ${picks.length} random reels. ${names}`;
  }
}

rollButton.addEventListener('click', renderCards);
renderCards();

// Ambient Minecraft particles: a few two-tone pixel squares drifting up
// the page (CSS-only motion, transform/opacity, off under reduced-motion).
const particlesRoot = document.getElementById('home-particles');
if (particlesRoot instanceof HTMLElement) {
  for (let i = 0; i < 16; i += 1) {
    const particle = document.createElement('span');
    const tone = i % 3 === 1 ? ' home-particle--g' : i % 3 === 2 ? ' home-particle--v' : '';
    particle.className = `home-particle${tone}`;
    particle.style.setProperty('--x', `${((i * 61) % 97) + 1}%`);
    particle.style.setProperty('--d', `${9 + (i % 5) * 1.8}s`);
    particle.style.setProperty('--dl', `${-((i * 7) % 11)}s`);
    particlesRoot.append(particle);
  }
}

// Footer: NABIYA wordmark repeated with squared hearts, two identical
// halves so the CSS train loops seamlessly moving left to right.
const footerTrack = document.getElementById('footer-track');
if (footerTrack instanceof HTMLElement) {
  /** @returns {DocumentFragment} */
  function buildTrainHalf() {
    const half = document.createDocumentFragment();
    for (let i = 0; i < 6; i += 1) {
      const group = document.createElement('span');
      group.className = 'footer-group';
      const word = document.createElement('span');
      word.className = 'footer-word';
      word.textContent = 'NANNYAGRAM';
      group.append(word);
      for (const tone of ['', 'footer-heart--g', '']) {
        const heart = document.createElementNS(SVG_NS, 'svg');
        heart.setAttribute('class', tone ? `footer-heart ${tone}` : 'footer-heart');
        heart.setAttribute('aria-hidden', 'true');
        heart.setAttribute('focusable', 'false');
        const use = document.createElementNS(SVG_NS, 'use');
        use.setAttribute('href', `${ICON_SPRITE}#icon-pixel-heart`);
        heart.append(use);
        group.append(heart);
      }
      half.append(group);
    }
    return half;
  }
  footerTrack.append(buildTrainHalf(), buildTrainHalf());
}

if (themeButton instanceof HTMLButtonElement) {
  initThemeToggle(themeButton, document, getBrowserStorage());
}

initLoadingVeil();
initCatWidget('./assets/img/cat/');
initPageTransitions();
