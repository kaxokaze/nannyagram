// Loading veil: full-screen pixel loading screen shown until the page is
// ready (window load), held a minimum beat so the progress bar reads as a
// deliberate Minecraft-style load, then faded and removed from the DOM.

const MIN_DISPLAY_MS = 550;
const FADE_MS = 320;

export function initLoadingVeil() {
  const veil = document.getElementById('load-veil');
  if (!veil) return;
  const veilEl = veil;

  const catImg = veil.querySelector('.load-veil__cat');
  if (catImg instanceof HTMLImageElement) {
    catImg.src = catImg.src.replace(/cat_idle_\d/, `cat_idle_${1 + Math.floor(Math.random() * 3)}`);
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startedAt = performance.now();
  let hidden = false;

  function hide() {
    if (hidden) return;
    hidden = true;
    const waited = performance.now() - startedAt;
    const extra = reduced ? 0 : Math.max(0, MIN_DISPLAY_MS - waited);
    window.setTimeout(() => {
      veilEl.classList.add('is-done');
      window.setTimeout(() => veilEl.remove(), FADE_MS + 60);
    }, extra);
  }

  if (document.readyState === 'complete') {
    hide();
  } else {
    window.addEventListener('load', hide, { once: true });
    // Never trap the page behind the veil if load stalls.
    window.setTimeout(hide, 2500);
  }
}
