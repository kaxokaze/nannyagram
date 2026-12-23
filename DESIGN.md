# NANNYAGRAM — Design System & Build Notes

NANNYAGRAM is a small, personal, Minecraft-pixel reels site built for one person.
Three surfaces, nothing else:

- `/` — a single non-scrolling screen: a mature confession headline, one call
  to action, and three **random** reel cards with captions ("Roll again"
  re-rolls). There is deliberately **no collections section**.
- `/reels/` — a full-viewport, one-reel-at-a-time vertical player for all 84
  clips, virtualized so it stays light on RAM. Starts on a random reel.
- `/about/` — "Made with ♥ by Arpit": squared PFP cards for Arpit and Nabiya
  with Minecraft-styled Instagram buttons (real Instagram logos) and the
  copyright line in the footer's left corner.

All content is static and client-rendered from `site/assets/data/reels.js`.
No backend, auth, CMS, analytics, or third-party runtime request.

---

## 1. Direction

**Minecraft blocks, love-letter colours.**

- The palette is fixed and exact: Grapefruit `#DA6C81`, Vanilla `#F5E9D0`
  (default canvas), Raspberry `#BF2B54`, Ink `#2A2022`, Muted ink `#756467`,
  Soft surface `#FFF9EF`. Dark theme is opt-in and derives from Ink with
  Vanilla text and Grapefruit accents (`#1B1315` canvas).
- Semantic text tones (`--text-muted`, `--text-accent`) are deepened mixes of
  the brand hues so body copy clears WCAG 4.5:1 on Vanilla. The six brand
  tokens themselves never change value.
- The Minecraft treatment is structural, not decoration: square corners
  everywhere (`border-radius: 0`), 2–3px block outlines in Ink, hard offset
  shadows with no blur, a faint 24px pixel-grid on the canvas, stepped
  (`steps()`) press motion, and a pixel-heart favicon. Buttons physically
  press *into* their shadow on `:active`.
- Every word on the site is set in Press Start 2P — the Minecraft face is
  the only typeface (Inter was removed entirely). Because pixel glyphs are
  wide, sizes are tuned by role: running copy 13px+, notes 13-14px,
  functional labels >= 11px, captions 13-15px.

## 2. Typography

| Role | Face | Notes |
|---|---|---|
| Everything | Press Start 2P | Wordmark (pixel-heart mark), headline, lede, captions, buttons, labels, comments. Uppercase by design; waived in detect (see §9). |

The pixel font is self-hosted woff2, preloaded, `font-display: swap`, with a
`Courier New`/monospace fallback stack. `detect.json` allowlists it.

## 3. Homepage — one fixed screen

`body.home-page` is `height: 100dvh; overflow: hidden` inside a
`auto / 1fr / auto` shell grid (header, main, footer), so the page **cannot
scroll** at any size — verified at 1440x900 and 360x640, footer and cards
included.

- Header: NANNYAGRAM wordmark (pixel-block **heart** mark built from
  box-shadows), compact Home/Reels nav (active page is a filled block),
  theme toggle.
- Hero copy sits in a boxed panel (3px block border, hard offset shadow,
  translucent canvas fill so the pixel grid shows through — no solid white
  cover): eyebrow "reels bekr hai instagram pr, hainaw?", headline "Home is you," with
  the pixel line "my favourite person, always", a short lede about feeling
  deeply loved, and a single primary CTA ("Open reels"). Deliberately
  mature copy with no reel counts. No secondary links compete with it.
- Random moments sit in a matching boxed panel: three 9:16 poster cards with
  captions, picked by `pickRandomReels` (poster-bearing reels only,
  de-duplicated, avoiding the previous round when the library allows).
  "Roll again" re-rolls with a staggered card-pop. Cards deep-link to
  `./reels/?reel=<id>`. A polite status region announces the picks; an empty
  state replaces the grid when the library is empty.
- Card layout adapts so captions are never clipped: poster-left /
  caption-right rows by default (phones, tablets, short laptop windows —
  frames cap at 84px on short screens, lede/note/eyebrow give way), and
  three poster columns with the caption as a boxed ticket under each frame
  only on tall desktop (>= 960px wide and >= 821px tall). At >= 960px the
  hero splits copy-left / cards-right and panels hug their content.
- Footer is **only** the moving train: the word NANNYAGRAM followed by squared
  pixel hearts, travelling left to right in a seamless two-half loop
  (`footer-train` keyframes; static under reduced-motion). No links, no
  extra text — an sr-only label keeps it accessible.

## 4. Reels player

### Stage

- `.reel-slide` fills the viewport (`height: 100%`, scroll-snap) and centres
  a frame sized by container queries to the largest 9:16 box that fits
  (`min(100cqw, 100cqh * 9/16)`). Poster and video use `object-fit: contain`
  — never stretched, never cropped. The frame carries a 3–4px Ink block
  outline and a hard offset shadow; corners are square.
- Top overlay (safe-area aware): wordmark, Favourites filter button with
  count badge (label collapses to icon + badge under 620px), theme toggle,
  and a Fullscreen API toggle that swaps expand/shrink icons. Fullscreen is
  **never auto-requested**; the button hides where
  `document.fullscreenEnabled` is false. There is **no numeric counter**
  anywhere in the player.
- Bottom overlay: the caption on a **solid ink block panel** (grapefruit
  left edge, 4-line clamp) — it stays readable over any footage and stops
  short of the right rail — then a seek bar with pixel thumb and time
  readout (on its own ink chip), and controls: prev, play/pause (primary,
  Raspberry), mute, next, all >= 44px with visible focus rings.
- **Repost overlay (always on):** every reel is seen as reposted by Arpit.
  His circular PFP (clean Vanilla border, Raspberry block shadow) straddles
  the caption panel's top edge with a small repost-icon badge beside it and
  an "Arpit / Reposted" label; a gentle upward bounce (transform-only,
  0.6s) plays when a reel becomes active. There is no repost button.
- **Centre-right rail:** like and comment buttons in 52px boxed squares,
  vertically centred, each with a tiny infinity mark (infinite likes,
  infinite comments). Double-tap/double-click likes with a heart burst.
- **Comments pop in the centre** of the frame (dim backdrop, click-outside
  or Escape closes). Arpit's own unique comment with his PFP leads every
  reel's list; visitor replies persist locally per reel.
- **Random love popup:** after a random number of viewed reels (first at
  3–7, then every 5–10), a centred dialog with fluttering pixel butterflies
  asks "Do you like Arpit?" / "Why are you blushing?" with two Yes buttons
  (both answer Yes and burst a heart). Keyboard navigation pauses while it
  is open; it never interrupts the comments sheet.
- **Centre-right rail:** like (heart) and comment buttons in 52px boxed
  squares, vertically centred on the frame's right edge. **Double-tap or
  double-click anywhere on the video likes it** with a pixel-heart burst;
  a single tap still plays/pauses (280ms disambiguation). The comment
  button opens a boxed comments sheet (localStorage per reel,
  `nannya:comments:v1`, Escape/close button dismisses).

### Virtualization (the low-RAM core)

84 slides in the DOM would decode-buffer 84 videos. Instead:

- Only a **5-slide window** (active +/- 2) exists in the DOM, positioned by
  percentage spacers (`#reel-spacer-top/bottom`) so scroll height stays exact.
  Slides are recycled through a pool as the window moves; distant slides are
  removed from the DOM entirely.
- **Media policy (one source at a time):** only the active slide carries a
  `src` (`preload="auto"` + play). Every other slide — neighbours included —
  renders from its poster with the source released (`src` removed,
  `preload="none"`, `load()` called). Boot therefore fetches exactly 1 clip
  (asserted in E2E), and rapid paging never queues a pile of range requests
  against the server. The preview server also sends day-long cache headers
  for media/posters/fonts so revisits skip the disk entirely.
- Posters are lazy-loaded `<img>`s; the video fades in via `.is-ready` once
  `readyState >= 2` and actually playing. Loading/buffering spinners are
  pixel-stepped squares.
- Rapid navigation is safe: `pendingIndex` tracks the target through smooth
  scrolls, and a short "programmatic window" makes the settle handler snap
  back if a browser's native keyboard-scroll animation overshoots the target
  slide (a real Chrome behaviour caught by the reduced-motion E2E check).

### Navigation & controls

- Buttons, keyboard (`↑↓←→`, `j/k`, `Home`, `End`, `Space`, `m` mute, `l`
  like, `f` full screen), native touch/wheel scroll with snap, and deep links
  all funnel through one `goTo()`/`activate()` path. Editable targets and
  modifier keys are ignored; `Space` defers to focused buttons/links.
- Navigation resets to **playing + sound-on intent** on every reel change.
  Browsers block unmuted autoplay with no prior interaction, so a blocked
  cold-start play falls back to muted playback and unmutes on the first
  tap/key (`unlockSound`); the mute button always shows the intent state.
  Only the active video ever plays; `visibilitychange` pauses off-screen.
- Seek: range input (0–100, 0.1 step) with `--seek-progress` fill, time
  readout, and `aria-valuetext` ("0:05 of 0:20"). Disabled until metadata.
- Favourites: heart toggles `nannya:favourites:v1`; the filter button (or
  `?collection=Favourites`) shows only saved reels. Un-saving the last
  favourite while filtered advances to the next saved reel or the empty
  state. Cross-tab `storage` events re-sync. URL stays shareable via
  `history.replaceState` (`?reel=`, `?collection=` only when filtered).

### States

- **Loading:** poster + pixel spinner; glyph hidden while playing/loading.
- **Paused:** centre pixel play glyph on the tap surface.
- **Error:** failed reel ids are remembered for the session; the frame shows
  an error panel (Try again — cache-busted retry — or Next reel) and releases
  the video source.
- **Empty:** library-empty and no-favourites variants with a "Show all reels"
  action where relevant.
- **Reduced motion** (`prefers-reduced-motion` in CSS *and* JS): transitions
  collapse, navigation jumps instantly, spinner animation stops.

### Accessibility

Semantic landmarks with an sr-only `<h1>`, labelled controls whose names track
state ("Pause reel"/"Play reel", "Save to favourites"/"Remove from
favourites"), `aria-pressed` on toggles, a polite live status region
announcing reel changes, viewport `role="region"` with keyboard help, focus
rings on every control, non-active slides removed from the tab order, and
44px targets. The desktop key-hints card mirrors the keyboard map.

## 5. Motion

Purposeful only: button press travel into the block shadow, card hover lift
(-2px) and pop-in on roll, glyph/spinner state fades, stepped `steps(4)`
easing on icon transforms. Richness comes from transform/opacity-only
layering: staggered rise-in entrances for the home panels, ambient pixel
particles drifting up the home canvas (16 two-tone squares, CSS-only), and
reel activation polish (frame/caption/rail settle in with 200–340ms eases)
plus the footer heart train, fluttering popup butterflies, a Minecraft
loading veil (pixel progress bar) on every page load, smooth fade/slide
page transitions, and the pixel cat — which walks the footer border,
perches on the reels Keys box, hops behind the frame when crossing it,
snaps back to the nearest border when dropped, and shows speech bubbles
(arrival greeting, then a random compliment from a pack of 99). The single
easing token is `cubic-bezier(0.22, 1, 0.36, 1)` (allowlisted in
`detect.json`); durations are 120/200/340ms. Everything is disabled under
reduced-motion (particles end invisible).

## 6. Data model

`site/assets/data/reels.js` exports `REELS` (84 records):
`{ id, videoUrl, posterUrl, duration, caption }` — numbered `nabiya-01` …
`nabiya-84`, WebM clips with 540x960 posters. Captions were written per clip
from contact-sheet analysis of each poster frame (outfit, pose, filter,
on-screen text), so all 84 are unique and specific — and all 84 still say
she's your girl. `normalizeReels` resolves URLs against the assets base and
guarantees unique ids; raw `duration` is used only as a fallback until real
metadata loads (the player reads the video's own duration). Regeneration:
`node scripts/import-media.mjs [--source <dir>] [--recaption]`
(needs ffmpeg/ffprobe). Pure logic lives in `reel-model.js` (filtering,
`pickRandomReels`, time formatting) and is unit-tested under Node.

## 7. Performance notes

- JS: 62.0 kB minified total (21.8 kB gzip) across 11 files; CSS 44.2 kB
  (10.8 kB gzip). Media (98.2 MB of WebM) is never bundled into JS/CSS sizes —
  and, thanks to virtualization, almost never resident in the player either.
- One video decodes at a time; exactly one source is attached at any moment.
- Posters are 540x960 JPEGs (~32 kB each); cards and neighbours lazy-load.
- Build (`scripts/build.mjs`) minifies CSS/JS with esbuild and fails on any
  missing HTML/CSS/data reference or undefined icon symbol.

## 8. Browser support & limitations

- Verified in **system Chrome (headless, Windows)** only. Firefox/Safari have
  not been run; note the clips are AV1 — older Safari may refuse them, which
  the error state handles gracefully.
- The Fullscreen API toggle is present and state-synced, but a true
  full-screen visual check is not possible in headless Chrome; where the API
  is unavailable the button hides instead of dead-ending.
- Safe-area `env()` insets and coarse-pointer sizing are implemented and
  exercised via mobile emulation (390x844), not on physical hardware.
- Touch navigation uses native scroll-snap; E2E drives programmatic scroll
  and CDP double-clicks, not physical swipes. A subagent live-browser pass
  (scripted real-UI interaction + screenshot review) complements the suite;
  no screen-reader session was performed.
- Lighthouse was not run; evidence is the detect lint + Playwright suite +
  screenshots.

---

## 9. Quality gates & deliberate decisions

### Commands and current results

| Gate | Command | Result |
|---|---|---|
| Lint | `npm run lint` | Clean (ESLint 10 flat config) |
| Type check | `npm run typecheck` | Clean (`tsc` strict `checkJs`) |
| Unit tests | `npm run test` | 34 passed, 0 failed (`reel-model`, `favourites`, `theme`) |
| Build | `npm run build` | 200 files, 103414.6 kB total; CSS 44.2 kB (10.8 kB gzip), JS 62.0 kB (21.8 kB gzip), HTML 26.6 kB (7.4 kB gzip), media 100555.0 kB (84 WebM), images 2666.7 kB; 66 HTML/CSS refs, 168 data refs, 17 icon symbols validated |
| E2E verification | `npm run verify` | 54 passed, 0 failed across 9 scenarios; screenshots in `artifacts/screenshots/`, JSON in `artifacts/verify-report.json` |
| Detect (rendered lint) | `bun scripts/detect-run.mjs --reflow --config detect.json <urls>` | **0 errors, 0 warnings**, 41 advisories |

E2E scenarios: homepage desktop + 360x640 / 360x560 / 768x1024 / 1280x720
no-scroll fits (cards *and* captions on-screen at every shape), pixel-type
+ footer-train checks, reels desktop (window size, 1 boot fetch, 9:16 fit,
solid caption panel, always-on Arpit repost overlay with activation bounce,
tap/Space, seek, sound-on default + mute keys, favourites persistence,
double-tap like with burst, infinity rail marks, centred comments with
Arpit's seeded PFP comment + post/persistence, buttons + arrows + Home/End,
single-player invariant, random love popup with Yes/Yes buttons), deep
links + favourites filter incl. empty state, mobile 390x844 + native-scroll
advance, blocked-media error + retry, reduced-motion instant landing, empty
library (data stubbed), theme persistence across pages. Every scenario
asserts zero console/page errors (failure scenario allows only its expected
network aborts). Separate subagent live-test passes (real UI interaction +
screenshot review, including zoom crops of the pixel hearts and headers)
are run for each major change round.

### Detect notes

The bundled detect CLI needs `Bun.WebView` (unavailable here), so
`scripts/detect-run.mjs` drives the same SDK with system Chrome via
playwright-core at 1440x900, 390x844, and the reflow matrix (320–1440) with
the 320px unbroken-token stress pass.

- **Advisories (41, deliberate):** 35 x `hard-offset-shadow`, 4 x
  `repeating-stripes-gradient`, 1 x `em-dash-overuse` (the hero lede's single
  em-dash), 1 x `bounce-easing` (butterfly float). Hard offset block shadows
  and the pixel-grid canvas *are* the Minecraft brief; waiving them wholesale
  would hide real findings elsewhere, so they stand as documented advisories.
- **Waivers:** `all-caps-body` only on short uppercase pixel labels/buttons
  (hero eyebrow, title pixel line, moments heading, CTA/roll and empty-state
  buttons, comments title/post) — 2–12 characters of display type that cross
  the 80-character threshold only when the stress pass appends its
  300-character token. Plus four brief-mandated waivers:
  `marquee` + `body-text-viewport-edge` on the footer heart train (the user
  asked for a continuously moving footer; the track is clipped by
  `overflow: hidden`), `nested-cards` on the solid caption panel (framed
  panel inside the framed stage is the legibility fix), and
  `text-occlusion` on the caption (stress-token growth only).
- **Real findings fixed during the pass:** low-contrast muted/accent text
  (deepened semantic mixes, §1 — the 3 errors), pixel labels and the moments
  note raised to the 11px/14px floors, reel time readout to 14px, caption
  `text-wrap: pretty` for the straggler advisory, flat type hierarchy at
  phone widths (headline step restored), and a home-shell grid column that
  could balloon to content-max width on phones (explicit `minmax(0, 1fr)`
  column — caught by measuring real rects at 390px).

### Deliberate decisions

- **84, not 85:** the source folder (`Desktop/videos`) contained 84 clips;
  all 84 were imported. Nothing was invented to reach a round number.
- **Sound-on intent, browser-policy fallback.** Every reel aims to play
  with sound; where the browser blocks unmuted autoplay (cold visits), it
  plays muted instead and unmutes at the first interaction rather than
  showing a frozen poster. Full-screen is never auto-requested.
- **Every reel is seen as reposted by Arpit** (always-on overlay, no
  repost button or per-reel state to manage), and every comment list leads
  with Arpit's own seeded comment + PFP (unique per reel), with visitor
  replies stored locally underneath.
- **Fullscreen is a toggle, not a redirect:** the reels page already fills
  its viewport; the button enters true OS full screen for immersion, and
  gracefully disappears where unsupported.
- Favourites/theme are per-browser `localStorage` only (`nannya:*` keys); no
  sync, account, or server state.
