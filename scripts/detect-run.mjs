// Run the frontend "detect" after-build lint against rendered pages using the
// system Chrome via playwright-core. The bundled CLI relies on Bun.WebView,
// which is not available in this environment; this script drives the same
// SDK (detectPage + a Renderer backed by Playwright).
//
// Usage: bun scripts/detect-run.mjs [--reflow] [--config detect.json] <url>...

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const SKILL_DIR = 'C:/Users/kaxokaze/.config/opencode/skills/frontend/scripts/detect';
const detect = await import(pathToFileURL(path.join(SKILL_DIR, 'index.ts')).href);
const { SCRIPT_ERROR_PROBE } = await import(pathToFileURL(path.join(SKILL_DIR, 'snapshot/collect.ts')).href);
const { CONTENT_STRESS_SCRIPT } = await import(pathToFileURL(path.join(SKILL_DIR, 'render/renderer.ts')).href);

const MAX_ELEMENTS = 20_000;

/** @param {string[]} argv */
function parseArgs(argv) {
  let reflow = false;
  let config = {};
  const urls = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--reflow') reflow = true;
    else if (arg === '--config') {
      const file = argv[i + 1];
      i += 1;
      const parsed = detect.parseConfig(JSON.parse(readFileSync(file, 'utf8')));
      if (typeof parsed === 'string') throw new Error(`${file}: ${parsed}`);
      config = parsed;
    } else urls.push(arg);
  }
  return { reflow, config, urls };
}

const { reflow, config, urls } = parseArgs(process.argv.slice(2));
if (urls.length === 0) {
  console.error('usage: bun scripts/detect-run.mjs [--reflow] [--config detect.json] <url>...');
  process.exit(2);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });

/**
 * Minimal shape of the detect SDK's Renderer contract that this script drives.
 * @typedef {Object} RenderRequest
 * @property {{ kind: 'url', url: string } | { kind: 'html', html: string }} target
 * @property {{ width: number, height: number }} viewport
 * @property {boolean} [contentStress]
 */

/** @type {{ render: (request: RenderRequest) => Promise<any>, close: () => Promise<void> }} */
const renderer = {
  async render(request) {
    const label = request.target.kind === 'url' ? request.target.url : 'inline html';
    const context = await browser.newContext({
      viewport: request.viewport,
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    try {
      await page.addInitScript(SCRIPT_ERROR_PROBE);
      if (request.target.kind === 'url') {
        await page.goto(request.target.url, { waitUntil: 'load', timeout: 30000 });
      } else {
        await page.setContent(request.target.html, { waitUntil: 'load', timeout: 30000 });
      }
      await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true));
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
          ),
      );
      if (request.contentStress) await page.evaluate(CONTENT_STRESS_SCRIPT);
      const snapshot = await page.evaluate(
        `(${detect.collectPageSnapshot.toString()})(${JSON.stringify(detect.STYLE_PROPS)}, ${MAX_ELEMENTS})`,
      );
      if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.elements)) {
        throw new Error('the page did not return a snapshot');
      }
      return snapshot;
    } catch (error) {
      throw new detect.RenderError(label, error);
    } finally {
      await context.close();
    }
  },
  async close() {
    await browser.close();
  },
};

try {
  /** @type {any[]} */
  const findings = [];
  for (const url of urls) {
    const pageFindings = await detect.detectPage(
      { kind: 'url', url },
      { reflow, config, renderer, file: url },
    );
    findings.push(...pageFindings);
  }
  /** @type {any[]} */
  const sorted = detect.sortFindings(findings);
  process.stdout.write(`${detect.formatFindingsText(sorted)}\n`);
  const failures = sorted.filter((finding) => finding.severity !== 'advisory').length;
  process.stdout.write(
    `Summary: ${sorted.length} finding(s), ${failures} error/warning, ${sorted.length - failures} advisory\n`,
  );
  await renderer.close();
  process.exitCode = detect.hasFailures(sorted) ? 1 : 0;
} catch (error) {
  await renderer.close().catch(() => {});
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
