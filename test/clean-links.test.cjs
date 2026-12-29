'use strict';

// Changing an address on the way must not lose a form or pass a page off as the visitor.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCleanLinks } = require('../electron/privacy/clean-links.cjs');
const hub = require('../electron/lib/web-request-hub.cjs');

let time = 1000;
const links = createCleanLinks({ now: () => time });
const get = (url, more) => ({
  webContentsId: 7,
  resourceType: 'mainFrame',
  method: 'GET',
  url,
  ...more,
});
const onlyGet = (method) => (method === 'GET' ? 'https://a.pl/?b=1' : '');
const from = 'https://a.pl/?b=1&utm_source=x#top';

let moved = '';
links.expect(7, from, onlyGet, (to) => (moved = to));
assert.equal(links.target(get('https://a.pl/?b=1&utm_source=x', { resourceType: 'script' })), '');
assert.equal(links.target(get('https://a.pl/?b=1&utm_source=x', { webContentsId: 8 })), '');
assert.equal(links.target(get('https://a.pl/?b=1&utm_source=x')), 'https://a.pl/?b=1');
assert.equal(moved, 'https://a.pl/?b=1');
assert.equal(links.target(get('https://a.pl/?b=1&utm_source=x')), '', 'once only');

links.expect(7, from, onlyGet);
assert.equal(
  links.target(get('https://a.pl/?b=1&utm_source=x', { method: 'POST' })),
  '',
  'a form goes as it is',
);
links.expect(7, from, onlyGet);
assert.equal(links.target(get('https://other.pl/')), '', 'another address');
links.expect(7, from, onlyGet);
time += 60_000;
assert.equal(links.target(get('https://a.pl/?b=1&utm_source=x')), '', 'too late');

const guest = fs.readFileSync(path.join(__dirname, '../electron/windows/wire-guest.cjs'), 'utf8');
const navigate = guest.slice(
  guest.indexOf("on('will-navigate'"),
  guest.indexOf("on('did-fail-load'"),
);
assert.ok(
  !/preventDefault|loadURL/.test(navigate),
  'a page on its way is not stopped and opened again',
);

// One place for everybody who asks about requests before they leave.
const calls = [];
const ses = { webRequest: { onBeforeRequest: (a, b) => calls.push(a && { filter: a, fn: b }) } };
const ask = (details) => new Promise((r) => calls.at(-1).fn(details, r));
(async () => {
  hub.onBeforeRequest(ses, 'links', { urls: ['https://*/*'], types: ['mainFrame'] }, (d, cb) =>
    cb(d.url.includes('move') ? { redirectURL: 'https://b.pl/' } : {}),
  );
  assert.deepEqual(calls.at(-1).filter, { urls: ['https://*/*'], types: ['mainFrame'] });
  hub.onBeforeRequest(ses, 'ads', { urls: ['<all_urls>'] }, (d, cb) =>
    cb({ cancel: d.url.includes('ad') }),
  );
  assert.deepEqual(calls.at(-1).filter, { urls: ['<all_urls>'] });
  assert.deepEqual(await ask(get('https://a.pl/move')), { redirectURL: 'https://b.pl/' });
  assert.deepEqual(await ask(get('https://a.pl/ad', { resourceType: 'script' })), { cancel: true });
  assert.deepEqual(await ask(get('https://a.pl/move', { resourceType: 'image' })), {});
  hub.onBeforeRequest(ses, 'ads', null);
  assert.deepEqual(calls.at(-1).filter.types, ['mainFrame'], 'the others stay');
  hub.onBeforeRequest(ses, 'links', null);
  assert.equal(calls.at(-1), null);
  console.log('clean-links.test.cjs: ok');
})();
