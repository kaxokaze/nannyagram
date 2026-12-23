// Loading veil: full-screen pixel loading screen shown until the page is
// ready (window load), held a minimum beat so the progress bar reads as a
// deliberate Minecraft-style load, then faded and removed from the DOM.

const MIN_DISPLAY_MS = 1050;
const FADE_MS = 320;
// Reels must be usable almost immediately: its veil is a quick flash.
const REELS_MIN_DISPLAY_MS = 120;
const REELS_FADE_MS = 180;

export function initLoadingVeil() {
  // The inline boot script in each page owns the veil clock (it starts at
  // parse time, before the module graph loads); this module is only the
  // fallback for when that script is absent.
  const win = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (window));
  if (win.__veilHandled || win.__veilT0 !== undefined) return;
  const veil = document.getElementById('load-veil');
  if (!veil) return;
  const veilEl = veil;

  const catImg = veil.querySelector('.load-veil__cat');
  if (catImg instanceof HTMLImageElement) {
    catImg.src = catImg.src.replace(/cat_idle_\d/, `cat_idle_${1 + Math.floor(Math.random() * 3)}`);
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isReels = document.body.classList.contains('reels-page');
  const minDisplayMs = isReels ? REELS_MIN_DISPLAY_MS : MIN_DISPLAY_MS;
  const fadeMs = isReels ? REELS_FADE_MS : FADE_MS;
  const startedAt = performance.now();
  let hidden = false;

  function hide() {
    if (hidden) return;
    hidden = true;
    const waited = performance.now() - startedAt;
    const extra = reduced ? 0 : Math.max(0, minDisplayMs - waited);
    window.setTimeout(() => {
      veilEl.classList.add('is-done');
      window.setTimeout(() => veilEl.remove(), fadeMs + 60);
    }, extra);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    hide();
  } else {
    // DOMContentLoaded, not window load: media/fonts must not hold the
    // veil hostage (reels should clear in well under half a second).
    document.addEventListener('DOMContentLoaded', hide, { once: true });
    // Never trap the page behind the veil if parsing stalls.
    window.setTimeout(hide, 2500);
  }
}
