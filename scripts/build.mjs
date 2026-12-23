// Production build: copy site/ → dist/, minify CSS and JS with esbuild,
// verify every local asset referenced from HTML, CSS, and reel data resolves,
// and print a small size report (raw + gzip).
//
// Usage: node scripts/build.mjs

import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { transform } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const srcDir = path.join(repoRoot, 'site');
const distDir = path.join(repoRoot, 'dist');
const dataFile = path.join(srcDir, 'assets', 'data', 'reels.js');
const spriteFile = path.join(srcDir, 'assets', 'img', 'icons.svg');

/**
 * Recursively list files under a directory (absolute paths).
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/**
 * @param {number} bytes
 * @returns {string}
 */
function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} kB`;
}

/**
 * @param {Buffer | string} content
 * @returns {number}
 */
function gzipSize(content) {
  return gzipSync(content, { level: 9 }).length;
}

/**
 * Resolve a local reference from an HTML or CSS file to a real file in dist.
 * Returns null for external, in-page, or template references.
 *
 * @param {string} ref
 * @param {string} fromFile
 * @returns {string | null}
 */
function resolveRef(ref, fromFile) {
  const value = ref.trim();
  if (!value) return null;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return null;
  if (value.includes('${')) return null;
  const clean = value.split(/[?#]/)[0];
  if (!clean) return null;
  return path.resolve(path.dirname(fromFile), decodeURIComponent(clean));
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function targetExists(target) {
  if (!existsSync(target)) return false;
  if (statSync(target).isDirectory()) return existsSync(path.join(target, 'index.html'));
  return true;
}

// ---------- 1. Copy ----------

rmSync(distDir, { recursive: true, force: true });
cpSync(srcDir, distDir, { recursive: true });
console.log('Copied site/ → dist/');

// ---------- 2. Minify CSS + JS ----------

const files = walk(distDir);
/** @type {{ label: string, raw: number, built: number, gzip: number, count: number }[]} */
const groups = [
  { label: 'css', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'js', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'html', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'media', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'images', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'fonts', raw: 0, built: 0, gzip: 0, count: 0 },
  { label: 'other', raw: 0, built: 0, gzip: 0, count: 0 },
];

/** @type {Record<string, typeof groups[number]>} */
const bucket = Object.fromEntries(groups.map((group) => [group.label, group]));

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  let data = readFileSync(file);
  const raw = data.length;

  if (ext === '.css') {
    const text = data.toString('utf8');
    const result = await transform(text, {
      loader: 'css',
      minify: true,
      target: ['chrome100', 'firefox100', 'safari15'],
    });
    data = Buffer.from(result.code, 'utf8');
    writeFileSync(file, data);
    const entry = bucket.css;
    entry.raw += raw;
    entry.built += data.length;
    entry.gzip += gzipSize(data);
    entry.count += 1;
  } else if (ext === '.js') {
    const text = data.toString('utf8');
    const result = await transform(text, {
      loader: 'js',
      minify: true,
      target: 'es2022',
      legalComments: 'none',
    });
    data = Buffer.from(result.code, 'utf8');
    writeFileSync(file, data);
    const entry = bucket.js;
    entry.raw += raw;
    entry.built += data.length;
    entry.gzip += gzipSize(data);
    entry.count += 1;
  } else {
    const label =
      ext === '.html'
        ? 'html'
        : ext === '.mp4' || ext === '.webm'
          ? 'media'
          : ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.ico'].includes(ext)
            ? 'images'
            : ['.woff2', '.woff', '.ttf'].includes(ext)
              ? 'fonts'
              : 'other';
    const entry = bucket[label];
    entry.raw += raw;
    entry.built += raw;
    entry.gzip += label === 'media' || label === 'fonts' || label === 'images' ? 0 : gzipSize(data);
    entry.count += 1;
  }
}

// ---------- 3. Verify referenced assets ----------

/** @type {string[]} */
const problems = [];
let refCount = 0;

const htmlRefPattern = /\b(?:href|src)\s*=\s*"([^"]+)"/g;
const cssRefPattern = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  const rel = path.relative(repoRoot, file);
  if (ext === '.html') {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(htmlRefPattern)) {
      const target = resolveRef(match[1], file);
      if (!target) continue;
      refCount += 1;
      if (target !== distDir && !target.startsWith(distDir + path.sep)) {
        problems.push(`${rel}: reference escapes dist/: ${match[1]}`);
      } else if (!targetExists(target)) {
        problems.push(`${rel}: missing ${match[1]}`);
      }
    }
  } else if (ext === '.css') {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(cssRefPattern)) {
      const target = resolveRef(match[2], file);
      if (!target) continue;
      refCount += 1;
      if (!targetExists(target)) problems.push(`${rel}: missing url(${match[2]})`);
    }
  }
}

// Data records → media files under site/assets/ (same relative base the app uses).
const dataUrl = pathToFileURL(dataFile).href;
const { REELS } = await import(dataUrl);
let dataRefs = 0;
for (const record of Array.isArray(REELS) ? REELS : []) {
  for (const key of /** @type {const} */ (['videoUrl', 'posterUrl'])) {
    const value = typeof record?.[key] === 'string' ? record[key].trim() : '';
    if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) continue;
    dataRefs += 1;
    const target = path.resolve(distDir, 'assets', value);
    if (!existsSync(target)) problems.push(`reels.js: ${record.id ?? '?'}.${key} → missing assets/${value}`);
  }
}

// Icon sprite: every symbol id used anywhere in dist must exist in icons.svg.
const sprite = existsSync(spriteFile) ? readFileSync(spriteFile, 'utf8') : '';
const definedSymbols = new Set([...sprite.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const usedSymbols = new Set();
const symbolPattern = /icons\.svg#([a-z0-9-]+)/gi;
for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  if (!['.html', '.css', '.js'].includes(ext)) continue;
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(symbolPattern)) usedSymbols.add(match[1]);
}
for (const name of usedSymbols) {
  if (!definedSymbols.has(name)) problems.push(`icons.svg: symbol "${name}" is used but not defined`);
}

// ---------- 4. Report ----------

const totalDist = files.reduce((sum, file) => sum + statSync(file).size, 0);
console.log('');
console.log('Size report (minified, gzip level 9):');
for (const group of groups) {
  if (group.count === 0) continue;
  const gzipPart = group.gzip > 0 ? `, gzip ${kb(group.gzip)}` : '';
  const rawPart = group.built !== group.raw ? ` (from ${kb(group.raw)})` : '';
  console.log(
    `  ${group.label.padEnd(7)} ${String(group.count).padStart(2)} file(s)  ${kb(group.built).padStart(9)}${rawPart}${gzipPart}`,
  );
}
console.log(`  total   ${String(files.length).padStart(2)} file(s)  ${kb(totalDist).padStart(9)}`);
console.log('');
console.log(`References checked: ${refCount} HTML/CSS refs, ${dataRefs} data refs, ${usedSymbols.size} icon symbols`);

if (problems.length > 0) {
  console.error('');
  console.error(`Build failed — ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  process.exit(1);
}

console.log('Build ok — dist/ is ready for `npm run preview` or any static host.');
