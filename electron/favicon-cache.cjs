'use strict';

/** Local favicon cache — no third-party CDN. Returns data: URLs (CSP-safe). */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, net } = require('electron');

function dir() {
  return path.join(app.getPath('userData'), 'favicon-cache');
}

function keyFor(pageUrl) {
  let host = 'unknown';
  try {
    host = new URL(pageUrl).hostname.toLowerCase();
  } catch {
    /* */
  }
  return crypto.createHash('sha1').update(host).digest('hex');
}

function metaPath(key) {
  return path.join(dir(), `${key}.json`);
}

function filePath(key, ext) {
  return path.join(dir(), `${key}${ext}`);
}

function mimeForExt(ext) {
  if (ext === '.png') return 'image/png';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  return 'image/x-icon';
}

function toDataUrl(file, ext) {
  const buf = fs.readFileSync(file);
  return `data:${mimeForExt(ext)};base64,${buf.toString('base64')}`;
}

function getCached(pageUrl) {
  try {
    const key = keyFor(pageUrl);
    const meta = JSON.parse(fs.readFileSync(metaPath(key), 'utf8'));
    if (!meta.file) return null;
    if (Date.now() - (meta.at || 0) > 30 * 24 * 60 * 60 * 1000) return null;
    if (String(meta.file).startsWith('data:')) return meta.file;
    if (!fs.existsSync(meta.file)) return null;
    const ext = path.extname(meta.file).toLowerCase() || '.ico';
    return toDataUrl(meta.file, ext);
  } catch {
    return null;
  }
}

const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 8000;
/** Hosts whose icon could not be found, so a new tab does not search again every time. */
const RETRY_MS = 60 * 60 * 1000;
/** @type {Map<string, number>} */
const notFound = new Map();

/** Sites that answer with a sign-in page of another address when nobody is signed in. */
const KNOWN_ICONS = {
  'calendar.google.com': [
    'https://calendar.google.com/googlecalendar/images/favicons_2020q4/calendar_31.ico',
    'https://ssl.gstatic.com/calendar/images/dynamiclogo_2020q4/calendar_31_2x.png',
  ],
};

/** Type by content: many sites answer /favicon.ico with a web page and status 200. */
function imageExt(buf) {
  const head = buf.subarray(0, 12);
  if (head.subarray(1, 4).toString() === 'PNG') return '.png';
  if (head.readUInt32BE(0) === 0x00000100) return '.ico';
  if (head.subarray(0, 3).toString() === 'GIF') return '.gif';
  if (head[0] === 0xff && head[1] === 0xd8) return '.jpg';
  if (head.subarray(8, 12).toString() === 'WEBP') return '.webp';
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(
    buf.subarray(0, 1024).toString('utf8'),
  )
    ? '.svg'
    : null;
}

/** @returns {Promise<{ buf: Buffer, ext: string, src: string } | null>} */
async function fetchImage(fetchFn, url) {
  if (!/^https?:/i.test(url)) return null;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 12 || buf.length > MAX_BYTES) return null;
    const ext = imageExt(buf);
    return ext ? { buf, ext, src: url } : null;
  } catch {
    return null;
  }
}

/** Icon addresses from <link rel="icon">, best first: vector, then the largest. */
function iconLinks(html, baseUrl) {
  const found = [];
  for (const [tag] of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const attr = (name) => {
      const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
      return m ? (m[2] ?? m[3] ?? m[4]).replace(/&amp;/g, '&') : '';
    };
    if (!attr('rel').toLowerCase().split(/\s+/).includes('icon') || !attr('href')) continue;
    try {
      const url = new URL(attr('href'), baseUrl).href;
      const svg = /svg/i.test(attr('type')) || /\.svg(\?|$)/i.test(url);
      found.push({ url, size: svg ? 1e6 : parseInt(attr('sizes'), 10) || 0 });
    } catch {
      /* broken address */
    }
  }
  return found.sort((a, b) => b.size - a.size).map((f) => f.url);
}

const bareHost = (url) => new URL(url).hostname.toLowerCase().replace(/^www\./, '');

/**
 * HTML of a page and the address it ended up at. Not `fetch`: Electron leaves `response.url`
 * empty there, so a redirect to a sign-in page would go unnoticed. Sends no cookies.
 * @returns {Promise<{ html: string, url: string } | null>}
 */
function readPage(ses, pageUrl) {
  return new Promise((resolve) => {
    let url = pageUrl;
    const chunks = [];
    let size = 0;
    const req = net.request({ url: pageUrl, ...(ses ? { session: ses } : {}) });
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    const done = () => finish({ html: Buffer.concat(chunks).toString('utf8'), url });
    const timer = setTimeout(() => {
      req.abort();
      finish(null);
    }, TIMEOUT_MS);
    req.on('redirect', (_status, _method, next) => {
      url = next;
    });
    req.on('error', () => finish(null));
    req.on('response', (res) => {
      res.on('error', () => finish(null));
      res.on('end', done);
      res.on('data', (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        // The icon links are in <head>.
        if (size > MAX_BYTES) {
          done();
          req.abort();
        }
      });
    });
    req.end();
  });
}

/** Looks for the icon of a site that was not visited yet (shortcuts, side apps). */
async function findIcon(ses, fetchFn, pageUrl) {
  const host = bareHost(pageUrl);
  if (Date.now() - (notFound.get(host) || 0) < RETRY_MS) return null;
  const page = await readPage(ses, pageUrl);
  // A sign-in or consent page has its own icon, not the icon of this site.
  const links = page && bareHost(page.url) === host ? iconLinks(page.html, page.url) : [];
  const candidates = [
    ...(KNOWN_ICONS[host] || []),
    ...links.slice(0, 3),
    `${new URL(pageUrl).origin}/favicon.ico`,
  ];
  for (const url of candidates) {
    const image = await fetchImage(fetchFn, url);
    if (image) return image;
  }
  notFound.set(host, Date.now());
  return null;
}

/** Without an icon address the site is searched for one. `ses`: null = the normal session. */
function loadIcon(ses, pageUrl, faviconUrl) {
  const fetchFn = (url, init) => (ses || net).fetch(url, init);
  if (faviconUrl) return fetchImage(fetchFn, faviconUrl);
  return /^https?:/i.test(pageUrl) ? findIcon(ses, fetchFn, pageUrl) : null;
}

const dataUrl = (image) => `data:${mimeForExt(image.ext)};base64,${image.buf.toString('base64')}`;

/**
 * Favicon for a private window: fetched with that window's own in-memory session and
 * returned as a data: URL. Nothing is written to disk.
 * @param {import('electron').Session} ses
 */
async function fetchWithoutStoring(ses, pageUrl, faviconUrl) {
  if (!ses) return null;
  if (String(faviconUrl).startsWith('data:')) return faviconUrl;
  const image = await loadIcon(ses, pageUrl, faviconUrl);
  return image && dataUrl(image);
}

async function storeFromUrl(pageUrl, faviconUrl) {
  // Never persist favicons for onion / Tor destinations
  if (/\.onion\b/i.test(String(pageUrl || '')) || /\.onion\b/i.test(String(faviconUrl || ''))) {
    return null;
  }
  const key = keyFor(pageUrl);
  const write = (meta) => {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(metaPath(key), JSON.stringify({ at: Date.now(), ...meta }));
  };
  if (faviconUrl.startsWith('data:')) {
    write({ file: faviconUrl, src: 'data' });
    return faviconUrl;
  }
  const image = await loadIcon(null, pageUrl, faviconUrl);
  if (!image) return null;
  try {
    const dest = filePath(key, image.ext);
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(dest, image.buf);
    write({ file: dest, src: image.src });
  } catch {
    /* shown now, not kept */
  }
  return dataUrl(image);
}

module.exports = { getCached, storeFromUrl, fetchWithoutStoring, iconLinks, imageExt, dir };
