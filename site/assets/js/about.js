// About page: theme toggle, loading veil, page transitions, pixel cat.

import { getBrowserStorage } from './favourites.js';
import { initThemeToggle } from './theme.js';
import { initCatWidget } from './cat-widget.js';
import { initParticles } from './particles.js';
import { initPageTransitions } from './page-transition.js';
import { initLoadingVeil } from './loading-veil.js';

const themeButton = document.getElementById('theme-toggle');
if (themeButton instanceof HTMLButtonElement) {
  initThemeToggle(themeButton, document, getBrowserStorage());
}

initLoadingVeil();
initParticles();
initCatWidget('../assets/img/cat/');
initPageTransitions();
