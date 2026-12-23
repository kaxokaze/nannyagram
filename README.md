# NANNYAGRAM - A website for Nabiya

A Minecraft-pixel romantic reels site for one girl: a non-scrolling homepage that
rolls three random reels with their captions, and a full-viewport, professional
Reels player for 84 vertical clips that stays light on RAM. Vanilla `#F5E9D0`
canvas, Raspberry `#BF2B54` actions, Grapefruit `#DA6C81` accents, Ink `#2A2022`
text, Press Start 2P + Inter self-hosted. Dark theme is opt-in. See
[DESIGN.md](DESIGN.md) for the full design system, player behaviour, and
quality-gate evidence.

## Quick start

```bash
npm install        # dev tooling only (eslint, typescript, esbuild, playwright-core)
npm run dev        # serves ./site at http://localhost:5173
npm run build      # minifies and validates into ./dist
npm run preview    # serves ./dist at http://localhost:4173
```

Requirements: Node 24+ (`node --test`, ES modules). Re-importing media also
needs `ffmpeg`/`ffprobe` on PATH. Media ships as WebM (AV1 + Opus) with JPG
posters; any `<video>`-playable file works.

## What ships

| Route | Source | Purpose |
|---|---|---|
| `/` | `site/index.html` | One fixed screen (no scrolling, fits 360x640 and short laptop windows): mature hero copy ("Home is you — my favourite person, always"), one CTA to Reels, and three random reel cards whose full captions always fit on screen. "Roll again" swaps in fresh picks. Footer is just the word NANNYAGRAM travelling left-to-right in a train of squared pixel hearts. |
| `/reels/` | `site/reels/index.html` | Full-screen-style vertical player: 9:16 stage centred in the viewport, floating top bar (wordmark, Favourites filter, theme, full-screen button), Arpit repost overlay (PFP + "Reposted") on every reel, boxed caption panel, tap-to-play, seek, mute, prev/next, a centre-right like/comment rail with infinity marks, centred comments, a random butterfly love popup, keyboard + touch navigation, deep links (`?reel=<id>`, `?collection=Favourites`). Starts on a random reel. |
| `/about/` | `site/about/index.html` | "Made with ♥ by Arpit" — squared PFP cards for Arpit and Nabiya with Minecraft-styled Instagram buttons (real Instagram logos), a pixel cat, and the copyright line in the footer's left corner. |

Design details:

- **No collections, no numbering.** The homepage never shows collection tiles
  (it features random reels instead), and the player shows no "01 / 84"
  counters anywhere — just the reel and its caption.
- **Low RAM by construction, no server hammering.** The 84-reel feed is
  virtualized to a 5-slide window (active +/- 2), but **only the active clip
  carries a `src`** — neighbours render from posters with sources released,
  so paging never buffers a pile of videos. The preview server also sends
  day-long cache headers for media/posters/fonts.
- **Sound on by default.** The player intends sound-on for every reel.
  Browsers still block unmuted autoplay before any interaction, so on a
  cold visit it falls back to muted playback and unmutes at the first
  tap/key; where the browser allows it (returning visitors, gestures) it
  plays with sound immediately. The mute button always reflects this.
- **Reposted by Arpit, on every reel.** There is no repost button: each
  reel is seen as reposted by Arpit, with his circular PFP overlapping the
  caption panel, a small repost icon beside it, and a "Reposted" label. A
  gentle bounce plays when a reel arrives (transform-only; playback and
  layout are untouched).
- **Like + comment rail.** Centred on the right edge of the frame: heart
  and comment buttons, each with a tiny infinity mark (infinite likes,
  infinite comments). **Double-tap/double-click the video to like** with a
  pixel-heart burst; single tap still plays/pauses. Comments pop in at the
  centre of the frame; Arpit's own unique comment (with his PFP) leads
  every reel's list, and replies you post persist locally per reel
  (`nannya:comments:v1`) — there is no backend.
- **Captions you can always read.** In the player each caption sits on a
  solid ink panel with a grapefruit edge inside the frame. On the homepage
  cards the full caption fits beside the poster (phones/tablets/short
  windows) or as a boxed ticket under it (tall desktop).
- **Random love popup.** After a random number of reels, a butterfly popup
  asks "Do you like Arpit?" / "Why are you blushing?" with two Yes buttons
  (both are Yes).
- **Pixel cat companion.** Your cat lives on the footer border of every
  page (perched on the Keys box in reels on desktop): random idle sprite
  on load, click for clicked-frame + hearts, double-click summons a
  smaller buddy, drag it anywhere and it walks back to the nearest
  border, and it randomly strolls along the border saying arrival greetings
  and cheesy compliments for Nabiya in a Minecraft speech box.
- **Loading veil + smooth pages.** Every page opens with a Minecraft
  loading screen (cat + pixel progress bar) and page switches fade/slide
  smoothly between screens.
- **Full screen on demand.** The expand button toggles the Fullscreen API
  (hidden automatically where the API is unavailable). The stage always fits
  the screen without stretching or cropping the 9:16 frame.
- **Minecraft-pixel, every word.** All text is set in Press Start 2P
  (Inter was removed). Hard block outlines, offset shadows, boxed panels
  (translucent over the pixel grid — no big white covers), stepped motion,
  and a pixel-heart logo/favicon — all in Grapefruit/Vanilla/Raspberry/Ink,
  with `prefers-reduced-motion` respected.
- **Cheesy, specifically.** Every one of the 84 captions was written from
  analysing its actual clip (outfit, pose, filter, on-screen text) — and
  every one still says she's your girl. The hero copy is deliberately more
  grown-up: "Home is you — my favourite person, always."

## Content

Everything personal lives in `site/assets/data/reels.js` (84 records:
`{ id, videoUrl, posterUrl, duration, caption }`). To import a folder of
videos (posters and durations are extracted automatically):

```bash
node scripts/import-media.mjs --source "<folder-with-videos>"   # moves + regenerates data
node scripts/import-media.mjs                                   # re-scan site/assets/media/
node scripts/import-media.mjs --recaption                       # replace captions too
```

Favourites (`nannya:favourites:v1`), comments (`nannya:comments:v1`), and
theme (`nannya:theme`) persist in `localStorage` only — no backend, auth,
CMS, or analytics.

## Quality gates

```bash
npm run check      # lint + typecheck (strict checkJs) + unit tests (34) + build
npm run verify     # production build + Playwright E2E (42 checks, 9 scenarios) in system Chrome
```

Latest results: lint/typecheck clean, 34 unit tests pass, build validates all
66 HTML/CSS refs, 168 data refs and 17 icon symbols, E2E 54/54, detect lint
0 errors / 0 warnings. Details,
screenshots (`artifacts/screenshots/`), and honest limits (Chrome-only,
headless Fullscreen API, no screen-reader session, no Lighthouse) are in
[DESIGN.md](DESIGN.md#9-quality-gates--deliberate-decisions).
