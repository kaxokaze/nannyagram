// Pixel cat widget: lives fixed at the bottom-right, just above the
// footer, on both pages. Random idle variant on load; click swaps to the
// clicked frame with a squared-heart burst for 1.5s; double-click summons
// a smaller buddy cat; every cat can be dragged around. Decorative only —
// it never touches page layout or the reels controls.

const CAT_COUNT = 3;
const MAX_CATS = 6;
const HEART_BURST_MS = 1500;

const ARRIVAL_LINES = [
  'hi im nany, im a cat!',
  "hii i'm nany, the cat!",
  "hi! i'm nany. nice reels, huh?",
  "hi hi, nany here! don't be shy.",
];

/** 99 cheesy compliments for Nabiya, each under 10 words. */
const COMPLIMENT_LINES = [
  'Nabiya, your smile ruins my focus.',
  'Your laugh is my favorite sound.',
  'You make ordinary days feel magic.',
  'Pretty girl, pretty heart, pretty everything.',
  'Your eyes hold my whole universe.',
  "Every reel proves you're unforgettable.",
  "Nabiya, you're my favorite notification.",
  'Your voice lives in my head.',
  'Too cute is literally your personality.',
  'My favorite view is simply you.',
  'You make blushing an understatement.',
  'Your smile could fix anything.',
  "Nabiya, you're my softest place.",
  'Watching you is my favorite hobby.',
  'You glow different, Nabiya, always.',
  'My heart chose you, repeatedly.',
  'Your presence feels like home.',
  "Pretty doesn't cover half of you.",
  'Your hands deserve holding, forever.',
  "Nabiya, you're dangerously adorable today.",
  'That outfit was a whole moment.',
  'Your dimple should be illegal.',
  'Home is wherever you laugh.',
  "You're my favorite hello, daily.",
  "Nabiya, you make hearts flutter.",
  'Soft heart, strongest girl, mine.',
  'Your vibe fixes bad days.',
  'Every frame of you wins.',
  "You're prettier than every filter.",
  'My favorite chapter is you.',
  "Nabiya, you sparkle without trying.",
  'Your giggle is pure medicine.',
  'You deserve flowers and forehead kisses.',
  'My favorite person, no competition.',
  "Nabiya, stay this golden always.",
  'Your kindness is your superpower.',
  'That pout ruins me completely.',
  "You're my calm and chaos.",
  'Nabiya makes every day softer.',
  'Your eyes talk before you do.',
  'Somehow you outcute every filter.',
  "You're my favorite hello again.",
  "Nabiya, you're effortlessly breathtaking, honestly.",
  'Your hand belongs in mine.',
  'Every mood of yours, loved.',
  "You're my favorite notification, daily.",
  'Nabiya, blushing looks perfect on you.',
  'Your smile could end wars.',
  'My favorite distraction is you.',
  "You're too cute, it's unfair.",
  'Nabiya, your laugh is home.',
  'Softest reel thief ever spotted.',
  'Your presence improves everything nearby.',
  'My heart does backflips daily.',
  "Nabiya, you're my golden hour.",
  'That wink should be illegal.',
  "You're prettier in every timeline.",
  'My favorite person, my girl.',
  'Nabiya, you bloom effortlessly daily.',
  'Your happiness is my hobby.',
  'Cute face, kindest heart, mine.',
  "You're my favorite thought, always.",
  'Nabiya, steal hearts professionally, please.',
  'Your blush is my weakness.',
  'Every day with you sparkles.',
  "You're my favorite plot twist.",
  'Nabiya, your vibe is sunshine.',
  'Your dimples cause beautiful damage.',
  'My favorite story is you.',
  "You're art, Nabiya, living art.",
  'That laugh deserves an encore.',
  'You make silence feel comfortable.',
  "Nabiya, you're my soft place.",
  'Your forehead kisses are pending.',
  'Prettiest distraction in existence, confirmed.',
  "You're my favorite notification sound.",
  'Nabiya, your heart is gold.',
  'Every version of you wins.',
  "You're dangerously sweet, Nabiya, warned.",
  'My favorite hello is you.',
  'Your smile deserves a museum.',
  "Nabiya, you're my favorite view.",
  'Blushing Nabiya is my weakness.',
  "You're my calmest chaos, ever.",
  'Your laugh should be a ringtone.',
  "Nabiya, you're pure sunshine today.",
  'My heart whispers your name.',
  "You're prettier than golden hour.",
  'Nabiya, stay impossibly cute forever.',
  'Your hands fit mine perfectly.',
  'Favorite person in every world.',
  "You're my favorite distraction, Nabiya.",
  'That smile ends arguments instantly.',
  "Nabiya, you're my happy place.",
  'Your blush makes days brighter.',
  'My favorite reel is you.',
  "You're loved beyond measure, Nabiya.",
  'Stay soft, stay golden, Nabiya.',
  'Forever favorite: Nabiya, obviously you.',
];

/**
 * @param {string} baseUrl Path prefix for the sprite files, e.g. './assets/img/cat/'.
 */
export function initCatWidget(baseUrl) {
  if (document.querySelector('.cat-widget')) return;

  // The cat lives in the middle 60% of the screen width (20% margins each
  // side, at least 20px), so it never covers the side borders or text there.
  /** @param {number} catWidth @returns {{ min: number, max: number }} */
  function wanderBounds(catWidth) {
    const edge = window.innerWidth - catWidth >= 40 ? 20 : 8;
    const min = Math.max(edge, window.innerWidth * 0.2);
    const max = Math.min(window.innerWidth - catWidth - edge, window.innerWidth * 0.8 - catWidth);
    return { min, max: Math.max(min, max) };
  }

  /**
   * @param {number} variant 0..2
   * @param {boolean} small
   * @param {{ left: number, top: number } | null} position Fixed left/top when summoned.
   * @param {boolean} [main] The original cat: speaks and wanders on its own.
   * @returns {HTMLButtonElement}
   */
  function createCat(variant, small, position, main = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = small ? 'cat-widget cat-widget--small' : 'cat-widget';
    button.title = 'Click for hearts · double-click for a friend · drag me!';
    button.setAttribute(
      'aria-label',
      'Pixel cat — click for hearts, double-click to summon a friend, drag to move',
    );
    if (position) {
      button.style.left = `${position.left}px`;
      button.style.top = `${position.top}px`;
      button.style.right = 'auto';
      button.style.bottom = 'auto';
    }

    const img = document.createElement('img');
    img.className = 'cat-widget__img';
    img.src = `${baseUrl}cat_idle_${variant + 1}.png`;
    img.alt = '';
    img.width = 128;
    img.height = 128;
    img.draggable = false;
    img.decoding = 'async';

    const hearts = document.createElement('span');
    hearts.className = 'cat-widget__hearts';
    hearts.setAttribute('aria-hidden', 'true');

    button.append(img, hearts);
    document.body.append(button);

    /** @type {HTMLSpanElement | null} */
    let bubble = null;
    if (main) {
      bubble = document.createElement('span');
      bubble.className = 'cat-say';
      bubble.setAttribute('aria-hidden', 'true');
      button.append(bubble);
    }

    let revertTimer = 0;
    let heartsTimer = 0;

    /** @param {boolean} showHearts */
    function showClicked(showHearts) {
      window.clearTimeout(revertTimer);
      img.src = `${baseUrl}cat_clicked_${variant + 1}.png`;
      if (showHearts) {
        hearts.replaceChildren();
        for (let i = 0; i < 6; i += 1) {
          const heart = document.createElement('span');
          heart.className = 'cat-heart';
          heart.style.setProperty('--dx', `${-34 + i * 14 + Math.round(Math.random() * 8)}px`);
          heart.style.setProperty('--dl', `${i * 90}ms`);
          hearts.append(heart);
        }
        window.clearTimeout(heartsTimer);
        heartsTimer = window.setTimeout(() => hearts.replaceChildren(), HEART_BURST_MS + 300);
      }
      revertTimer = window.setTimeout(() => {
        img.src = `${baseUrl}cat_idle_${variant + 1}.png`;
      }, HEART_BURST_MS);
    }

    // --- Dragging (pointer capture; a real drag suppresses the click) ---
    let down = false;
    let moved = false;
    let suppressClick = false;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;
    let width = 80;
    let height = 80;
    /** @type {(() => void) | null} */
    let snapBackFn = null;

    button.addEventListener('pointerdown', (event) => {
      button.style.transition = '';
      down = true;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      const rect = button.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      width = rect.width;
      height = rect.height;
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        /* capture unavailable — drag still tracks within the element */
      }
    });

    button.addEventListener('pointermove', (event) => {
      if (!down) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 6) {
        moved = true;
        button.classList.add('is-dragging');
        button.style.right = 'auto';
        button.style.bottom = 'auto';
      }
      if (moved) {
        const bounds = wanderBounds(width);
        const maxTop = Math.max(0, window.innerHeight - height);
        const left = Math.min(Math.max(originLeft + dx, bounds.min), bounds.max);
        const top = Math.min(Math.max(originTop + dy, 0), maxTop);
        button.style.left = `${left}px`;
        button.style.top = `${top}px`;
      }
    });

    /** @param {PointerEvent} event */
    function endDrag(event) {
      if (!down) return;
      down = false;
      button.classList.remove('is-dragging');
      if (moved) {
        suppressClick = true;
        try {
          button.releasePointerCapture(event.pointerId);
        } catch {
          /* already released */
        }
        snapBackFn?.();
      }
    }
    button.addEventListener('pointerup', endDrag);
    button.addEventListener('pointercancel', endDrag);

    button.addEventListener('click', () => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      showClicked(true);
    });

    button.addEventListener('dblclick', () => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (document.querySelectorAll('.cat-widget').length >= MAX_CATS) return;
      const rect = button.getBoundingClientRect();
      const buddyVariant = Math.floor(Math.random() * CAT_COUNT);
      const left = Math.min(Math.max(rect.left - 58, 8), Math.max(8, window.innerWidth - 56));
      const top = Math.min(Math.max(rect.bottom - 50, 8), Math.max(8, window.innerHeight - 56));
      const buddy = createCat(buddyVariant, true, { left, top });
      buddy.classList.add('is-summoning');
      window.setTimeout(() => buddy.classList.remove('is-summoning'), 450);
    });

    /**
     * Move the cat to a left/bottom anchor, optionally passing behind
     * the reels frame (z-index -1 while crossing it).
     * @param {number} leftPx
     * @param {number} bottomPx
     * @param {number} durationMs
     * @param {boolean} behind
     */
    function setPos(leftPx, bottomPx, durationMs, behind) {
      const rect = button.getBoundingClientRect();
      if (behind) button.style.zIndex = '-1';
      button.style.transition = 'none';
      button.style.right = 'auto';
      button.style.top = 'auto';
      button.style.left = `${rect.left}px`;
      button.style.bottom = `${window.innerHeight - rect.bottom}px`;
      void button.offsetWidth;
      const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
      button.style.transition = `left ${durationMs}ms ${ease}, bottom ${durationMs}ms ${ease}`;
      window.requestAnimationFrame(() => {
        button.style.left = `${leftPx}px`;
        button.style.bottom = `${bottomPx}px`;
      });
      window.setTimeout(() => {
        button.style.zIndex = '40';
        button.style.transition = '';
      }, durationMs + 90);
    }

    /** @param {number} durationMs */
    function walkBob(durationMs) {
      button.classList.add('is-walking');
      window.setTimeout(() => button.classList.remove('is-walking'), durationMs);
    }

    /** @returns {Array<{ name: string, left: number, bottom: number }>} */
    function reelsPerches() {
      const w = button.offsetWidth || 64;
      const bounds = wanderBounds(w);
      return [
        { name: 'bottomLeft', left: bounds.min, bottom: 0 },
        { name: 'bottomRight', left: bounds.max, bottom: 0 },
      ];
    }

    /** @returns {number} Footer height so the cat sticks to its top border. */
    function footerBottomPx() {
      const footer = document.querySelector('footer');
      return footer ? footer.offsetHeight : 40;
    }

    // Every cat returns to its border when dropped (main cat below has
    // perch-aware routing; buddies snap to the nearest border point).
    snapBackFn = () => {
      if (!document.body.classList.contains('reels-page')) {
        const w = button.offsetWidth || 52;
        const rect = button.getBoundingClientRect();
        const bounds = wanderBounds(w);
        const left = Math.min(Math.max(rect.left, bounds.min), bounds.max);
        setPos(left, footerBottomPx(), 550, false);
        walkBob(550);
        return;
      }
      const rect = button.getBoundingClientRect();
      const size = button.offsetWidth || 52;
      const cx = rect.left + size / 2;
      const cy = rect.top + size / 2;
      const perches = reelsPerches();
      let best = perches[0];
      let bestDist = Number.POSITIVE_INFINITY;
      for (const perch of perches) {
        const px = perch.left + size / 2;
        const py = window.innerHeight - perch.bottom - size / 2;
        const d = Math.hypot(px - cx, py - cy);
        if (d < bestDist) {
          bestDist = d;
          best = perch;
        }
      }
      if (!best) return;
      walkBob(550);
      setPos(best.left, best.bottom, 650, Math.abs(best.left - rect.left) > 300);
    };

    // --- Speech bubble + autonomous wandering (main cat only) ---
    if (main && bubble) {
      const bubbleEl = bubble;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isReelsPage = document.body.classList.contains('reels-page');
      let sayTimer = 0;
      let currentPerch = 'home';

      /**
       * @template T
       * @param {T[]} items
       * @returns {T}
       */
      function pick(items) {
        return items[Math.floor(Math.random() * items.length)] ?? items[0];
      }

      /** @param {string} text @param {number} holdMs */
      function say(text, holdMs) {
        bubbleEl.textContent = text;
        bubbleEl.classList.add('is-visible');
        window.clearTimeout(sayTimer);
        sayTimer = window.setTimeout(() => bubbleEl.classList.remove('is-visible'), holdMs);
      }

      function hop() {
        const widthNow = button.offsetWidth || 96;
        if (!isReelsPage) {
          const bounds = wanderBounds(widthNow);
          const left = bounds.min + Math.random() * Math.max(0, bounds.max - bounds.min);
          const dist = Math.abs(left - button.getBoundingClientRect().left);
          const dur = Math.min(1600, Math.max(650, Math.round(dist * 1.4)));
          setPos(left, footerBottomPx(), dur, false);
          walkBob(dur);
          currentPerch = 'home';
          return;
        }

        const commentsOpen = document.querySelector('.reel-comments:not([hidden])');
        const popup = document.querySelector('#love-popup');
        if (commentsOpen || (popup instanceof HTMLElement && !popup.hidden)) return;

        const perches = reelsPerches();
        let next = pick(perches);
        if (next.name === currentPerch && perches.length > 1) {
          next = perches[(perches.indexOf(next) + 1) % perches.length];
        }
        const crossing = Math.abs(next.left - button.getBoundingClientRect().left) > 300;
        walkBob(700);
        setPos(next.left, next.bottom, crossing ? 900 : 700, crossing);
        currentPerch = next.name;
      }

      snapBackFn = () => {
        if (!isReelsPage) {
          const w = button.offsetWidth || 96;
          const rect = button.getBoundingClientRect();
          const bounds = wanderBounds(w);
          const left = Math.min(Math.max(rect.left, bounds.min), bounds.max);
          setPos(left, footerBottomPx(), 550, false);
          walkBob(550);
          currentPerch = 'home';
          return;
        }
        const rect = button.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const size = button.offsetWidth || 64;
        const perches = reelsPerches();
        let best = perches[0];
        let bestDist = Number.POSITIVE_INFINITY;
        for (const perch of perches) {
          const px = perch.left + size / 2;
          const py = window.innerHeight - perch.bottom - size / 2;
          const d = Math.hypot(px - cx, py - cy);
          if (d < bestDist) {
            bestDist = d;
            best = perch;
          }
        }
        if (!best) return;
        const crossing = Math.abs(best.left - rect.left) > 300;
        walkBob(550);
        setPos(best.left, best.bottom, 650, crossing);
        currentPerch = best.name;
      };

      currentPerch = isReelsPage ? 'bottomLeft' : 'home';

      // Home/about: start on the footer border — under the "Home is you"
      // panel where there is one, otherwise at the zone's left edge.
      if (!isReelsPage) {
        window.requestAnimationFrame(() => {
          const w = button.offsetWidth || 96;
          const bounds = wanderBounds(w);
          const hero = document.querySelector('.hero__copy');
          const wanted = hero ? hero.getBoundingClientRect().left + 8 : bounds.min;
          const left = Math.min(Math.max(wanted, bounds.min), bounds.max);
          button.style.right = 'auto';
          button.style.bottom = `${footerBottomPx()}px`;
          button.style.left = `${left}px`;
        });
      }

      sayTimer = window.setTimeout(() => say(pick(ARRIVAL_LINES), 4500), 600);

      if (!reducedMotion) {
        const scheduleCompliment = () => {
          window.setTimeout(() => {
            if (!document.hidden) say(pick(COMPLIMENT_LINES), 3800);
            scheduleCompliment();
          }, 9000 + Math.random() * 9000);
        };
        const scheduleWander = () => {
          window.setTimeout(() => {
            if (!document.hidden && !down) hop();
            scheduleWander();
          }, 6000 + Math.random() * 6000);
        };
        scheduleCompliment();
        scheduleWander();
      }
    }

    return button;
  }

  createCat(Math.floor(Math.random() * CAT_COUNT), false, null, true);
}
