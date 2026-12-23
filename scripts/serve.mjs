// Zero-dependency static server for local development and preview.
// Usage: node scripts/serve.mjs [rootDir] [port]
// Supports clean directory routes (/reels -> /reels/) and HTTP Range requests
// so video seeking works while testing the Reels player.

import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'site');
const port = Number(process.argv[3] ?? 5173);

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Resolve a URL pathname to a file inside root. Returns null when the
 * request escapes root or points at nothing.
 * @param {string} pathname
 * @returns {{ file: string, redirect?: string } | null}
 */
function resolveRequest(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded.replace(/^\/+/, '');
  const target = path.resolve(root, relative);
  if (target !== root && !target.startsWith(root + path.sep)) return null;

  if (existsSync(target)) {
    const stats = statSync(target);
    if (stats.isDirectory()) {
      if (!decoded.endsWith('/')) {
        return { file: target, redirect: `${pathname}/` };
      }
      const index = path.join(target, 'index.html');
      return existsSync(index) ? { file: index } : null;
    }
    return { file: target };
  }

  // Clean URL fallback: /reels -> reels/index.html, /about -> about.html
  if (!path.extname(decoded)) {
    const dirIndex = path.join(target, 'index.html');
    if (existsSync(dirIndex)) return { file: target, redirect: `${decoded}/` };
    const htmlFile = `${target}.html`;
    if (existsSync(htmlFile)) return { file: htmlFile };
  }
  return null;
}

// The site is fully same-origin (self-hosted fonts/images/media); the only
// inline script is the tiny theme bootstrap in each HTML head.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'self'";

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} file
 */
function sendFile(req, res, file) {
  const stats = statSync(file);
  const size = stats.size;
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] ?? 'application/octet-stream';
  const cacheable = ['.webm', '.mp4', '.jpg', '.jpeg', '.png', '.webp', '.woff2'].includes(ext);
  /** @type {Record<string, string>} */
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    // Media/posters/fonts are treated as immutable for a day so paging
    // back and forth does not re-hit the disk; code and pages revalidate.
    'Cache-Control': cacheable ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': CSP,
  };

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match && (match[1] !== '' || match[2] !== '')) {
      let start;
      let end;
      if (match[1] === '') {
        const suffix = Number(match[2]);
        start = Math.max(size - suffix, 0);
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
        res.writeHead(416, {
          'Content-Range': `bytes */${size}`,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': CSP,
        });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1),
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, { ...headers, 'Content-Length': String(size) });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end('Method not allowed');
    return;
  }

  /** @type {URL} */
  let url;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    res.writeHead(400, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end('Bad request');
    return;
  }

  const resolved = resolveRequest(url.pathname);
  if (!resolved) {
    res.writeHead(404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end('404 — Not found');
    return;
  }

  if (resolved.redirect) {
    res.writeHead(308, { Location: resolved.redirect + url.search });
    res.end();
    return;
  }

  try {
    sendFile(req, res, resolved.file);
  } catch (error) {
    res.writeHead(500, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end(`500 — ${error instanceof Error ? error.message : 'Server error'}`);
  }
});

server.on('error', (error) => {
  console.error(`Could not start the server: ${error.message}`);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root}`);
  console.log(`  http://localhost:${port}/`);
  console.log(`  http://localhost:${port}/reels/`);
});
