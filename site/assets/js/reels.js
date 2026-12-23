// Reels controller: full-viewport 9:16 feed virtualized to a 5-slide
// window (active ±2). Only the active video carries a source or plays;
// every other slide shows its poster with the source released, so RAM
// and server load stay minimal. Sound-on is the default intent.

import { REELS } from '../data/reels.js';
import {
  FAVOURITES_COLLECTION,
  clamp,
  clampIndex,
  filterReels,
  findReelIndex,
  formatTime,
  normalizeReels,
  progressFraction,
  resolveFilterId,
} from './reel-model.js';
import { FAVOURITES_STORAGE_KEY, createFavouriteStore, getBrowserStorage } from './favourites.js';
import { initThemeToggle } from './theme.js';
import { initCatWidget } from './cat-widget.js';
import { initParticles } from './particles.js';
import { initPageTransitions } from './page-transition.js';
import { initLoadingVeil } from './loading-veil.js';

const ICON_SPRITE = '../assets/img/icons.svg';
const ASSETS_BASE = new URL('../', import.meta.url).href;
const SETTLE_MS = 140;
const WINDOW_RADIUS = 2;
const DOUBLE_TAP_MS = 300;
const SINGLE_TAP_DELAY_MS = 280;
const COMMENTS_STORAGE_KEY = 'nannya:comments:v1';
const ARPIT_PFP_URL = '../assets/img/arpit-pfp.jpg';
const LOVE_QUESTIONS = [
  'Do you like Arpit?',
  'Why are you blushing?',
  'Are you smiling right now?',
  'Missed me yet?',
];


/** @typedef {import('./reel-model.js').Reel} Reel */

/**
 * @typedef {Object} Slide
 * @property {HTMLElement} root
 * @property {HTMLElement} frame
 * @property {HTMLImageElement} poster
 * @property {HTMLVideoElement} video
 * @property {HTMLButtonElement} tap
 * @property {SVGUseElement} glyphUse
 * @property {HTMLElement} errorBox
 * @property {HTMLElement} captionEl
 * @property {HTMLInputElement} seek
 * @property {HTMLElement} timeEl
 * @property {HTMLButtonElement} playButton
 * @property {HTMLButtonElement} muteButton
 * @property {HTMLButtonElement} favButton
 * @property {HTMLElement} metaEl
 * @property {HTMLElement} repostEl
 * @property {HTMLButtonElement} commentButton
 * @property {HTMLElement} commentsPanel
 * @property {HTMLElement} commentsBackdrop
 * @property {HTMLUListElement} commentsList
 * @property {HTMLElement} commentsEmpty
 * @property {HTMLFormElement} commentsForm
 * @property {HTMLInputElement} commentsInput
 * @property {HTMLElement} burst
 * @property {HTMLButtonElement} prevButton
 * @property {HTMLButtonElement} nextButton
 * @property {number} index
 * @property {Reel | null} reel
 * @property {string} attachedUrl
 * @property {boolean} scrubbing
 * @property {boolean} buffering
 * @property {string} lastTimeText
 * @property {boolean} commentsOpen
 * @property {number} lastTapAt
 * @property {number} tapTimer
 */

/**
 * @template T
 * @param {ParentNode} root
 * @param {string} selector
 * @param {abstract new (...args: any[]) => T} ctor
 * @returns {T}
 */
function must(root, selector, ctor) {
  const el = root.querySelector(selector);
  if (!(el instanceof ctor)) throw new Error(`Reels markup is missing ${selector}`);
  return /** @type {T} */ (el);
}

const viewportEl = must(document, '#reels-viewport', HTMLDivElement);
const spacerTopEl = must(document, '#reel-spacer-top', HTMLDivElement);
const spacerBottomEl = must(document, '#reel-spacer-bottom', HTMLDivElement);
const favFilterButton = must(document, '#fav-filter', HTMLButtonElement);
const favCountEl = must(document, '#fav-count', HTMLSpanElement);
const fullscreenButton = must(document, '#fullscreen-toggle', HTMLButtonElement);
const emptyEl = must(document, '#reels-empty', HTMLElement);
const emptyTitleEl = must(document, '#reels-empty-title', HTMLHeadingElement);
const emptyTextEl = must(document, '#reels-empty-text', HTMLParagraphElement);
const emptyActionEl = must(document, '#reels-empty-action', HTMLButtonElement);
const statusEl = must(document, '#reels-status', HTMLElement);
const templateEl = must(document, '#reel-slide-template', HTMLTemplateElement);
const lovePopupEl = must(document, '#love-popup', HTMLElement);
const loveQuestionEl = must(document, '#love-popup-question', HTMLHeadingElement);
const loveYes1El = must(document, '#love-popup-yes-1', HTMLButtonElement);
const loveYes2El = must(document, '#love-popup-yes-2', HTMLButtonElement);
const loveCloseEl = must(document, '#love-popup-close', HTMLButtonElement);
const themeButtonEl = document.getElementById('theme-toggle');

const allReels = normalizeReels(REELS, ASSETS_BASE);
const fallbackDuration = new Map();
for (const record of REELS) {
  if (typeof record.duration === 'number' && Number.isFinite(record.duration)) {
    fallbackDuration.set(record.id, record.duration);
  }
}
const storage = getBrowserStorage();
const store = createFavouriteStore(storage);
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  favouritesOnly: false,
  /** @type {Reel[]} */
  visible: [],
  /** @type {Map<number, Slide>} */
  slides: new Map(),
  activeIndex: -1,
  playing: true,
  muted: false,
  soundBlocked: false,
  viewedCount: 0,
  nextPopupAt: 6 + Math.floor(Math.random() * 4),
  popupOpen: false,
  /** @type {Set<string>} */
  failedIds: new Set(),
  /** @type {Map<string, number>} */
  retryCounts: new Map(),
  /** @type {number | null} */
  pendingIndex: null,
  programmaticUntil: 0,
  settleTimer: 0,
  scrollRaf: 0,
  resizeRaf: 0,
};

/** @type {Slide[]} */
const slidePool = [];

/** @param {string} text */
function announce(text) {
  statusEl.textContent = text;
}

/** @returns {number} */
function viewportHeight() {
  return Math.max(1, viewportEl.clientHeight);
}

/**
 * @param {Slide} slide
 * @param {string} button
 * @param {string} name
 */
function setIcon(slide, button, name) {
  const use = slide.root.querySelector(`[data-control="${button}"] use`);
  if (use instanceof SVGUseElement) use.setAttribute('href', `${ICON_SPRITE}#${name}`);
}

/** @param {Slide} slide */
function releaseVideo(slide) {
  const { video } = slide;
  slide.attachedUrl = '';
  slide.buffering = false;
  try {
    video.pause();
  } catch {
    /* already paused */
  }
  video.removeAttribute('src');
  video.preload = 'none';
  try {
    video.load();
  } catch {
    /* no source to release */
  }
}

/**
 * @param {Slide} slide
 * @param {boolean} bustRetry
 */
function attachVideo(slide, bustRetry) {
  if (!slide.reel?.videoUrl) return;
  let url = slide.reel.videoUrl;
  if (bustRetry) {
    const n = state.retryCounts.get(slide.reel.id) ?? 0;
    if (n > 0) url = `${url}?retry=${n}`;
  }
  if (slide.attachedUrl === url) return;
  slide.video.src = url;
  slide.attachedUrl = url;
  slide.video.load();
}

/** @param {Slide} slide */
function tryPlay(slide) {
  try {
    const result = slide.video.play();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        // Browsers block unmuted autoplay without a user gesture. Sound-on
        // is the default intent, so fall back to muted playback right now
        // and unmute on the first interaction (see unlockSound).
        if (!state.muted && slide.index === state.activeIndex && slide.video.paused) {
          slide.video.muted = true;
          state.soundBlocked = true;
          const retry = slide.video.play();
          if (retry && typeof retry.catch === 'function') {
            retry.catch(() => paintSlide(slide));
          }
        }
        paintSlide(slide);
      });
    }
  } catch {
    paintSlide(slide);
  }
}

function unlockSound() {
  if (state.muted || !state.soundBlocked) return;
  const slide = state.slides.get(state.activeIndex);
  if (!slide) return;
  slide.video.muted = false;
  state.soundBlocked = false;
  if (state.playing) tryPlay(slide);
  paintSlide(slide);
}

function applyMediaPolicy() {
  for (const slide of state.slides.values()) {
    if (!slide.reel) continue;
    const { video } = slide;
    const isActive = slide.index === state.activeIndex;
    const failed = state.failedIds.has(slide.reel.id);
    if (isActive && !failed) {
      attachVideo(slide, true);
      video.preload = 'auto';
      video.muted = state.muted;
      if (state.playing && !document.hidden) tryPlay(slide);
      else video.pause();
    } else {
      // Only the active clip carries a source. Neighbours render from
      // their posters, which keeps RAM and server load flat while paging.
      releaseVideo(slide);
    }
  }
}

/** @param {number} duration @param {Slide} slide */
function durationFor(slide, duration) {
  if (Number.isFinite(duration) && duration > 0) return duration;
  return slide.reel ? (fallbackDuration.get(slide.reel.id) ?? 0) : 0;
}

/** @param {Slide} slide */
function paintProgress(slide) {
  const duration = durationFor(slide, slide.video.duration);
  const current = Number.isFinite(slide.video.currentTime) ? slide.video.currentTime : 0;
  const fraction = progressFraction(current, duration);
  if (!slide.scrubbing) slide.seek.value = String(Math.round(fraction * 1000) / 10);
  slide.seek.style.setProperty('--seek-progress', `${Math.round(fraction * 1000) / 10}%`);
  const timeText = `${formatTime(current)} / ${formatTime(duration)}`;
  if (slide.lastTimeText !== timeText) {
    slide.lastTimeText = timeText;
    slide.timeEl.textContent = timeText;
  }
  slide.seek.setAttribute('aria-valuetext', `${formatTime(current)} of ${formatTime(duration)}`);
}

/** @param {Slide} slide */
function paintSlide(slide) {
  const reel = slide.reel;
  if (!reel) return;
  const isActive = slide.index === state.activeIndex;
  const failed = state.failedIds.has(reel.id);
  const video = slide.video;
  const ready = isActive && state.playing && !failed && !video.paused && video.readyState >= 2;
  const loading = isActive && state.playing && !failed && !ready && !slide.buffering;
  const buffering = isActive && state.playing && !failed && slide.buffering;

  slide.root.dataset.index = String(slide.index);
  slide.root.dataset.reelId = reel.id;
  slide.root.dataset.active = String(isActive);
  slide.frame.classList.toggle('is-ready', ready);
  slide.frame.classList.toggle('is-playing', isActive && state.playing && !failed && !video.paused);
  slide.frame.classList.toggle('is-loading', loading);
  slide.frame.classList.toggle('is-buffering', buffering);
  slide.frame.classList.toggle('has-error', failed);
  slide.errorBox.hidden = !failed;

  slide.captionEl.textContent = reel.caption;
  slide.glyphUse.setAttribute('href', `${ICON_SPRITE}#${state.playing ? 'icon-pause' : 'icon-play'}`);

  const playLabel = state.playing ? 'Pause reel' : 'Play reel';
  slide.tap.setAttribute('aria-label', playLabel);
  slide.playButton.setAttribute('aria-label', playLabel);
  slide.playButton.setAttribute('aria-pressed', String(!state.playing));
  setIcon(slide, 'play', state.playing ? 'icon-pause' : 'icon-play');

  // Show the active slide's real mute state (autoplay fallback can leave
  // it muted despite sound-on intent); other slides show the intent.
  const shownMuted = isActive ? video.muted : state.muted;
  slide.muteButton.setAttribute('aria-label', shownMuted ? 'Unmute reel' : 'Mute reel');
  slide.muteButton.setAttribute('aria-pressed', String(shownMuted));
  setIcon(slide, 'mute', shownMuted ? 'icon-volume-x' : 'icon-volume');

  const saved = store.has(reel.id);
  slide.favButton.setAttribute('aria-label', saved ? 'Remove from favourites' : 'Save to favourites');
  slide.favButton.setAttribute('aria-pressed', String(saved));

  // Every reel is seen as reposted by Arpit — the overlay always shows.
  slide.repostEl.hidden = false;
  slide.metaEl.classList.add('has-repost');

  slide.commentButton.setAttribute('aria-pressed', String(slide.commentsOpen));
  slide.commentButton.setAttribute('aria-label', slide.commentsOpen ? 'Close comments' : 'Open comments');

  slide.prevButton.disabled = slide.index <= 0;
  slide.nextButton.disabled = slide.index >= state.visible.length - 1;

  const hasMetadata = Number.isFinite(video.duration) && video.duration > 0 && video.readyState > 0;
  slide.seek.disabled = failed || !hasMetadata;
  paintProgress(slide);

  const tabbable = isActive && !failed;
  for (const control of [slide.tap, slide.playButton, slide.muteButton, slide.favButton, slide.commentButton, slide.prevButton, slide.nextButton]) {
    control.tabIndex = tabbable ? 0 : -1;
  }
  slide.seek.tabIndex = tabbable ? 0 : -1;
  slide.tap.disabled = failed;
}

function paintAll() {
  for (const slide of state.slides.values()) paintSlide(slide);
}

function updateChrome() {
  favCountEl.textContent = String(store.count());
  favFilterButton.setAttribute('aria-pressed', String(state.favouritesOnly));
  favFilterButton.setAttribute('aria-label', state.favouritesOnly ? 'Show all reels' : 'Show favourites only');
}

function syncUrl() {
  try {
    const url = new URL(window.location.href);
    const reel = state.visible[state.activeIndex];
    if (reel) url.searchParams.set('reel', reel.id);
    else url.searchParams.delete('reel');
    if (state.favouritesOnly) url.searchParams.set('collection', FAVOURITES_COLLECTION);
    else url.searchParams.delete('collection');
    window.history.replaceState(null, '', url);
  } catch {
    /* history unavailable — deep links are best-effort */
  }
}

/** @returns {Slide} */
function createSlide() {
  const fragment = /** @type {ParentNode} */ (templateEl.content.cloneNode(true));
  const root = must(fragment, '.reel-slide', HTMLElement);
  /** @type {Slide} */
  const slide = {
    root,
    frame: must(root, '.reel-frame', HTMLElement),
    poster: must(root, 'img.reel-poster', HTMLImageElement),
    video: must(root, 'video.reel-video', HTMLVideoElement),
    tap: must(root, '[data-control="tap"]', HTMLButtonElement),
    glyphUse: must(root, '.reel-glyph use', SVGUseElement),
    errorBox: must(root, '.reel-error', HTMLElement),
    captionEl: must(root, '.reel-caption', HTMLElement),
    seek: must(root, 'input.reel-seek', HTMLInputElement),
    timeEl: must(root, '.reel-time', HTMLElement),
    playButton: must(root, '[data-control="play"]', HTMLButtonElement),
    muteButton: must(root, '[data-control="mute"]', HTMLButtonElement),
    favButton: must(root, '[data-control="fav"]', HTMLButtonElement),
    metaEl: must(root, '.reel-meta', HTMLElement),
    repostEl: must(root, '[data-repost]', HTMLElement),
    commentButton: must(root, '[data-control="comment"]', HTMLButtonElement),
    commentsPanel: must(root, '.reel-comments', HTMLElement),
    commentsBackdrop: must(root, '[data-comments-backdrop]', HTMLElement),
    commentsList: must(root, '.reel-comments__list', HTMLUListElement),
    commentsEmpty: must(root, '.reel-comments__empty', HTMLElement),
    commentsForm: must(root, 'form.reel-comments__form', HTMLFormElement),
    commentsInput: must(root, 'input.reel-comments__input', HTMLInputElement),
    burst: must(root, '.reel-burst', HTMLElement),
    prevButton: must(root, '[data-control="prev"]', HTMLButtonElement),
    nextButton: must(root, '[data-control="next"]', HTMLButtonElement),
    index: -1,
    reel: null,
    attachedUrl: '',
    scrubbing: false,
    buffering: false,
    lastTimeText: '',
    commentsOpen: false,
    lastTapAt: 0,
    tapTimer: 0,
  };

  slide.tap.addEventListener('click', () => {
    const now = performance.now();
    if (now - slide.lastTapAt < DOUBLE_TAP_MS) {
      slide.lastTapAt = 0;
      if (slide.tapTimer) {
        window.clearTimeout(slide.tapTimer);
        slide.tapTimer = 0;
      }
      if (slide.reel && !state.failedIds.has(slide.reel.id)) likeSlide(slide);
      return;
    }
    slide.lastTapAt = now;
    slide.tapTimer = window.setTimeout(() => {
      slide.tapTimer = 0;
      slide.lastTapAt = 0;
      togglePlay();
    }, SINGLE_TAP_DELAY_MS);
  });
  slide.playButton.addEventListener('click', () => togglePlay());
  slide.muteButton.addEventListener('click', () => toggleMute());
  slide.favButton.addEventListener('click', () => toggleFavourite(slide));
  slide.commentButton.addEventListener('click', () => toggleComments(slide));
  slide.commentsBackdrop.addEventListener('click', () => setCommentsOpen(slide, false));
  slide.root.querySelector('[data-control="comments-close"]')?.addEventListener('click', () => setCommentsOpen(slide, false));
  slide.commentsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    addComment(slide, slide.commentsInput.value);
    slide.commentsInput.value = '';
    slide.commentsInput.focus({ preventScroll: true });
  });
  slide.prevButton.addEventListener('click', () => goTo(slide.index - 1));
  slide.nextButton.addEventListener('click', () => goTo(slide.index + 1));
  slide.root.querySelector('[data-control="retry"]')?.addEventListener('click', () => retrySlide(slide));
  slide.root.querySelector('[data-control="error-next"]')?.addEventListener('click', () => goTo(slide.index + 1, { instant: true }));

  slide.seek.addEventListener('input', () => {
    slide.scrubbing = true;
    const duration = slide.video.duration;
    if (Number.isFinite(duration) && duration > 0) {
      slide.video.currentTime = (Number(slide.seek.value) / 100) * duration;
    }
    paintProgress(slide);
  });
  slide.seek.addEventListener('change', () => {
    slide.scrubbing = false;
    paintProgress(slide);
  });

  const { video } = slide;
  video.addEventListener('error', () => {
    if (!slide.attachedUrl || !slide.reel) return;
    state.failedIds.add(slide.reel.id);
    slide.buffering = false;
    paintSlide(slide);
    announce("This reel couldn't load. Try again or go to the next reel.");
  });
  for (const eventName of ['loadedmetadata', 'durationchange']) {
    video.addEventListener(eventName, () => { paintProgress(slide); paintSlide(slide); });
  }
  for (const eventName of ['loadeddata', 'canplay', 'playing', 'play']) {
    video.addEventListener(eventName, () => { slide.buffering = false; paintSlide(slide); paintProgress(slide); });
  }
  for (const eventName of ['waiting', 'stalled']) {
    video.addEventListener(eventName, () => { slide.buffering = true; paintSlide(slide); });
  }
  video.addEventListener('pause', () => paintSlide(slide));
  video.addEventListener('emptied', () => paintSlide(slide));
  video.addEventListener('timeupdate', () => { if (slide.index === state.activeIndex) paintProgress(slide); });
  return slide;
}

/** @param {Slide} slide @param {Reel} reel @param {number} index */
function bindSlide(slide, reel, index) {
  releaseVideo(slide);
  slide.reel = reel;
  slide.index = index;
  slide.scrubbing = false;
  slide.buffering = false;
  slide.lastTimeText = '';
  slide.lastTapAt = 0;
  if (slide.tapTimer) {
    window.clearTimeout(slide.tapTimer);
    slide.tapTimer = 0;
  }
  slide.commentsOpen = false;
  slide.commentsPanel.hidden = true;
  slide.commentsBackdrop.hidden = true;
  slide.repostEl.classList.remove('is-jumping');
  slide.burst.classList.remove('is-bursting');
  slide.seek.value = '0';
  slide.seek.style.setProperty('--seek-progress', '0%');
  if (reel.posterUrl) {
    if (slide.poster.getAttribute('src') !== reel.posterUrl) slide.poster.src = reel.posterUrl;
  } else {
    slide.poster.removeAttribute('src');
  }
}

/** @param {number} center */
function renderWindow(center) {
  const total = state.visible.length;
  if (total === 0) {
    spacerTopEl.style.height = '0%';
    spacerBottomEl.style.height = '0%';
    return;
  }
  const start = clamp(center - WINDOW_RADIUS, 0, total - 1);
  const end = clamp(center + WINDOW_RADIUS, 0, total - 1);
  spacerTopEl.style.height = `${start * 100}%`;
  spacerBottomEl.style.height = `${(total - 1 - end) * 100}%`;

  for (const [index, slide] of [...state.slides.entries()]) {
    if (index < start || index > end) {
      releaseVideo(slide);
      slide.root.remove();
      state.slides.delete(index);
      slidePool.push(slide);
    }
  }

  for (let index = start; index <= end; index += 1) {
    const reel = state.visible[index];
    if (!reel) continue;
    let slide = state.slides.get(index);
    if (!slide) {
      slide = slidePool.pop() ?? createSlide();
      bindSlide(slide, reel, index);
      state.slides.set(index, slide);
    } else if (slide.reel?.id !== reel.id) {
      bindSlide(slide, reel, index);
    } else {
      slide.index = index;
    }
    if (slide.root.parentElement !== viewportEl) viewportEl.insertBefore(slide.root, spacerBottomEl);
  }

  // Keep DOM order matching index order.
  let cursor = spacerTopEl.nextSibling;
  for (let index = start; index <= end; index += 1) {
    const slide = state.slides.get(index);
    if (!slide) continue;
    if (cursor !== slide.root) viewportEl.insertBefore(slide.root, cursor);
    cursor = slide.root.nextSibling;
  }
}

function clearSlides() {
  for (const slide of state.slides.values()) {
    releaseVideo(slide);
    slide.root.remove();
    slidePool.push(slide);
  }
  state.slides.clear();
  spacerTopEl.style.height = '0%';
  spacerBottomEl.style.height = '0%';
}

/**
 * @param {number} index
 * @param {{ instant?: boolean, alignScroll?: boolean }} [options]
 */
function activate(index, options = {}) {
  const total = state.visible.length;
  if (total === 0) return;
  const target = clampIndex(index, total);
  const changed = target !== state.activeIndex;
  state.activeIndex = target;
  if (changed) {
    state.playing = true;
    state.muted = false;
    state.soundBlocked = false;
    state.viewedCount += 1;
    // Instant jumps (Home/End, filter rebuilds) never trigger the popup.
    if (!options.instant && state.viewedCount >= state.nextPopupAt && !state.popupOpen) {
      const commentsBusy = [...state.slides.values()].some((slide) => slide.commentsOpen);
      if (commentsBusy) state.nextPopupAt = state.viewedCount + 1;
      else showLovePopup();
    }
  }
  renderWindow(target);
  applyMediaPolicy();
  paintAll();
  if (changed) {
    const activeSlide = state.slides.get(target);
    if (activeSlide) playRepostBounce(activeSlide);
  }
  updateChrome();
  syncUrl();
  const reel = state.visible[target];
  if (reel) announce(reel.caption ? `Now playing. ${reel.caption}` : 'Now playing.');

  if (options.alignScroll !== false) {
    const top = target * viewportHeight();
    const smooth = !options.instant && !reducedMotionQuery.matches;
    if (smooth) viewportEl.scrollTo({ top, behavior: 'smooth' });
    else viewportEl.scrollTop = top;
  }
}

function showEmptyState() {
  emptyEl.hidden = false;
  if (allReels.length === 0) {
    emptyTitleEl.textContent = 'No reels yet';
    emptyTextEl.textContent = 'When a first reel is added, it will show up here.';
    emptyActionEl.hidden = true;
  } else {
    emptyTitleEl.textContent = 'No favourites yet';
    emptyTextEl.textContent = 'Tap the heart on any reel to save it here, my girl.';
    emptyActionEl.hidden = false;
  }
}

/**
 * @param {{ reelId?: string, index?: number }} [preferred]
 */
function rebuildVisible(preferred = {}) {
  clearSlides();
  state.visible = state.favouritesOnly
    ? filterReels(allReels, FAVOURITES_COLLECTION, store.all())
    : [...allReels];
  state.pendingIndex = null;
  window.clearTimeout(state.settleTimer);
  state.settleTimer = 0;
  updateChrome();

  if (state.visible.length === 0) {
    state.activeIndex = -1;
    viewportEl.scrollTop = 0;
    showEmptyState();
    syncUrl();
    return;
  }

  emptyEl.hidden = true;
  let index = 0;
  if (preferred.reelId) {
    const found = state.visible.findIndex((reel) => reel.id === preferred.reelId);
    if (found >= 0) index = found;
  }
  if (!preferred.reelId && typeof preferred.index === 'number') {
    index = clampIndex(preferred.index, state.visible.length);
  }
  state.activeIndex = -1;
  activate(index, { instant: true });
}

/**
 * @param {number} target
 * @param {{ instant?: boolean }} [options]
 */
function goTo(target, options = {}) {
  const total = state.visible.length;
  if (total === 0) return;
  const clamped = clampIndex(target, total);
  const instant = options.instant || reducedMotionQuery.matches || !state.slides.has(clamped);
  state.pendingIndex = clamped;
  // Keep the target armed briefly after a programmatic jump: browsers can
  // still roll a native keyboard-scroll animation into the viewport, and
  // the settle handler snaps back instead of skipping a reel.
  state.programmaticUntil = performance.now() + 700;
  activate(clamped, { instant });
}

function togglePlay() {
  if (state.visible.length === 0 || state.activeIndex < 0) return;
  state.playing = !state.playing;
  const slide = state.slides.get(state.activeIndex);
  if (!slide) return;
  if (state.playing) {
    slide.video.muted = state.muted;
    tryPlay(slide);
  } else {
    slide.video.pause();
  }
  paintSlide(slide);
  announce(state.playing ? 'Playing.' : 'Paused.');
}

function toggleMute() {
  if (state.activeIndex < 0) return;
  state.muted = !state.muted;
  if (!state.muted) state.soundBlocked = false;
  const slide = state.slides.get(state.activeIndex);
  if (slide) slide.video.muted = state.muted;
  paintAll();
  announce(state.muted ? 'Muted.' : 'Sound on.');
}

document.addEventListener('pointerdown', unlockSound);
document.addEventListener('keydown', unlockSound);

/** @param {Slide} slide */
function retrySlide(slide) {
  if (!slide.reel) return;
  state.failedIds.delete(slide.reel.id);
  state.retryCounts.set(slide.reel.id, (state.retryCounts.get(slide.reel.id) ?? 0) + 1);
  slide.attachedUrl = '';
  releaseVideo(slide);
  slide.buffering = false;
  applyMediaPolicy();
  paintSlide(slide);
}

/** @param {Slide} slide */
function toggleFavourite(slide) {
  if (!slide.reel) return;
  const reelId = slide.reel.id;
  const { saved } = store.toggle(reelId);
  updateChrome();

  if (state.favouritesOnly && !saved) {
    const oldIndex = slide.index;
    const nextVisible = state.visible.filter((reel) => reel.id !== reelId);
    if (nextVisible.length === 0) {
      rebuildVisible({ reelId });
    } else {
      rebuildVisible({ index: Math.min(oldIndex, nextVisible.length - 1) });
    }
    announce('Removed from favourites.');
    return;
  }

  paintAll();
  announce(saved ? 'Saved to favourites.' : 'Removed from favourites.');
}

// ---------- Repost overlay (Arpit reposted every reel) ----------

/** @param {Slide} slide */
function playRepostBounce(slide) {
  slide.repostEl.classList.remove('is-jumping');
  void slide.repostEl.offsetWidth;
  slide.repostEl.classList.add('is-jumping');
  window.setTimeout(() => slide.repostEl.classList.remove('is-jumping'), 650);
}

// ---------- Random love popup ----------

function showLovePopup() {
  if (state.popupOpen) return;
  state.popupOpen = true;
  loveQuestionEl.textContent = LOVE_QUESTIONS[Math.floor(Math.random() * LOVE_QUESTIONS.length)] ?? 'Do you like Arpit?';
  lovePopupEl.hidden = false;
  loveYes1El.focus({ preventScroll: true });
}

/** @param {boolean} answered */
function closeLovePopup(answered) {
  if (!state.popupOpen) return;
  state.popupOpen = false;
  lovePopupEl.hidden = true;
  state.nextPopupAt = state.viewedCount + 5 + Math.floor(Math.random() * 6);
  if (answered) {
    const slide = state.slides.get(state.activeIndex);
    if (slide) burstLike(slide);
  }
}

loveYes1El.addEventListener('click', () => closeLovePopup(true));
loveYes2El.addEventListener('click', () => closeLovePopup(true));
loveCloseEl.addEventListener('click', () => closeLovePopup(false));

/** @param {Slide} slide */
function burstLike(slide) {
  slide.burst.classList.remove('is-bursting');
  void slide.burst.offsetWidth;
  slide.burst.classList.add('is-bursting');
  window.setTimeout(() => slide.burst.classList.remove('is-bursting'), 600);
}

/** @param {Slide} slide */
function likeSlide(slide) {
  if (!slide.reel) return;
  if (!store.has(slide.reel.id)) toggleFavourite(slide);
  burstLike(slide);
}

// ---------- Comments (local only, per reel) ----------

/** One unique comment from Arpit for each reel, matched by reel number. */
const ARPIT_COMMENTS = [
  "Caught you behind the mask again. Still the most recognizable girl in any room.",
  "Mint green and flowers in your hair — you really are my favourite season.",
  "That embroidery, that glow. Somebody's whole personality is just being this pretty.",
  "I hope you come back to this reel on loop, because I keep watching it.",
  "Henna, mask, and those eyes. Dangerous combination, my girl.",
  "That tilted smile should be illegal before breakfast.",
  "Softest look on the internet today, and it's not close.",
  "Two frames, both perfect. The camera simply cannot lose with you.",
  "Gold bangles and that helpless laugh — this frame is pure happiness.",
  "One look was supposed to be enough, but here I am still looking.",
  "Henna this pretty deserves its own gallery. So do you.",
  "Old-song glow, yellow sheer dupatta — timeless girl, timeless taste.",
  "Sunshine in an outfit. How is anyone supposed to concentrate after this?",
  "Film strip of yeses. Every single frame: yes.",
  "Even the shadows behave around you. Look at this frame.",
  "Stuck on you is not a lyric here, it's a lifestyle.",
  "Your reflection in the mirror is competing with you and losing.",
  "That knowing look. You know exactly what you're doing to me.",
  "Purple light, forehead touch, eye contact. I felt that through the screen.",
  "Dog ears + cheek rest = my entire weakness in one frame.",
  "That girl is real, and somehow she's mine. Still can't believe it some days.",
  "Glasses, stars, pink outfit. Nerd-cute final boss.",
  "Peace sign with a dog nose. Comedy and beauty in one take.",
  "Curtains, lace, dog ears. Drama queen behavior, I approve.",
  "Hand in hair by the curtains — I know this pose, I love this pose.",
  "Blurry because you couldn't stop laughing. My favorite kind of blur.",
  "Soft blue morning energy. Gentle girl, gentle heart.",
  "Earphones in, world off. Wonder what song you're stealing my heart to.",
  "Pointing at me mid-dance like you choose me every time. I choose you too.",
  "Eyes closed, laughing hard. This sound lives in my head rent-free.",
  "Face filling the frame. My favorite place in the world right now.",
  "That little pout should come with a warning label.",
  "Mid-word, tilted, caught off guard — still somehow the best frame here.",
  "Red flower in teal hair days. Spring called, it wants its look back.",
  "Sleepy hair-up look is dangerously cute, just saying.",
  "That big blurry smile could fix a bad day in one second.",
  "Red lips split-frame energy. Bold girl era, fully unlocked.",
  "Wavy hair, red lips, camera too close. Zero survival chances.",
  "Giggle so hard the video blurred. Relatable, honestly.",
  "Double trouble in teal and yellow. Both of you, mine to adore.",
  "Addicted is the correct word. No notes.",
  "Pearl pins, cream outfit, quiet elegance. Regal without trying.",
  "Hello Kitty stickers and that soft stare. Sweet times two, indeed.",
  "Black top plus pony sticker chaos. Perfectly you.",
  "Two smiling yous in yellow. My happiness, multiplied.",
  "Head back, laughing at something. I want to be whatever made you laugh.",
  "Cheeky grin in beige embroidery. We don't like it, we love it — correct.",
  "Seated like royalty by the framed art. Classy before classy was cool.",
  "Sideways on the bed, mid-laugh, zero filter. My favorite version of you.",
  "Eyes closed mid-blink and still the cutest frame in this whole site.",
  "Glasses on, attitude up. The bold text is just describing you.",
  "Car selfie with hearts in your hair. Shotgun seat of my heart, permanently yours.",
  "Flower in hair, car-day glow. Windows-down kind of pretty.",
  "Golden frame, tilted smile. You are quite literally the picture.",
  "Your account, your rules — and my whole heart, observing every rule respectfully.",
  "Lilies in the corners losing a beauty contest to the center of the frame.",
  "You said stop, I heard 'continue being obsessed'. Correct translation.",
  "Blue satin close-up that just says baby you. It's always you.",
  "That pink shine. Glow different when it's yours.",
  "Zoomed-in embroidery and my whole attention zoomed in with it.",
  "Shy behind a sticker, still the loudest beauty in the frame.",
  "Henna hands resting on floral sheets. Peace looks powerful on you.",
  "Full sharara, fixing your hair. The whole occasion, every single time.",
  "Cream and gold with henna at the edge. Festive even on a random Tuesday.",
  "Black-and-white and laughing by moon curtains. Timeless smile, certified.",
  "Red glow and 'usse zyada' — more than words. Always more.",
  "'I love myself' pixel energy. Confident queen behavior, my girl.",
  "Him staring at your pictures with a mug. Me, every day, no mug needed.",
  "Monochrome portrait, soft stare. Art galleries could learn from this frame.",
  "Kiss filter everywhere and somehow you're still the main character.",
  "Press rewind forever. This blue double-frame deserves a loop.",
  "Star sparkles over green plaid. Constellation-level pretty, confirmed.",
  "Roasting your own shakal on a laptop screen. Even self-roast is adorable.",
  "From behind, outdoors, hair flip. Mystery from every angle.",
  "Hello Kitty filter found its match in yellow. Cute squared.",
  "Flame effects in yellow doubles. You're the fire, the frame is just decoration.",
  "Four frames plus that grin inset. Every tile is a keeper.",
  "Cat ears, tongue out. Playful you is a top-tier you.",
  "Gold border, tilted, beaming. Sunshine, framed.",
  "Dark portrait, bold lips. Heard you. Still not stopping.",
  "Red shades and a fake mustache. Funny you is my favorite you.",
  "Maroon embroidery behind the mask. Eyes doing all the talking, again.",
  "Fuzzy yellow hat, mask, glasses. Cozy chaos supremacy.",
  "Encore under purple hearts. Replay value: infinite, just like you.",
];

/**
 * @param {string} reelId
 * @returns {string}
 */
function arpitCommentFor(reelId) {
  const match = /(\d+)$/.exec(reelId);
  const n = match ? Number(match[1]) : 0;
  const index = (((n - 1) % ARPIT_COMMENTS.length) + ARPIT_COMMENTS.length) % ARPIT_COMMENTS.length;
  return ARPIT_COMMENTS[index] ?? ARPIT_COMMENTS[0] ?? '';
}

/** @type {Record<string, string[]>} */
const commentsByReel = (() => {
  try {
    const raw = storage?.getItem(COMMENTS_STORAGE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    /* start empty when stored comments are unreadable */
  }
  return {};
})();

function persistComments() {
  try {
    storage?.setItem(COMMENTS_STORAGE_KEY, JSON.stringify(commentsByReel));
  } catch {
    /* keep comments in memory for this view */
  }
}

/**
 * @param {string} reelId
 * @returns {string[]}
 */
function commentsFor(reelId) {
  const list = commentsByReel[reelId];
  return Array.isArray(list) ? list.filter((text) => typeof text === 'string') : [];
}

/** @param {Slide} slide */
function renderComments(slide) {
  if (!slide.reel) return;
  const texts = commentsFor(slide.reel.id);
  slide.commentsList.replaceChildren();

  const arpitItem = document.createElement('li');
  arpitItem.className = 'reel-comments__arpit';
  const avatar = document.createElement('img');
  avatar.className = 'reel-comments__avatar';
  avatar.src = ARPIT_PFP_URL;
  avatar.alt = '';
  avatar.width = 68;
  avatar.height = 68;
  avatar.loading = 'lazy';
  avatar.decoding = 'async';
  const body = document.createElement('span');
  body.className = 'reel-comments__body';
  const name = document.createElement('span');
  name.className = 'reel-comments__name';
  name.textContent = 'Arpit';
  const arpitText = document.createElement('span');
  arpitText.className = 'reel-comments__text';
  arpitText.textContent = arpitCommentFor(slide.reel.id);
  body.append(name, arpitText);
  arpitItem.append(avatar, body);
  slide.commentsList.append(arpitItem);

  for (const text of texts) {
    const item = document.createElement('li');
    item.textContent = text;
    slide.commentsList.append(item);
  }
  slide.commentsEmpty.hidden = texts.length > 0;
  slide.commentsList.scrollTop = slide.commentsList.scrollHeight;
}

/**
 * @param {Slide} slide
 * @param {string} text
 */
function addComment(slide, text) {
  if (!slide.reel) return;
  const clean = text.trim().slice(0, 140);
  if (!clean) return;
  commentsByReel[slide.reel.id] = [...commentsFor(slide.reel.id), clean];
  persistComments();
  renderComments(slide);
  announce('Comment posted.');
}

/**
 * @param {Slide} slide
 * @param {boolean} open
 */
function setCommentsOpen(slide, open) {
  slide.commentsOpen = open;
  slide.commentsPanel.hidden = !open;
  slide.commentsBackdrop.hidden = !open;
  slide.commentButton.setAttribute('aria-pressed', String(open));
  slide.commentButton.setAttribute('aria-label', open ? 'Close comments' : 'Open comments');
  if (open) {
    renderComments(slide);
    slide.commentsInput.focus({ preventScroll: true });
  }
}

/** @param {Slide} slide */
function toggleComments(slide) {
  setCommentsOpen(slide, !slide.commentsOpen);
}

function toggleFullscreen() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  } catch {
    /* Fullscreen unavailable in this context — the feed still works. */
  }
}

/** @param {boolean} entered */
function paintFullscreen(entered) {
  fullscreenButton.setAttribute('aria-pressed', String(entered));
  fullscreenButton.setAttribute('aria-label', entered ? 'Exit full screen' : 'Enter full screen');
  fullscreenButton.title = entered ? 'Exit full screen' : 'Full screen';
  const use = fullscreenButton.querySelector('use');
  if (use instanceof SVGUseElement) {
    use.setAttribute('href', `${ICON_SPRITE}#${entered ? 'icon-shrink' : 'icon-expand'}`);
  }
}

function scheduleSettle() {
  window.clearTimeout(state.settleTimer);
  state.settleTimer = window.setTimeout(() => {
    const total = state.visible.length;
    if (total === 0) return;
    const raw = clampIndex(Math.round(viewportEl.scrollTop / viewportHeight()), total);
    if (state.pendingIndex !== null) {
      if (raw === state.pendingIndex) {
        state.pendingIndex = null;
        return;
      }
      if (performance.now() < state.programmaticUntil) {
        viewportEl.scrollTop = state.pendingIndex * viewportHeight();
        scheduleSettle();
        return;
      }
      state.pendingIndex = null;
      if (raw !== state.activeIndex) activate(raw, { alignScroll: false });
      return;
    }
    if (raw !== state.activeIndex) activate(raw, { alignScroll: false });
    else {
      const top = state.activeIndex * viewportHeight();
      if (Math.abs(viewportEl.scrollTop - top) > 2) viewportEl.scrollTop = top;
    }
  }, SETTLE_MS);
}

function handleScroll() {
  if (state.scrollRaf) return;
  state.scrollRaf = window.requestAnimationFrame(() => {
    state.scrollRaf = 0;
    const total = state.visible.length;
    if (total === 0) return;
    const raw = clampIndex(Math.round(viewportEl.scrollTop / viewportHeight()), total);

    if (state.pendingIndex === null && !state.slides.has(raw)) {
      renderWindow(raw);
      applyMediaPolicy();
      paintAll();
    }
    if (state.pendingIndex !== null && raw === state.pendingIndex) {
      window.clearTimeout(state.settleTimer);
      state.settleTimer = window.setTimeout(() => { state.pendingIndex = null; }, SETTLE_MS);
      return;
    }
    scheduleSettle();
  });
}

viewportEl.addEventListener('scroll', handleScroll, { passive: true });

window.addEventListener('resize', () => {
  if (state.resizeRaf) return;
  state.resizeRaf = window.requestAnimationFrame(() => {
    state.resizeRaf = 0;
    if (state.activeIndex >= 0) {
      renderWindow(state.activeIndex);
      viewportEl.scrollTop = state.activeIndex * viewportHeight();
      paintAll();
    }
  });
});

document.addEventListener('visibilitychange', () => {
  const slide = state.slides.get(state.activeIndex);
  if (!slide) return;
  if (document.hidden) slide.video.pause();
  else if (state.playing) tryPlay(slide);
  paintSlide(slide);
});

document.addEventListener('fullscreenchange', () => {
  paintFullscreen(Boolean(document.fullscreenElement));
  if (state.activeIndex >= 0) {
    window.requestAnimationFrame(() => {
      viewportEl.scrollTop = state.activeIndex * viewportHeight();
    });
  }
});

/** @param {KeyboardEvent} event */
function onKeyDown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape') {
    if (state.popupOpen) {
      closeLovePopup(false);
      event.preventDefault();
      return;
    }
    const slide = state.slides.get(state.activeIndex);
    if (slide?.commentsOpen) {
      setCommentsOpen(slide, false);
      event.preventDefault();
    }
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  const editable = target?.closest('input, textarea, select, [contenteditable="true"]');
  if (editable) return;
  if (state.visible.length === 0) return;
  if (state.popupOpen) return;

  const base = state.pendingIndex ?? state.activeIndex;
  const key = event.key;
  const lower = key.toLowerCase();

  if (key === 'ArrowDown' || key === 'ArrowRight' || lower === 'j') {
    event.preventDefault();
    goTo(base + 1);
  } else if (key === 'ArrowUp' || key === 'ArrowLeft' || lower === 'k') {
    event.preventDefault();
    goTo(base - 1);
  } else if (key === 'Home') {
    event.preventDefault();
    goTo(0, { instant: true });
  } else if (key === 'End') {
    event.preventDefault();
    goTo(state.visible.length - 1, { instant: true });
  } else if (key === ' ' || key === 'Spacebar') {
    if (event.repeat) return;
    if (target?.closest('button, a, [role="button"]')) return;
    event.preventDefault();
    togglePlay();
  } else if (lower === 'm') {
    if (!event.repeat) toggleMute();
  } else if (lower === 'l') {
    if (!event.repeat) {
      const slide = state.slides.get(state.activeIndex);
      if (slide) toggleFavourite(slide);
    }
  } else if (lower === 'f') {
    if (!event.repeat) toggleFullscreen();
  }
}
document.addEventListener('keydown', onKeyDown);

favFilterButton.addEventListener('click', () => {
  const currentReel = state.visible[state.activeIndex];
  state.favouritesOnly = !state.favouritesOnly;
  state.playing = true;
  state.muted = false;
  state.soundBlocked = false;
  rebuildVisible({ reelId: currentReel?.id });
  announce(state.favouritesOnly ? 'Showing favourites.' : 'Showing all reels.');
});

emptyActionEl.addEventListener('click', () => {
  state.favouritesOnly = false;
  rebuildVisible({});
  announce('Showing all reels.');
});

window.addEventListener('storage', (event) => {
  if (event.key === COMMENTS_STORAGE_KEY) {
    try {
      const raw = storage?.getItem(COMMENTS_STORAGE_KEY);
      const data = raw ? JSON.parse(raw) : null;
      for (const key of Object.keys(commentsByReel)) delete commentsByReel[key];
      if (data && typeof data === 'object' && !Array.isArray(data)) Object.assign(commentsByReel, data);
    } catch {
      /* keep current comments */
    }
    const slide = state.slides.get(state.activeIndex);
    if (slide?.commentsOpen) renderComments(slide);
    return;
  }
  if (event.key !== FAVOURITES_STORAGE_KEY && event.key !== null) return;
  store.reload();
  updateChrome();
  if (state.favouritesOnly) {
    const currentReel = state.visible[state.activeIndex];
    rebuildVisible({ reelId: currentReel?.id });
  } else {
    paintAll();
  }
});

if (themeButtonEl instanceof HTMLButtonElement) {
  initThemeToggle(themeButtonEl, document, storage);
}

initLoadingVeil();
initParticles();
initCatWidget('../assets/img/cat/');
initPageTransitions();

if (!document.fullscreenEnabled) {
  fullscreenButton.hidden = true;
}
fullscreenButton.addEventListener('click', toggleFullscreen);
paintFullscreen(Boolean(document.fullscreenElement));

// ---------- Boot ----------
const bootParams = new URLSearchParams(window.location.search);
const bootFilter = resolveFilterId(bootParams.get('collection'), allReels);
state.favouritesOnly = bootFilter === FAVOURITES_COLLECTION;
state.visible = state.favouritesOnly
  ? filterReels(allReels, FAVOURITES_COLLECTION, store.all())
  : [...allReels];

if (state.visible.length === 0) {
  updateChrome();
  showEmptyState();
  syncUrl();
} else {
  // Opening Reels without a ?reel= link starts on a random reel — never
  // always the first one. An explicit deep link still wins.
  const requestedIndex = findReelIndex(state.visible, bootParams.get('reel'));
  const startIndex =
    requestedIndex >= 0 ? requestedIndex : Math.floor(Math.random() * state.visible.length);
  emptyEl.hidden = true;
  state.activeIndex = -1;
  activate(startIndex, { instant: true });
  window.requestAnimationFrame(() => {
    viewportEl.scrollTop = state.activeIndex * viewportHeight();
  });
}
updateChrome();
