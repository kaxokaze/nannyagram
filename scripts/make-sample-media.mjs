// Build the clearly-labelled SAMPLE reel media (posters + short clips).
// Posters are designed in scripts/sample-media/posters.html, rendered to PNG
// with system Chrome via playwright-core, then turned into 540x960 JPEGs and
// 6-second silent-ish ambient MP4 clips with ffmpeg.
//
// Usage: node scripts/make-sample-media.mjs
// Outputs:
//   site/assets/img/posters/sample-01..06.jpg
//   site/assets/media/sample-01..06.mp4

/* global document */

import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, statSync, existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const tmpDir = path.resolve(repoRoot, '.cache', 'sample-media');
const posterDir = path.join(repoRoot, 'site', 'assets', 'img', 'posters');
const mediaDir = path.join(repoRoot, 'site', 'assets', 'media');

/**
 * @typedef {Object} Clip
 * @property {string} id
 * @property {string} file
 * @property {'in' | 'out'} zoom
 * @property {'center' | 'up' | 'down' | 'left'} pan
 * @property {number[]} root
 */

/** @type {Clip[]} */
const CLIPS = [
  { id: '01', file: 'sample-01', zoom: 'in', pan: 'center', root: [220.0, 277.18, 329.63] },
  { id: '02', file: 'sample-02', zoom: 'in', pan: 'up', root: [196.0, 246.94, 293.66] },
  { id: '03', file: 'sample-03', zoom: 'out', pan: 'center', root: [174.61, 220.0, 261.63] },
  { id: '04', file: 'sample-04', zoom: 'in', pan: 'down', root: [164.81, 207.65, 246.94] },
  { id: '05', file: 'sample-05', zoom: 'out', pan: 'left', root: [146.83, 185.0, 220.0] },
  { id: '06', file: 'sample-06', zoom: 'in', pan: 'center', root: [130.81, 164.81, 196.0] },
];

const DURATION = 6;
const FPS = 25;
const FRAMES = DURATION * FPS;

function findFreePort() {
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

/**
 * @param {import('node:child_process').ChildProcess} child
 * @returns {Promise<void>}
 */
function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('Preview server did not start in time')), 15000);
    /** @param {Buffer | string} chunk */
    const onData = (chunk) => {
      buffer += String(chunk);
      if (buffer.includes('http://localhost:')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Preview server exited early (code ${code}): ${buffer}`));
    });
  });
}

/**
 * @param {string[]} args
 * @returns {Promise<void>}
 */
function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      stdio: ['ignore', 'inherit', 'pipe'],
    });
    let err = '';
    child.stderr?.on('data', (chunk) => {
      err += String(chunk);
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}\n${err}`));
    });
  });
}

/**
 * @param {Clip} clip
 * @returns {string}
 */
function zoompanFor(clip) {
  const span = FRAMES - 1;
  const progress = `(on/${span})`;
  const zoom =
    clip.zoom === 'in'
      ? `1+0.085*${progress}`
      : `1.085-0.085*${progress}`;
  let x = '(iw-iw/zoom)/2';
  let y = '(ih-ih/zoom)/2';
  if (clip.pan === 'up') y = `(ih-ih/zoom)*(0.58-0.16*${progress})`;
  if (clip.pan === 'down') y = `(ih-ih/zoom)*(0.42+0.16*${progress})`;
  if (clip.pan === 'left') x = `(iw-iw/zoom)*(0.56-0.12*${progress})`;
  return `zoompan=z='${zoom}':x='${x}':y='${y}':d=${FRAMES}:s=540x960:fps=${FPS},noise=alls=3:allf=t+u,format=yuv420p`;
}

async function main() {
  if (!existsSync(posterDir) || !existsSync(mediaDir)) {
    mkdirSync(posterDir, { recursive: true });
    mkdirSync(mediaDir, { recursive: true });
  }
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const port = await findFreePort();
  const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), repoRoot, String(port)], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browser;
  try {
    await waitForServer(server);
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1200, height: 2000 }, deviceScaleFactor: 1 });
    await page.goto(`http://localhost:${port}/scripts/sample-media/posters.html`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);

    for (const clip of CLIPS) {
      const handle = page.locator(`#poster-${clip.id}`);
      await handle.scrollIntoViewIfNeeded();
      const pngPath = path.join(tmpDir, `poster-${clip.id}.png`);
      await handle.screenshot({ path: pngPath });
      console.log(`captured poster-${clip.id}.png`);
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }

  for (const clip of CLIPS) {
    const pngPath = path.join(tmpDir, `poster-${clip.id}.png`);
    const posterPath = path.join(posterDir, `${clip.file}.jpg`);
    const videoPath = path.join(mediaDir, `${clip.file}.mp4`);

    await runFfmpeg([
      '-i', pngPath,
      '-vf', 'scale=540:960:flags=lanczos',
      '-frames:v', '1', '-q:v', '5',
      posterPath,
    ]);

    const [r, g, b] = clip.root.map((f) => f.toFixed(2));
    const audioInputs = clip.root.flatMap((freq) => [
      '-f', 'lavfi', '-t', String(DURATION),
      '-i', `sine=frequency=${freq.toFixed(2)}:sample_rate=44100`,
    ]);
    const filter = [
      `[0:v]${zoompanFor(clip)}[v]`,
      `[1:a][2:a][3:a]amix=inputs=3:normalize=1,volume=0.42,afade=t=in:st=0:d=1.1,afade=t=out:st=${DURATION - 1.5}:d=1.5,aresample=44100[a]`,
    ].join(';');

    await runFfmpeg([
      '-i', pngPath,
      ...audioInputs,
      '-filter_complex', filter,
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '27',
      '-profile:v', 'main', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '1',
      '-t', String(DURATION),
      '-movflags', '+faststart',
      videoPath,
    ]);

    const posterKb = (statSync(posterPath).size / 1024).toFixed(1);
    const videoKb = (statSync(videoPath).size / 1024).toFixed(1);
    console.log(`${clip.file}: poster ${posterKb} KB, video ${videoKb} KB (root ${r}/${g}/${b} Hz)`);
  }

  rmSync(tmpDir, { recursive: true, force: true });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
