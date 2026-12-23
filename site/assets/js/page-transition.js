// Smooth page transitions: internal page-to-page links fade/slide the
// current screen out (220ms), then navigate; the destination shell plays
// a matching rise-in (CSS). Same-page anchors, new-tab/modifier clicks,
// and reduced-motion users skip the delay entirely.

export function initPageTransitions() {
  document.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const found = target?.closest('a[href]');
    if (!found) return;
    const anchor = /** @type {HTMLAnchorElement} */ (found);
    if (anchor.target && anchor.target !== '_self') return;
    let url;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

    event.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.body.classList.add('is-leaving');
    window.setTimeout(
      () => {
        window.location.href = url.href;
      },
      reduced ? 0 : 300,
    );
  });

  // Back/forward cache restores the page mid-transition: settle it back.
  window.addEventListener('pageshow', () => {
    document.body.classList.remove('is-leaving');
  });
}
