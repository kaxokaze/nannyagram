#!/usr/bin/env node
// End-to-end verification suite for NANNYGRAM. Serves the production build in
// dist/ and drives it with the locally installed Chrome through playwright-core.
//
// Usage: npm run verify   (builds first, then runs this file)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'artifacts', 'screenshots');
const REPORT = path.join(ROOT, 'artifacts', 'verify-report.json');

const VANILLA = 'rgb(245, 233, 208)';
const DARK_CANVAS = 'rgb(27, 19, 21)';
const FAV_KEY = 'nannya:favourites:v1';
const THEME_KEY = 'nannya:theme';

/** @typedef {import('playwright-core').Page} Page */
/** @typedef {import('playwright-core').Browser} Browser */

/**
 * @typedef {Object} Diagnostics
 * @property {string[]} consoleErrors
 * @property {string[]} pageErrors
 * @property {string[]} requests
 * @property {string[]} failed
 */

/** @type {{ name: string, ok: boolean, error?: string }[]} */
const results = [];
let passCount = 0;
let failCount = 0;

/**
 * @param {string} name
 * @param {() => Promise<void> | void} fn
 */
async function check(name, fn) {
  try {
    await fn();
    passCount += 1;
    results.push({ name, ok: true });
    console.log(`  ok    ${name}`);
  } catch (error) {
    failCount += 1;
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, error: message });
    console.log(`  FAIL  ${name}`);
    console.log(message.split('\n').slice(0, 10).map((line) => `        ${line}`).join('\n'));
  }
}

/** @param {string} title */
function section(title) {
  console.log(`\n# ${title}`);
}

// ---------- Generic helpers ----------

/** @param {number} ms */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Poll a predicate until truthy.
 * @template T
 * @param {() => Promise<T> | T} fn
 * @param {string} label
 * @param {number} [timeout]
 * @returns {Promise<T>}
 */
async function until(fn, label, timeout = 9000) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${label}`);
    await sleep(50);
  }
}

/**
 * @param {Page} page
 * @returns {Diagnostics}
 */
function watch(page) {
  /** @type {Diagnostics} */
  const diag = { consoleErrors: [], pageErrors: [], requests: [], failed: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') diag.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    diag.pageErrors.push(error instanceof Error ? error.message : String(error));
  });
  page.on('request', (request) => {
    diag.requests.push(request.url());
  });
  page.on('requestfailed', (request) => {
    diag.failed.push(`${request.url()} (${request.failure()?.errorText ?? 'failed'})`);
  });
  return diag;
}

/**
 * @param {Diagnostics} diag
 * @param {{ allowNetwork?: boolean }} [options]
 */
function expectClean(diag, options = {}) {
  assert.deepEqual(diag.pageErrors, [], 'uncaught page errors');
  const allowed = [/Failed to load resource/, /net::ERR_/, /ERR_FAILED/];
  const unexpected = diag.consoleErrors.filter(
    (text) => !(options.allowNetwork && allowed.some((pattern) => pattern.test(text))),
  );
  assert.deepEqual(unexpected, [], 'unexpected console errors');
}

/**
 * @param {Page} page
 * @param {string} name
 */
async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
  console.log(`  shot  ${name}`);
}

/**
 * @param {Page} page
 * @param {string} selector
 * @returns {Promise<string>}
 */
function textOf(page, selector) {
  return page.evaluate(
    (sel) => (document.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    selector,
  );
}

// ---------- Reels readers ----------

/**
 * @param {Page} page
 */
function readReels(page) {
  return page.evaluate(() => {
    const slides = Array.from(document.querySelectorAll('#reels-viewport .reel-slide'));
    return slides.map((slide) => {
      const video = slide.querySelector('video');
      const poster = slide.querySelector('img.reel-poster');
      const frame = slide.querySelector('.reel-frame');
      const seek = slide.querySelector('input.reel-seek');
      const time = slide.querySelector('.reel-time');
      const caption = slide.querySelector('.reel-caption');
      const indexEl = slide.querySelector('.reel-index');
      const errorBox = slide.querySelector('.reel-error');
      /** @param {string} name */
      const control = (name) => slide.querySelector(`[data-control="${name}"]`);
      /** @param {string} name */
      const disabled = (name) => {
        const el = control(name);
        return !el || el instanceof HTMLButtonElement ? (el?.hasAttribute('disabled') ?? true) : true;
      };
      return {
        index: Number(slide.getAttribute('data-index') ?? -1),
        reelId: slide.getAttribute('data-reel-id') ?? '',
        active: slide.getAttribute('data-active') === 'true',
        caption: caption?.textContent?.trim() ?? '',
        indexText: indexEl?.textContent?.trim() ?? '',
        src: video instanceof HTMLVideoElement ? video.getAttribute('src') : null,
        preload: video instanceof HTMLVideoElement ? video.preload : null,
        paused: video instanceof HTMLVideoElement ? video.paused : true,
        muted: video instanceof HTMLVideoElement ? video.muted : null,
        readyState: video instanceof HTMLVideoElement ? video.readyState : 0,
        currentTime: video instanceof HTMLVideoElement ? video.currentTime : 0,
        duration:
          video instanceof HTMLVideoElement && Number.isFinite(video.duration) ? video.duration : null,
        frameClass: frame?.getAttribute('class') ?? '',
        posterSrc: poster instanceof HTMLImageElement ? poster.getAttribute('src') : null,
        posterNaturalWidth: poster instanceof HTMLImageElement ? poster.naturalWidth : 0,
        seekValue: seek instanceof HTMLInputElement ? Number(seek.value) : -1,
        seekDisabled: seek instanceof HTMLInputElement ? seek.disabled : true,
        seekText: seek instanceof HTMLInputElement ? seek.getAttribute('aria-valuetext') : null,
        timeText: time?.textContent?.trim() ?? '',
        playLabel: control('play')?.getAttribute('aria-label') ?? '',
        muteLabel: control('mute')?.getAttribute('aria-label') ?? '',
        mutePressed: control('mute')?.getAttribute('aria-pressed') ?? '',
        favLabel: control('fav')?.getAttribute('aria-label') ?? '',
        favPressed: control('fav')?.getAttribute('aria-pressed') ?? '',
        prevDisabled: disabled('prev'),
        nextDisabled: disabled('next'),
        errorHidden: errorBox instanceof HTMLElement ? errorBox.hidden : true,
      };
    });
  });
}

/** @typedef {Awaited<ReturnType<typeof readReels>>[number]} SlideInfo */

/**
 * @param {SlideInfo[]} infos
 * @returns {SlideInfo}
 */
function activeOf(infos) {
  const found = infos.find((slide) => slide.active);
  assert.ok(found, 'no active slide');
  return found;
}

/**
 * @param {Page} page
 * @param {string} expected
 * @param {number} [timeout]
 */
function waitCounter(page, expected, timeout = 15000) {
  // No visible numbering anymore: "NN / TT" expectations map to the
  // zero-based index of the slide that must be active.
  const index = Math.max(0, Number.parseInt(expected, 10) - 1);
  return page.waitForFunction(
    (/** @type {string} */ want) => {
      const slide = document.querySelector(`.reel-slide[data-index="${want}"]`);
      return slide?.getAttribute('data-active') === 'true';
    },
    String(index),
    { timeout },
  );
}

/** @param {Page} page */
async function dismissLovePopup(page) {
  await page.evaluate(() => {
    const popup = document.querySelector('#love-popup');
    const close = document.querySelector('#love-popup-close');
    if (popup instanceof HTMLElement && !popup.hidden && close instanceof HTMLElement) {
      close.click();
    }
  });
}

/**
 * Reels now start on a random reel; pin Math.random to 0 in suites that
 * assert deterministic starting positions (index 0, popup threshold 6).
 * @param {import('playwright-core').BrowserContext} context
 */
async function stubRandomStart(context) {
  await context.addInitScript(() => {
    Math.random = () => 0;
  });
}

/**
 * @param {Page} page
 * @param {number} [timeout]
 */
function waitActiveReady(page, timeout = 12000) {
  return page.waitForFunction(
    () => {
      const slide = document.querySelector('.reel-slide[data-active="true"]');
      if (!slide) return false;
      const frame = slide.querySelector('.reel-frame');
      const video = slide.querySelector('video');
      return Boolean(
        frame &&
          frame.classList.contains('is-ready') &&
          video instanceof HTMLVideoElement &&
          !video.paused &&
          video.readyState >= 2,
      );
    },
    undefined,
    { timeout },
  );
}

/**
 * @param {Page} page
 * @param {number} [timeout]
 */
function waitActiveError(page, timeout = 12000) {
  return page.waitForFunction(
    () => {
      const slide = document.querySelector('.reel-slide[data-active="true"]');
      const frame = slide?.querySelector('.reel-frame');
      return Boolean(frame && frame.classList.contains('has-error'));
    },
    undefined,
    { timeout },
  );
}

/**
 * @param {Page} page
 */
function readReelLayout(page) {
  return page.evaluate(() => {
    /** @param {Element | null} el */
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const slide = document.querySelector('.reel-slide[data-active="true"]');
    const frame = slide?.querySelector('.reel-frame') ?? null;
    const poster = slide?.querySelector('.reel-poster') ?? null;
    const video = slide?.querySelector('.reel-video') ?? null;
    const seek = slide?.querySelector('.reel-seek') ?? null;
    const controls = slide ? Array.from(slide.querySelectorAll('.reel-ctrl')) : [];
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      frame: rectOf(frame),
      seek: rectOf(seek),
      controls: controls.map((el) => rectOf(el)),
      posterFit: poster ? getComputedStyle(poster).objectFit : '',
      videoFit: video ? getComputedStyle(video).objectFit : '',
      frameRadius: frame ? getComputedStyle(frame).borderTopLeftRadius : '',
    };
  });
}

/**
 * @param {Page} page
 */
function readHomeCards(page) {
  return page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('#reel-cards .reel-card'));
    return links.map((link) => {
      const img = link.querySelector('img.reel-card__poster');
      const caption = link.querySelector('.reel-card__caption');
      const frame = link.querySelector('.reel-card__frame');
      const rect = frame ? frame.getBoundingClientRect() : null;
      const captionRect = caption ? caption.getBoundingClientRect() : null;
      return {
        href: link.getAttribute('href') ?? '',
        label: link.getAttribute('aria-label') ?? '',
        caption: caption?.textContent?.trim() ?? '',
        imgComplete: img instanceof HTMLImageElement ? img.complete : false,
        imgWidth: img instanceof HTMLImageElement ? img.naturalWidth : 0,
        frameBottom: rect ? rect.bottom : -1,
        captionBottom: captionRect ? captionRect.bottom : -1,
        frameWidth: rect ? rect.width : 0,
        frameHeight: rect ? rect.height : 0,
      };
    });
  });
}

// ---------- Server ----------

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await getFreePort();
  const proc = spawn(process.execPath, ['scripts/serve.mjs', 'dist', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  /** @type {string} */
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start in time:\n${output}`)), 10000);
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (/** @type {string} */ chunk) => {
      output += chunk;
      if (output.includes(`http://localhost:${port}/`)) {
        clearTimeout(timer);
        resolve(undefined);
      }
    });
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (/** @type {string} */ chunk) => {
      output += chunk;
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}):\n${output}`));
    });
  });
  return { port, base: `http://localhost:${port}`, stop: () => proc.kill() };
}

// ---------- Scenario 1: Homepage desktop ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioHomeDesktop(browser, base) {
  section('Homepage — desktop 1440x900');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diag = watch(page);

  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => {
    const img = document.querySelector('#reel-cards img.reel-card__poster');
    return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
  });

  await check('home: NANNYGRAM title, Vanilla canvas, self-hosted fonts, light default', async () => {
    const info = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? null,
      bg: getComputedStyle(document.body).backgroundColor,
      pixel: document.fonts.check('12px "Press Start 2P"'),
      ui: document.fonts.check('16px Inter'),
      title: document.title,
      bodyClass: document.body.className,
    }));
    assert.equal(info.theme, null);
    assert.equal(info.bg, VANILLA);
    assert.equal(info.pixel, true, 'Press Start 2P not loaded');
    assert.match(info.title, /NANNYAGRAM/);
    assert.equal(info.bodyClass, 'home-page');
  });

  await check('home: compact nav, wordmark and theme toggle', async () => {
    const nav = await page.evaluate(() => ({
      links: Array.from(document.querySelectorAll('.site-nav .nav-link')).map((a) => ({
        text: (a.textContent ?? '').trim(),
        current: a.getAttribute('aria-current'),
      })),
      wordmark: document.querySelector('.wordmark')?.textContent?.trim() ?? '',
      toggleLabel: document.querySelector('#theme-toggle')?.getAttribute('aria-label') ?? '',
    }));
    assert.deepEqual(nav.links.map((l) => l.text), ['Home', 'Reels', 'About']);
    assert.equal(nav.links[0].current, 'page');
    assert.equal(nav.wordmark, 'NANNYAGRAM');
    assert.equal(nav.toggleLabel, 'Switch theme');
    assert.equal(await page.locator('#theme-toggle').isVisible(), true);
  });

  await check('home: mature hero copy, one CTA, no collections, no reel counts', async () => {
    const eyebrow = await textOf(page, '.hero__eyebrow');
    const title = await textOf(page, '#hero-title');
    const lede = await textOf(page, '.hero__lede');
    assert.equal(eyebrow, '"reels bekr hai instagram pr, hainaw?"');
    assert.match(title, /home is you/i);
    assert.match(title, /favourite person, always/i);
    assert.match(lede, /deeply loved/i);
    assert.doesNotMatch(lede, /\b84\b/, 'hero must not talk about reel counts');
    const cta = page.locator('.hero__actions .btn--primary').first();
    assert.equal(await cta.getAttribute('href'), './reels/');
    assert.match((await cta.textContent()) ?? '', /reels/i);
    assert.equal(await page.locator('#collections').count(), 0);
    assert.equal(await page.locator('.collections').count(), 0);
    assert.equal(await page.locator('.hero__actions a').count(), 1);
  });

  await check('home: three random reel cards with captions and deep links', async () => {
    const cards = await readHomeCards(page);
    assert.equal(cards.length, 3);
    for (const card of cards) {
      assert.match(card.href, /^\.\/reels\/\?reel=nabiya-\d{2}$/);
      assert.ok(card.caption.length > 0, 'card caption missing');
      assert.equal(card.imgComplete, true);
      assert.ok(card.imgWidth > 0, 'poster did not load');
      assert.ok(card.frameWidth > 0 && card.frameHeight > 0);
      const ratio = card.frameWidth / card.frameHeight;
      assert.ok(Math.abs(ratio - 9 / 16) < 0.03, `card frame ratio ${ratio}`);
    }
    assert.equal(new Set(cards.map((c) => c.href)).size, 3, 'cards must be unique');
  });

  await check('home: Roll again swaps in fresh random cards', async () => {
    const before = (await readHomeCards(page)).map((c) => c.href);
    await page.locator('#roll-again').click();
    await until(async () => {
      const after = (await readHomeCards(page)).map((c) => c.href);
      return after.length === 3 && after.some((href) => !before.includes(href));
    }, 'rolled cards to change');
    const after = await readHomeCards(page);
    assert.equal(after.length, 3);
    for (const card of after) assert.ok(card.caption.length > 0);
  });

  await check('home: every word is set in the pixel face', async () => {
    const family = await page.evaluate(() => {
      const el = document.querySelector('.hero__lede');
      return el ? getComputedStyle(el).fontFamily : '';
    });
    assert.match(family, /Press Start 2P/);
    await until(async () => (await page.locator('#load-veil').count()) === 0, 'loading veil removed', 4000);
    const particles = await page.locator('.home-particle').count();
    assert.ok(particles >= 12, `ambient particles: ${particles}`);
  });

  await check('home: footer is just the NANNYGRAM squared-heart train moving right', async () => {
    const info = await page.evaluate(() => {
      const track = document.querySelector('#footer-track');
      return {
        groups: track ? track.querySelectorAll('.footer-group').length : 0,
        squares: track ? track.querySelectorAll('.footer-heart').length : 0,
        animation: track ? getComputedStyle(track).animationName : '',
        text: track?.textContent ?? '',
      };
    });
    assert.equal(info.groups, 12);
    assert.ok(info.squares >= 30, `squared hearts: ${info.squares}`);
    assert.equal(info.animation, 'footer-train');
    assert.ok((info.text.match(/NANNYAGRAM/g) ?? []).length >= 12);
  });

  await check('home: no scrolling — page fits the viewport exactly', async () => {
    const fit = await page.evaluate(() => ({
      innerHeight: window.innerHeight,
      docScrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      overflow: getComputedStyle(document.body).overflow,
      footerBottom: document.querySelector('.home-footer')?.getBoundingClientRect().bottom ?? -1,
    }));
    assert.equal(fit.overflow, 'hidden');
    assert.ok(fit.docScrollHeight <= fit.innerHeight + 1, `doc height ${fit.docScrollHeight} > ${fit.innerHeight}`);
    assert.ok(fit.footerBottom <= fit.innerHeight + 1, `footer bottom ${fit.footerBottom}`);
  });

  await check('home: theme toggle switches to dark and persists across reload', async () => {
    await page.locator('#theme-toggle').click();
    const dark = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? null,
      bg: getComputedStyle(document.body).backgroundColor,
      stored: localStorage.getItem('nannya:theme'),
      pressed: document.querySelector('#theme-toggle')?.getAttribute('aria-pressed'),
    }));
    assert.equal(dark.theme, 'dark');
    // Pixel-grid background layers over canvas; sample the html element instead.
    assert.equal(dark.stored, 'dark');
    assert.equal(dark.pressed, 'true');
    await page.reload({ waitUntil: 'load' });
    const after = await page.evaluate(() => document.documentElement.dataset.theme ?? null);
    assert.equal(after, 'dark');
    const canvas = await page.evaluate(() => {
      const el = document.createElement('div');
      el.style.background = 'var(--canvas)';
      document.body.append(el);
      const color = getComputedStyle(el).backgroundColor;
      el.remove();
      return color;
    });
    assert.equal(canvas, DARK_CANVAS);
    await page.locator('#theme-toggle').click();
    const light = await page.evaluate(() => document.documentElement.dataset.theme ?? null);
    assert.equal(light, null);
  });

  await check('home: dark follows the OS colour scheme by default', async () => {
    const darkContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'dark',
    });
    const darkPage = await darkContext.newPage();
    await darkPage.goto(`${base}/`, { waitUntil: 'load' });
    assert.equal(await darkPage.evaluate(() => document.documentElement.dataset.theme ?? null), 'dark');
    assert.equal(await darkPage.evaluate(() => localStorage.getItem('nannya:theme')), null);
    assert.equal(await darkPage.locator('#theme-toggle').getAttribute('aria-pressed'), 'true');
    await darkContext.close();
  });

  await shot(page, 'home-desktop.png');

  await check('about: made-with-heart heading, squared PFPs, Instagram buttons, copyright, cat', async () => {
    await page.locator('.site-nav a[href="./about/"]').click();
    await page.waitForFunction(() => document.querySelector('.about-title') !== null);
    await page.evaluate(() => document.fonts.ready);
    await sleep(700);
    const info = await page.evaluate(() => ({
      title: (document.querySelector('.about-title')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      igArpit: document.querySelector('a[href="https://www.instagram.com/arptshrma1"]') !== null,
      igNabiya: document.querySelector('a[href="https://www.instagram.com/ghosttkiss_"]') !== null,
      copy: document.querySelector('.about-copy')?.textContent ?? '',
      cats: document.querySelectorAll('.cat-widget').length,
      pfps: document.querySelectorAll('.profile-card__pfp').length,
      veilGone: document.querySelector('#load-veil') === null,
    }));
    assert.match(info.title, /Made with/i);
    assert.match(info.title, /by Arpit/i);
    assert.equal(info.igArpit, true, 'Arpit Instagram button/link missing');
    assert.equal(info.igNabiya, true, 'Nabiya Instagram button/link missing');
    assert.match(info.copy, /© 2026 Nannyagram/);
    assert.ok(info.cats >= 1, 'cat widget present on about page');
    assert.equal(info.pfps, 2, 'two squared PFPs (Arpit + Nabiya)');
    await until(async () => (await page.locator('#load-veil').count()) === 0, 'about veil removed', 4000);
  });
  await shot(page, 'about-desktop.png');
  await check('home desktop: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 2: Homepage small — no scroll at 360x640 ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioHomeSmall(browser, base) {
  section('Homepage — small 360x640, no scroll');
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const page = await context.newPage();
  const diag = watch(page);
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const img = document.querySelector('#reel-cards img.reel-card__poster');
    return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
  });

  await check('home 360: fits one screen with cards and footer visible, no overflow', async () => {
    await page.evaluate(() => document.fonts.ready);
    await sleep(700); // let the page-in entrance settle before measuring rects
    const fit = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollHeight: document.documentElement.scrollHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      footer: document.querySelector('.home-footer')?.getBoundingClientRect() ?? null,
      shell: document.querySelector('.home-shell')?.getBoundingClientRect() ?? null,
    }));
    assert.ok(fit.docScrollHeight <= fit.innerHeight + 1, `height ${fit.docScrollHeight} > ${fit.innerHeight}`);
    assert.ok(fit.docScrollWidth <= fit.innerWidth + 1, `width ${fit.docScrollWidth} > ${fit.innerWidth}`);
    assert.ok(fit.footer && fit.footer.bottom <= fit.innerHeight + 1, 'footer clipped');
    assert.ok(fit.shell && Math.abs(fit.shell.height - fit.innerHeight) <= 1);
    const cards = await readHomeCards(page);
    assert.equal(cards.length, 3);
    for (const card of cards) {
      assert.ok(card.frameBottom <= fit.innerHeight + 1, `card bottom ${card.frameBottom} clipped at 640`);
      assert.ok(card.captionBottom <= fit.innerHeight + 1, `caption bottom ${card.captionBottom} clipped at 640`);
      assert.ok(card.frameWidth > 0);
    }
  });

  await check('home captions stay on-screen in short and tablet viewports', async () => {
    for (const viewport of [
      { width: 360, height: 560 },
      { width: 768, height: 1024 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => {
        const img = document.querySelector('#reel-cards img.reel-card__poster');
        return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
      });
      await page.evaluate(() => document.fonts.ready);
      await sleep(700);
      const fit = await page.evaluate(() => ({
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        footerBottom: document.querySelector('.home-footer')?.getBoundingClientRect().bottom ?? -1,
      }));
      assert.ok(
        fit.docScrollHeight <= fit.innerHeight + 1,
        `${viewport.width}x${viewport.height} page taller than viewport: ${fit.docScrollHeight}`,
      );
      assert.ok(fit.footerBottom <= fit.innerHeight + 1, `${viewport.width}x${viewport.height} footer clipped`);
      const cards = await readHomeCards(page);
      assert.equal(cards.length, 3);
      for (const card of cards) {
        assert.ok(card.caption.length > 0, 'card caption text present');
        assert.ok(
          card.captionBottom <= fit.innerHeight + 1,
          `${viewport.width}x${viewport.height} caption bottom ${card.captionBottom} clipped`,
        );
        assert.ok(
          card.frameBottom <= fit.innerHeight + 1,
          `${viewport.width}x${viewport.height} frame bottom ${card.frameBottom} clipped`,
        );
      }
    }
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const img = document.querySelector('#reel-cards img.reel-card__poster');
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
    });
  });

  await shot(page, 'home-360.png');
  await check('home 360: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 3: Reels desktop ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioReelsDesktop(browser, base) {
  section('Reels — desktop 1440x900');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await stubRandomStart(context);
  const page = await context.newPage();
  const diag = watch(page);

  await check('reels: opening without ?reel= starts on a random reel', async () => {
    // Fresh unstubbed context: this scenario's page pins Math.random to 0
    // for deterministic navigation asserts elsewhere.
    const fresh = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const freshPage = await fresh.newPage();
      /** @type {string[]} */
      const ids = [];
      for (let i = 0; i < 4; i += 1) {
        await freshPage.goto(`${base}/reels/`, { waitUntil: 'load' });
        await waitActiveReady(freshPage);
        const active = activeOf(await readReels(freshPage));
        assert.match(active.reelId, /^nabiya-\d{2}$/);
        assert.ok(freshPage.url().includes(`reel=${active.reelId}`), 'URL syncs to the random start reel');
        ids.push(active.reelId);
      }
      assert.ok(new Set(ids).size >= 2, `starts should vary between loads, got ${ids.join(', ')}`);
    } finally {
      await fresh.close();
    }
  });

  await page.goto(`${base}/reels/?reel=nabiya-01`, { waitUntil: 'load' });
  await waitActiveReady(page);

  await check('reels: boots on reel 01 with a small virtualized window and low media requests', async () => {
    assert.equal(await page.locator('#reel-counter').count(), 0, 'no visible reel numbering');
    assert.equal(await page.locator('.reel-index').count(), 0, 'no per-reel numbers either');
    const infos = await readReels(page);
    assert.ok(infos.length <= 5, `expected <=5 slides, got ${infos.length}`);
    assert.ok(infos.length >= 2, 'neighbours should be rendered');
    const active = activeOf(infos);
    assert.equal(active.reelId, 'nabiya-01');
    assert.match(active.caption, /my girl/i);
    assert.match(active.muteLabel, /^(Mute|Unmute) reel$/, 'mute control labelled (sound-on intent, autoplay fallback may start muted muted)');
    assert.equal(active.paused, false);
    const srcCount = infos.filter((s) => s.src).length;
    assert.ok(srcCount <= 1, `expected only the active source attached, got ${srcCount}`);
    for (const slide of infos) {
      if (!slide.active) assert.equal(slide.paused, true, 'inactive reel must not play');
    }
    const webm = new Set(diag.requests.filter((u) => /\.webm(?:\?|$)/.test(u)));
    assert.ok(webm.size <= 2, `expected <=2 webm fetches on boot, got ${webm.size}: ${[...webm].join(', ')}`);
  });

  await check('reels: top bar has wordmark, counter, favourites filter, theme and fullscreen', async () => {
    assert.equal(await textOf(page, '.reels-top .wordmark'), 'NANNYAGRAM');
    assert.equal(await page.locator('#fav-filter').isVisible(), true);
    assert.equal(await page.locator('#fav-filter').getAttribute('aria-pressed'), 'false');
    assert.equal(await textOf(page, '#fav-count'), '0');
    assert.equal(await page.locator('#theme-toggle').isVisible(), true);
    const fsVisible = await page.locator('#fullscreen-toggle').isVisible();
    const fsHidden = await page.evaluate(() => {
      const el = document.querySelector('#fullscreen-toggle');
      return el instanceof HTMLElement ? el.hidden : false;
    });
    assert.ok(fsVisible || fsHidden, 'fullscreen toggle must be visible or gracefully hidden');
    if (fsVisible) assert.match((await page.locator('#fullscreen-toggle').getAttribute('aria-label')) ?? '', /full screen/i);
  });

  await check('reels: 9:16 stage fits the viewport uncropped with square pixel corners', async () => {
    const layout = await readReelLayout(page);
    assert.ok(layout.frame, 'frame missing');
    const frame = layout.frame;
    const ratio = frame.width / frame.height;
    assert.ok(Math.abs(ratio - 9 / 16) < 0.02, `frame ratio ${ratio}`);
    assert.ok(frame.left >= 0 && frame.right <= layout.innerWidth + 1, 'frame wider than viewport');
    assert.ok(frame.top >= 0 && frame.bottom <= layout.innerHeight + 1, 'frame taller than viewport');
    assert.equal(layout.posterFit, 'contain');
    assert.equal(layout.videoFit, 'contain');
    assert.equal(layout.frameRadius, '0px');
    assert.ok(layout.docScrollWidth <= layout.innerWidth + 1);
  });

  await check('reels: controls carry accessible labels, prev disabled at start, seek armed', async () => {
    const active = activeOf(await readReels(page));
    assert.equal(active.playLabel, 'Pause reel');
    assert.match(active.muteLabel, /^(Mute|Unmute) reel$/, 'mute control labelled truthfully');
    assert.equal(active.favLabel, 'Save to favourites');
    assert.equal(active.prevDisabled, true);
    assert.equal(active.nextDisabled, false);
    assert.equal(active.seekDisabled, false, 'seek should enable after metadata');
    assert.match(active.timeText, /^\d+:\d{2} \/ \d+:\d{2}$/);
    assert.ok(active.duration && active.duration > 0, 'duration expected');
    const total = active.timeText.split('/')[1]?.trim();
    assert.ok(total && total !== '0:00');
    assert.match(active.seekText ?? '', /of \d+:\d{2}/);
    assert.equal(active.errorHidden, true);
  });

  await check('reels: caption sits on a solid panel inside the frame', async () => {
    const info = await page.evaluate(() => {
      const slide = document.querySelector('.reel-slide[data-active="true"]');
      const frame = slide?.querySelector('.reel-frame')?.getBoundingClientRect();
      const meta = slide?.querySelector('.reel-meta');
      const caption = slide?.querySelector('.reel-caption')?.getBoundingClientRect();
      return {
        metaBg: meta ? getComputedStyle(meta).backgroundColor : '',
        frame: frame ? { top: frame.top, left: frame.left, right: frame.right, bottom: frame.bottom } : null,
        caption: caption ? { top: caption.top, left: caption.left, right: caption.right, bottom: caption.bottom } : null,
      };
    });
    assert.notEqual(info.metaBg, 'rgba(0, 0, 0, 0)', 'caption panel background must be solid');
    assert.ok(info.metaBg.length > 0, `caption panel bg: ${info.metaBg}`);
    assert.ok(info.frame, 'frame rect expected');
    assert.ok(info.caption, 'caption rect expected');
    assert.ok(info.caption.left >= info.frame.left && info.caption.right <= info.frame.right, 'caption escapes frame horizontally');
    assert.ok(info.caption.top >= info.frame.top && info.caption.bottom <= info.frame.bottom, 'caption escapes frame vertically');
  });

  await check('reels: Space toggles play/pause and updates labels', async () => {
    await page.locator('#reels-viewport').focus();
    await page.keyboard.press('Space');
    await until(async () => (await readReels(page)).length && activeOf(await readReels(page)).paused, 'video paused');
    let active = activeOf(await readReels(page));
    assert.equal(active.playLabel, 'Play reel');
    await page.keyboard.press('Space');
    await waitActiveReady(page);
    active = activeOf(await readReels(page));
    assert.equal(active.paused, false);
    assert.equal(active.playLabel, 'Pause reel');
  });

  await check('reels: progress advances and seek jumps within the clip', async () => {
    const before = activeOf(await readReels(page));
    await sleep(1200);
    const later = activeOf(await readReels(page));
    assert.ok(later.currentTime > before.currentTime, 'currentTime did not advance');
    assert.ok(later.seekValue > before.seekValue, 'seek thumb did not advance');
    await page.locator('.reel-slide[data-active="true"] .reel-seek').evaluate((el) => {
      if (el instanceof HTMLInputElement) {
        el.value = '50';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await until(async () => {
      const now = activeOf(await readReels(page));
      return now.duration ? Math.abs(now.currentTime - now.duration / 2) < 3 : false;
    }, 'seek to midpoint');
  });

  await check('reels: sound on by default; mute button mutes and M key unmutes', async () => {
    await page.locator('.reel-slide[data-active="true"] [data-control="mute"]').click();
    let active = activeOf(await readReels(page));
    assert.equal(active.muted, true);
    assert.equal(active.muteLabel, 'Unmute reel');
    await page.keyboard.press('m');
    active = activeOf(await readReels(page));
    assert.equal(active.muteLabel, 'Mute reel');
    assert.equal(active.muted, false, 'unmute after a gesture must enable sound');
  });

  await check('reels: favourite heart persists under the app storage key', async () => {
    await page.locator('.reel-slide[data-active="true"] [data-control="fav"]').click();
    let active = activeOf(await readReels(page));
    assert.equal(active.favPressed, 'true');
    assert.equal(active.favLabel, 'Remove from favourites');
    assert.equal(await textOf(page, '#fav-count'), '1');
    const stored = await page.evaluate((key) => localStorage.getItem(key), FAV_KEY);
    assert.ok(stored && stored.includes('nabiya-01'), `stored favourites: ${stored}`);
    await page.locator('.reel-slide[data-active="true"] [data-control="fav"]').click();
    active = activeOf(await readReels(page));
    assert.equal(active.favPressed, 'false');
    assert.equal(await textOf(page, '#fav-count'), '0');
  });

  await check('reels: double-tap likes with a heart burst and keeps playing', async () => {
    await page.locator('.reel-slide[data-active="true"] .reel-tap').dblclick();
    await until(async () => activeOf(await readReels(page)).favPressed === 'true', 'double-tap like');
    await until(
      async () =>
        page.evaluate(
          () =>
            document
              .querySelector('.reel-slide[data-active="true"] .reel-burst')
              ?.classList.contains('is-bursting') ?? false,
        ),
      'heart burst animation',
    );
    await sleep(450);
    const active = activeOf(await readReels(page));
    assert.equal(active.paused, false, 'double-tap must not toggle pause');
    assert.equal(await textOf(page, '#fav-count'), '1');
    await page.locator('.reel-slide[data-active="true"] [data-control="fav"]').click();
    assert.equal(activeOf(await readReels(page)).favPressed, 'false');
  });

  await check('reels: comments open on the right rail, post, and persist locally', async () => {
    await page.locator('.reel-slide[data-active="true"] [data-control="comment"]').click();
    const panel = page.locator('.reel-slide[data-active="true"] .reel-comments');
    assert.equal(await panel.isVisible(), true);
    await sleep(260); // let the 200ms pop-in animation land before measuring centre
    const centre = await page.evaluate(() => {
      const slide = document.querySelector('.reel-slide[data-active="true"]');
      const frame = slide?.querySelector('.reel-frame')?.getBoundingClientRect();
      const box = slide?.querySelector('.reel-comments')?.getBoundingClientRect();
      return frame && box
        ? { dx: Math.abs(box.left + box.width / 2 - (frame.left + frame.width / 2)), dy: Math.abs(box.top + box.height / 2 - (frame.top + frame.height / 2)) }
        : { dx: 999, dy: 999 };
    });
    assert.ok(centre.dx <= 8 && centre.dy <= 8, `comments must pop in the centre: ${JSON.stringify(centre)}`);
    assert.ok(((await panel.textContent()) ?? '').includes('Arpit'), 'seeded Arpit comment shown');
    assert.ok(
      (await page.locator('.reel-slide[data-active="true"] .reel-comments__avatar').count()) >= 1,
      'Arpit comment carries his PFP avatar',
    );
    const input = page.locator('.reel-slide[data-active="true"] .reel-comments__input');
    await input.fill('you are my girl, always');
    await input.press('Enter');
    await until(
      async () => ((await panel.textContent()) ?? '').includes('you are my girl, always'),
      'comment posted',
    );
    await page.goto(`${base}/reels/`, { waitUntil: 'load' });
    await waitActiveReady(page);
    await page.locator('.reel-slide[data-active="true"] [data-control="comment"]').click();
    const panel2 = page.locator('.reel-slide[data-active="true"] .reel-comments');
    assert.ok(
      ((await panel2.textContent()) ?? '').includes('you are my girl, always'),
      'comment persisted after reload',
    );
    const stored = await page.evaluate(() => localStorage.getItem('nannya:comments:v1'));
    assert.ok(stored && stored.includes('nabiya-01'), `stored comments: ${stored}`);
    await page.locator('.reel-slide[data-active="true"] [data-control="comments-close"]').click();
    assert.equal(await page.locator('.reel-slide[data-active="true"] .reel-comments').isHidden(), true);
  });

  await check('reels: like and comment rail buttons carry infinity marks', async () => {
    const marks = await page.locator('.reel-slide[data-active="true"] .rail-infinity').count();
    assert.ok(marks >= 2, `infinity marks on rail: ${marks}`);
  });

  await check('reels: every reel shows Arpit repost overlay by default, bouncing on arrival', async () => {
    await dismissLovePopup(page);
    assert.equal(
      await page.locator('[data-control="repost"]').count(),
      0,
      'there is no repost button — every reel is seen as reposted by Arpit',
    );
    const overlay = page.locator('.reel-slide[data-active="true"] [data-repost]');
    assert.equal(await overlay.isVisible(), true, 'repost overlay visible by default');
    const overlayText = (await overlay.textContent()) ?? '';
    assert.match(overlayText, /Reposted/);
    assert.match(overlayText, /Arpit/);
    assert.ok(
      (await page.locator('.reel-slide[data-active="true"] .reel-repost__pfp').count()) >= 1,
      'Arpit PFP present in overlay',
    );

    // Bounce plays when a reel becomes active.
    await page.locator('.reel-slide[data-active="true"] [data-control="next"]').click();
    await waitCounter(page, '02 / 84');
    await until(
      async () =>
        page.evaluate(
          () =>
            document
              .querySelector('.reel-slide[data-active="true"] [data-repost]')
              ?.classList.contains('is-jumping') ?? false,
        ),
      'repost bounce on activation',
      2000,
    );
    await waitActiveReady(page);
    assert.equal(await overlay.isVisible(), true, 'overlay still visible on the next reel');

    // Return to the first reel for the navigation checks that follow.
    await page.locator('.reel-slide[data-active="true"] [data-control="prev"]').click();
    await waitCounter(page, '01 / 84');
    await waitActiveReady(page);
  });

  await check('reels: next/prev buttons and arrow keys move one reel at a time', async () => {
    await dismissLovePopup(page);
    await page.locator('.reel-slide[data-active="true"] [data-control="next"]').click();
    await waitCounter(page, '02 / 84');
    await waitActiveReady(page);
    const active = activeOf(await readReels(page));
    assert.equal(active.reelId, 'nabiya-02');
    assert.equal(active.prevDisabled, false);

    await page.keyboard.press('ArrowDown');
    await waitCounter(page, '03 / 84');
    await waitActiveReady(page);
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-03');
    await dismissLovePopup(page);

    await page.keyboard.press('ArrowUp');
    await waitCounter(page, '02 / 84');
    await waitActiveReady(page);
    await dismissLovePopup(page);

    await page.locator('.reel-slide[data-active="true"] [data-control="prev"]').click();
    await waitCounter(page, '01 / 84');
    await waitActiveReady(page);
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-01');
  });

  await check('reels: Home/End keys jump instantly and the DOM window stays small at the end', async () => {
    await dismissLovePopup(page);
    await page.locator('#reels-viewport').focus();
    await page.keyboard.press('End');
    await waitCounter(page, '84 / 84');
    await waitActiveReady(page);
    const infos = await readReels(page);
    assert.ok(infos.length <= 5, `slides at end: ${infos.length}`);
    assert.equal(activeOf(infos).reelId, 'nabiya-84');
    assert.equal(activeOf(infos).nextDisabled, true);
    const playing = infos.filter((s) => !s.paused);
    assert.equal(playing.length, 1, 'exactly one video may play');
    await dismissLovePopup(page);
    await page.keyboard.press('Home');
    await waitCounter(page, '01 / 84');
    await waitActiveReady(page);
  });

  await check('reels: random love popup appears after scrolling, Yes or Yes dismisses', async () => {
    await dismissLovePopup(page);
    await page.locator('#reels-viewport').focus();
    await page.keyboard.press('Home');
    await waitCounter(page, '01 / 84');
    let visible = false;
    for (let i = 0; i < 14 && !visible; i += 1) {
      await page.keyboard.press('ArrowDown');
      await sleep(180);
      visible = await page.evaluate(() => {
        const popup = document.querySelector('#love-popup');
        return Boolean(popup instanceof HTMLElement && !popup.hidden);
      });
    }
    assert.equal(visible, true, 'love popup should appear after a random number of reels');
    assert.match(await textOf(page, '#love-popup-question'), /Arpit|blushing|smiling|Missed me/i);
    assert.equal(await page.locator('.butterfly').count(), 3);
    assert.equal(((await page.locator('#love-popup-yes-1').textContent()) ?? '').trim(), 'Yes');
    assert.equal(((await page.locator('#love-popup-yes-2').textContent()) ?? '').trim(), 'Yes');
    await page.locator('#love-popup-yes-2').click();
    assert.equal(await page.locator('#love-popup').isHidden(), true);
  });

  await shot(page, 'reels-desktop.png');
  await check('reels desktop: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 4: Deep links + favourites filter ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioDeepLinks(browser, base) {
  section('Reels — deep links and favourites filter');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key, JSON.stringify(['nabiya-42', 'nabiya-10']));
    } catch {
      /* storage probe will handle */
    }
  }, FAV_KEY);
  const page = await context.newPage();
  const diag = watch(page);

  await page.goto(`${base}/reels/?reel=nabiya-42`, { waitUntil: 'load' });
  await waitActiveReady(page);

  await check('reels: ?reel= deep link opens that reel with a tight window', async () => {
    assert.equal(await page.locator('#reel-counter').count(), 0, 'no visible reel numbering');
    const infos = await readReels(page);
    assert.equal(activeOf(infos).reelId, 'nabiya-42');
    assert.ok(infos.length <= 5);
    assert.ok(infos.filter((s) => s.src).length <= 1, 'only the active source stays attached mid-feed');
    assert.match(page.url(), /reel=nabiya-42/);
  });

  await page.goto(`${base}/reels/?collection=Favourites&reel=nabiya-42`, { waitUntil: 'load' });
  await waitActiveReady(page);

  await check('reels: favourites filter shows only saved reels, pressed state and count set', async () => {
    const filterIds = (await readReels(page)).map((s) => s.reelId);
    assert.ok(filterIds.every((id) => ['nabiya-42', 'nabiya-10'].includes(id)), `filtered window: ${filterIds}`);
    assert.equal(await page.locator('#fav-filter').getAttribute('aria-pressed'), 'true');
    assert.equal(await textOf(page, '#fav-count'), '2');
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-42');
    assert.equal(activeOf(await readReels(page)).favPressed, 'true');
    assert.match(page.url(), /collection=Favourites/);
  });

  await check('reels: un-saving while filtered moves to the remaining favourite', async () => {
    await page.locator('.reel-slide[data-active="true"] [data-control="fav"]').click();
    await waitCounter(page, '01 / 01');
    await waitActiveReady(page);
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-10');
    assert.equal(await textOf(page, '#fav-count'), '1');
  });

  await check('reels: toggling the filter off restores all 84 and keeps the current reel', async () => {
    await page.locator('#fav-filter').click();
    await waitCounter(page, '10 / 84');
    await waitActiveReady(page);
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-10');
    assert.equal(await page.locator('#fav-filter').getAttribute('aria-pressed'), 'false');
    assert.doesNotMatch(page.url(), /collection=/);
  });

  await check('reels deep-link scenario: no console or page errors', () => expectClean(diag));
  await context.close();

  // Empty favourites state.
  const context2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context2.addInitScript((key) => {
    try {
      localStorage.setItem(key, JSON.stringify([]));
    } catch {
      /* ignore */
    }
  }, FAV_KEY);
  const page2 = await context2.newPage();
  const diag2 = watch(page2);
  await page2.goto(`${base}/reels/?collection=Favourites`, { waitUntil: 'load' });
  await page2.locator('#reels-empty').waitFor({ state: 'visible' });

  await check('reels: empty favourites state offers Show all reels', async () => {
    assert.match((await textOf(page2, '#reels-empty-title')) ?? '', /favourites/i);
    assert.equal(await page2.locator('#reels-empty-action').isVisible(), true);
    assert.equal((await readReels(page2)).length, 0);
    await page2.locator('#reels-empty-action').click();
    await waitCounter(page2, '01 / 84');
    await waitActiveReady(page2);
    assert.equal(await page2.locator('#reels-empty').isHidden(), true);
  });

  await check('reels empty-favourites: no console or page errors', () => expectClean(diag2));
  await context2.close();
}

// ---------- Scenario 5: Reels mobile + native scroll ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioReelsMobile(browser, base) {
  section('Reels — mobile 390x844');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await stubRandomStart(context);
  const page = await context.newPage();
  const diag = watch(page);
  await page.goto(`${base}/reels/?reel=nabiya-01`, { waitUntil: 'load' });
  await waitActiveReady(page);

  await check('reels mobile: stage fits 390x844, top bar compacts, controls are touch-sized', async () => {
    const layout = await readReelLayout(page);
    assert.ok(layout.frame, 'frame missing');
    assert.ok(layout.frame.right <= 390 + 1 && layout.frame.bottom <= 844 + 1, 'frame overflows phone viewport');
    assert.ok(Math.abs(layout.frame.width / layout.frame.height - 9 / 16) < 0.02);
    assert.ok(layout.docScrollWidth <= 391, `horizontal overflow ${layout.docScrollWidth}`);
    for (const rect of layout.controls) {
      assert.ok(rect && rect.width >= 44 - 1 && rect.height >= 44 - 1, `control too small: ${rect?.width}x${rect?.height}`);
    }
    const favLabel = await page.locator('#fav-filter').getAttribute('aria-label');
    assert.ok(favLabel && favLabel.length > 0);
  });

  await check('reels mobile: native scroll advances to the next reel after settle', async () => {
    await page.evaluate(() => {
      const viewport = document.querySelector('#reels-viewport');
      if (viewport instanceof HTMLDivElement) viewport.scrollTop = viewport.clientHeight;
    });
    await waitCounter(page, '02 / 84', 12000);
    await waitActiveReady(page);
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-02');
    const infos = await readReels(page);
    assert.equal(infos.filter((s) => !s.paused).length, 1);
  });

  await shot(page, 'reels-mobile.png');
  await check('reels mobile: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 6: Failed media + retry ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioFailure(browser, base) {
  section('Reels — failed media, error panel and retry');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const diag = watch(page);
  let blockTarget = true;
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (blockTarget && url.includes('nabiya-05.webm')) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.goto(`${base}/reels/?reel=nabiya-05`, { waitUntil: 'load' });
  await waitActiveError(page);

  await check('reels: a blocked clip shows the error panel with retry and next actions', async () => {
    const active = activeOf(await readReels(page));
    assert.equal(active.reelId, 'nabiya-05');
    assert.equal(active.errorHidden, false);
    assert.match(active.frameClass, /has-error/);
    assert.equal(await page.locator('.reel-slide[data-active="true"] [data-control="retry"]').isVisible(), true);
    assert.equal(await page.locator('.reel-slide[data-active="true"] [data-control="error-next"]').isVisible(), true);
  });

  blockTarget = false;
  await page.locator('.reel-slide[data-active="true"] [data-control="retry"]').click();
  await waitActiveReady(page);

  await check('reels: retry reloads the same reel and plays it', async () => {
    const active = activeOf(await readReels(page));
    assert.equal(active.reelId, 'nabiya-05');
    assert.equal(active.errorHidden, true);
    assert.equal(active.paused, false);
  });

  await check('reels failure scenario: only the expected network errors appear', () =>
    expectClean(diag, { allowNetwork: true }),
  );
  await context.close();
}

// ---------- Scenario 7: Reduced motion ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioReducedMotion(browser, base) {
  section('Reduced motion');
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const diag = watch(page);
  await page.goto(`${base}/reels/?reel=nabiya-20`, { waitUntil: 'load' });
  await waitActiveReady(page);

  await check('reels: with reduced motion, navigation lands instantly on the target', async () => {
    await page.keyboard.press('ArrowDown');
    await waitCounter(page, '21 / 84');
    await until(async () => {
      const pos = await page.evaluate(() => {
        const viewport = document.querySelector('#reels-viewport');
        return viewport instanceof HTMLDivElement
          ? { top: viewport.scrollTop, height: viewport.clientHeight }
          : { top: -1, height: 1 };
      });
      return Math.abs(pos.top - pos.height * 20) <= 2;
    }, 'instant scroll landing');
    assert.equal(activeOf(await readReels(page)).reelId, 'nabiya-21');
  });

  await check('reduced motion: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 8: Empty library (data route stubbed) ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioEmptyLibrary(browser, base) {
  section('Empty library');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/assets/data/reels.js', async (route) => {
    await route.fulfill({
      contentType: 'text/javascript; charset=utf-8',
      body: 'export const REELS = [];\n',
    });
  });
  const page = await context.newPage();
  const diag = watch(page);

  await page.goto(`${base}/`, { waitUntil: 'load' });
  await check('empty library: home shows the empty moments state and disables Roll again', async () => {
    assert.equal(await page.locator('#reel-cards .reel-card').count(), 0);
    assert.equal(await page.locator('#moments-empty').isVisible(), true);
    assert.equal(await page.locator('#roll-again').isDisabled(), true);
  });

  await page.goto(`${base}/reels/`, { waitUntil: 'load' });
  await page.locator('#reels-empty').waitFor({ state: 'visible' });
  await check('empty library: reels shows the empty state with home link and no action button', async () => {
    assert.match((await textOf(page, '#reels-empty-title')) ?? '', /no reels/i);
    assert.equal(await page.locator('#reel-counter').count(), 0, 'no visible reel numbering');
    assert.equal(await page.locator('#reels-empty-action').isHidden(), true);
    assert.equal((await readReels(page)).length, 0);
  });

  await check('empty library: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Scenario 9: Theme shared across pages ----------

/**
 * @param {Browser} browser
 * @param {string} base
 */
async function scenarioThemeNav(browser, base) {
  section('Theme persistence across pages');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await stubRandomStart(context);
  const page = await context.newPage();
  const diag = watch(page);

  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.locator('#theme-toggle').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme ?? null), 'dark');
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), THEME_KEY), 'dark');

  await page.locator('.site-nav .nav-link[href="./reels/"]').click();
  await waitActiveReady(page);

  await check('theme: dark choice from home applies on reels before paint', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme ?? null), 'dark');
    assert.equal(await page.locator('#theme-toggle').getAttribute('aria-pressed'), 'true');
    assert.match(activeOf(await readReels(page)).reelId, /^nabiya-\d{2}$/, 'reels opens (random start is fine here)');
  });

  await page.locator('#theme-toggle').click();
  await page.locator('.reels-top .wordmark').click();
  await page.waitForFunction(() => document.querySelectorAll('#reel-cards .reel-card').length === 3);

  await check('theme: light choice from reels applies back on home', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme ?? null), null);
  });

  await check('theme nav scenario: no console or page errors', () => expectClean(diag));
  await context.close();
}

// ---------- Main ----------

async function main() {
  if (!existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('dist/ is missing — run npm run build first (npm run verify does this).');
  }
  rmSync(SHOTS, { recursive: true, force: true });
  mkdirSync(SHOTS, { recursive: true });

  const server = await startServer();
  console.log(`Serving dist/ at ${server.base}`);
  /** @type {Browser | null} */
  let browser = null;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    await scenarioHomeDesktop(browser, server.base);
    await scenarioHomeSmall(browser, server.base);
    await scenarioReelsDesktop(browser, server.base);
    await scenarioDeepLinks(browser, server.base);
    await scenarioReelsMobile(browser, server.base);
    await scenarioFailure(browser, server.base);
    await scenarioReducedMotion(browser, server.base);
    await scenarioEmptyLibrary(browser, server.base);
    await scenarioThemeNav(browser, server.base);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    server.stop();
  }

  mkdirSync(path.dirname(REPORT), { recursive: true });
  const report = {
    ranAt: new Date().toISOString(),
    passed: passCount,
    failed: failCount,
    results,
  };
  writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`\n${passCount} passed, ${failCount} failed. Report: artifacts/verify-report.json`);
  if (failCount > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
