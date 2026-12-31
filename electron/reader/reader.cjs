'use strict';

// Reading mode: finds out whether a page is an article, takes the article out of it and gives its pictures.
const fs = require('node:fs');
const path = require('node:path');

const WORLD = 1008;
const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_IMAGES = 400;

const kept = new Map();
function source(file) {
  if (!kept.has(file)) kept.set(file, fs.readFileSync(file, 'utf8'));
  return kept.get(file);
}
const readability = (name) => source(require.resolve(`@mozilla/readability/${name}`));

const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
/** The front page of a site has many beginnings of articles and no article. */
const mayBeArticle = (url) => /^https?:\/\/[^/]+\/[^?#]/i.test(url);

async function check(wc) {
  if (!mayBeArticle(wc.getURL())) return false;
  const code = `${readability('Readability-readerable.js')}
;isProbablyReaderable(document, { minScore: 40, minContentLength: 160 })`;
  return (await run(wc, code)) === true;
}

// Page -> addresses of the pictures of its article: nothing else is ever fetched for the window.
const pictures = new WeakMap();

function picturesOf(tree, into = new Set()) {
  for (const node of tree) {
    if (typeof node === 'string') continue;
    if (node.src && into.size < MAX_IMAGES) into.add(node.src);
    if (node.c) picturesOf(node.c, into);
  }
  return into;
}

async function article(wc) {
  if (!/^https?:/i.test(wc.getURL())) return null;
  const code = `${readability('Readability.js')}\n;${source(path.join(__dirname, 'article-script.js'))}`;
  const found = await run(wc, code);
  if (!found || !Array.isArray(found.body)) return null;
  pictures.set(wc, picturesOf(found.body));
  return found;
}

/** Through the session of the page: its cache, its blocking, and its Tor. */
async function image(wc, url) {
  if (!pictures.get(wc)?.has(url)) return null;
  const res = await wc.session.fetch(url, {
    cache: 'force-cache',
    credentials: 'omit',
    headers: { Referer: new URL(wc.getURL()).origin + '/' },
  });
  const type = String(res.headers.get('content-type') || '').split(';')[0];
  if (!res.ok || !/^image\//i.test(type)) return null;
  const bytes = await res.arrayBuffer();
  return bytes.byteLength <= MAX_IMAGE ? { type, bytes } : null;
}

module.exports = { check, article, image, picturesOf, mayBeArticle };
