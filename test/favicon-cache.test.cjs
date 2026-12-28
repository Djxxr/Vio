'use strict';

/** Finding the icon of a site that was not visited yet. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-fav-'));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const ICO = Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0]), Buffer.alloc(20)]);
const pages = {};
const asked = [];
const fetch = async (url) => {
  asked.push(url);
  const p = pages[url];
  if (!p) return { ok: false, status: 404 };
  const body = Buffer.from(p.body);
  return { ok: true, arrayBuffer: async () => body };
};
/** Sessions used to read pages: null = the normal one. */
const readWith = [];
const request = ({ url, session = null }) => {
  asked.push(url);
  readWith.push(session);
  const req = new EventEmitter();
  const res = new EventEmitter();
  req.abort = () => {};
  req.end = () =>
    setImmediate(() => {
      const p = pages[url];
      if (!p) return req.emit('error', new Error('404'));
      if (p.url) req.emit('redirect', 302, 'GET', p.url);
      req.emit('response', res);
      res.emit('data', Buffer.from(p.body));
      res.emit('end');
    });
  return req;
};
const load = Module._load;
Module._load = (name, ...rest) =>
  name === 'electron' ? { app: { getPath: () => dir }, net: { fetch, request } } : load(name, ...rest);
const fav = require('../electron/favicon-cache.cjs');

(async () => {
  const html = `<link rel="stylesheet" href="/x.css"><link rel=icon href=/16.png sizes=16x16>
    <link rel="shortcut icon" sizes="192x192" href="https://cdn.a.pl/192.png?a=1&amp;b=2">
    <LINK REL='icon' TYPE='image/svg+xml' HREF='/i.svg'><link rel="mask-icon" href="/m.svg">`;
  assert.deepEqual(fav.iconLinks(html, 'https://a.pl/x/'), [
    'https://a.pl/i.svg',
    'https://cdn.a.pl/192.png?a=1&b=2',
    'https://a.pl/16.png',
  ]);
  assert.equal(fav.imageExt(PNG), '.png');
  assert.equal(fav.imageExt(ICO), '.ico');
  assert.equal(fav.imageExt(Buffer.from('<?xml version="1.0"?><svg xmlns="x"></svg>')), '.svg');
  assert.equal(fav.imageExt(Buffer.from('<!doctype html><html><svg></svg></html>')), null);

  pages['https://a.pl/'] = { body: html };
  pages['https://a.pl/i.svg'] = { body: '<!doctype html>not an image' };
  pages['https://cdn.a.pl/192.png?a=1&b=2'] = { body: PNG };
  const found = await fav.storeFromUrl('https://a.pl/', '');
  assert.ok(found.startsWith('data:image/png;base64,'), 'skips the broken one');
  assert.equal(fav.getCached('https://a.pl/other'), found, 'kept for the whole site');

  // Nobody signed in: the page sends to a login page with an icon of its own.
  pages['https://kal.b.pl/'] = { url: 'https://konto.b.pl/login', body: '<link rel=icon href=/g.png>' };
  pages['https://konto.b.pl/g.png'] = { body: PNG };
  pages['https://kal.b.pl/favicon.ico'] = { body: '<html>404</html>' };
  assert.equal(await fav.storeFromUrl('https://kal.b.pl/', ''), null);
  assert.ok(!asked.includes('https://konto.b.pl/g.png'));
  const before = asked.length;
  await fav.storeFromUrl('https://kal.b.pl/', '');
  assert.equal(asked.length, before, 'not searched again on every new tab');

  pages['https://c.pl/favicon.ico'] = { body: ICO };
  const files = fs.readdirSync(path.join(dir, 'favicon-cache')).length;
  const ses = { fetch };
  const priv = await fav.fetchWithoutStoring(ses, 'https://c.pl/', '');
  assert.equal(readWith.at(-1), ses, 'private: only through its own session');
  assert.ok(priv.startsWith('data:image/x-icon'));
  assert.equal(fs.readdirSync(path.join(dir, 'favicon-cache')).length, files, 'private: nothing on disk');
  assert.equal(await fav.storeFromUrl('http://abc.onion/', ''), null);
  console.log('favicon-cache.test.cjs OK');
})()
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
