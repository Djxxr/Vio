'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-shields-'));
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron'
    ? { app: { getPath: () => userData, commandLine: { appendSwitch() {} } } }
    : load.call(this, id, ...rest);
};
const privacy = require('../electron/privacy/privacy.cjs');
const { isLocalAddress } = require('../electron/privacy/local-network.cjs');
const { fingerprintNoise } = require('../electron/privacy/fingerprint-noise.cjs');

for (const url of [
  'http://localhost:3000/',
  'http://app.localhost/',
  'http://127.8.9.1/',
  'http://192.168.0.1/',
  'http://172.31.0.1/',
  'http://10.0.0.1/',
  'http://169.254.169.254/latest',
  'http://0.0.0.0/',
  'http://0x7f.1/',
  'http://2130706433/',
  'http://[::1]/',
  'http://[::ffff:192.168.1.1]/',
  'http://[fd00::1]/',
  'http://[fe80::1]/',
  'http://router/',
  'http://printer.local./',
])
  assert.equal(isLocalAddress(url), true, url);
for (const url of [
  'https://example.com/',
  'https://172.32.0.1/',
  'https://11.0.0.1/',
  'https://[2606:4700::1111]/',
  'https://localhost.example.com/',
])
  assert.equal(isLocalAddress(url), false, url);

const hooks = {};
const preloads = new Map();
let asked = [];
let answer = () => false;
privacy.attachToSession(
  {
    webRequest: {
      onBeforeSendHeaders: (_f, fn) => (hooks.send = fn),
      onHeadersReceived: (_f, fn) => (hooks.receive = fn),
    },
    setUserAgent() {},
    registerPreloadScript: (o) => preloads.set('id', o) && 'id',
    unregisterPreloadScript: (id) => preloads.delete(id),
  },
  {
    isTracker: (url) => /tracker/.test(url),
    askLocalNetwork: (_wc, origin) => asked.push(origin) && answer(),
  },
);
const passes = (url, page, more = {}) =>
  new Promise((resolve) => {
    const details = { url, resourceType: 'xhr', requestHeaders: {}, frame: { top: { url: page } }, ...more };
    hooks.send(details, (r) => resolve(!r.cancel));
  });
const cookieKept = (url, page, more = {}) => {
  let kept;
  const details = { url, resourceType: 'image', statusCode: 200, frame: { top: { url: page } }, ...more };
  hooks.receive({ ...details, responseHeaders: { 'set-cookie': ['a=1'] } }, (r) => {
    kept = 'set-cookie' in r.responseHeaders;
  });
  return kept;
};

(async () => {
  const shop = 'https://sklepik.pl/';
  assert.equal(await passes('http://127.0.0.1:5900/', shop), false);
  assert.equal(await passes('ws://192.168.1.1/', shop), false);
  assert.deepEqual(asked, ['https://sklepik.pl', 'https://sklepik.pl']);
  answer = () => Promise.resolve(true);
  assert.equal(await passes('http://127.0.0.1:5900/', shop), true, 'the user agreed');
  answer = () => Promise.reject(new Error('window closed'));
  assert.equal(await passes('http://127.0.0.1:5900/', shop), false, 'no answer means no');
  asked = [];
  assert.equal(await passes('https://cdn.pl/a.js', shop), true);
  assert.equal(await passes('http://localhost:3000/api', 'http://localhost:3000/'), true, 'own project');
  assert.equal(await passes('http://192.168.1.1/a', 'http://router.lan/'), true, 'the router panel');
  assert.equal(await passes('http://192.168.1.1/', shop, { resourceType: 'mainFrame' }), true, 'typed or clicked');
  assert.equal(
    await passes('http://127.0.0.1/', '', { requestHeaders: { Origin: 'https://sklepik.pl' } }),
    false,
    'a service worker',
  );
  privacy.setConfig({ localNetwork: 'block' });
  asked = [];
  assert.equal(await passes('http://127.0.0.1/', shop), false);
  assert.equal(asked.length, 0);
  privacy.setConfig({ localNetwork: 'off' });
  assert.equal(await passes('http://127.0.0.1/', shop), true);
  privacy.setConfig({ localNetwork: 'ask' });
  privacy.addException('sklepik.pl');
  assert.equal(await passes('http://127.0.0.1/', shop), true, 'shield off for this site');
  privacy.removeException('sklepik.pl');

  // A tracker named like a bank or a login page is still a tracker, and one passed through on the way
  // to a page leaves nothing behind.
  assert.equal(cookieKept('https://secure.tracker.com/p', shop), false);
  assert.equal(cookieKept('https://secure.payments.com/p', shop), true);
  const top = { resourceType: 'mainFrame', statusCode: 302 };
  assert.equal(cookieKept('https://go.tracker.com/r?to=x', shop, top), false);
  assert.equal(cookieKept('https://go.tracker.com/', shop, { ...top, statusCode: 200 }), true, 'a visit');
  assert.equal(cookieKept('https://login.pl/r', shop, top), true, 'an ordinary redirect');

  assert.equal(
    privacy.stripTrackingParams('https://sklepik.pl/a?id=5&ttclid=x&srsltid=y&utm_source=z'),
    'https://sklepik.pl/a?id=5',
  );

  // Fingerprint noise: off means no script at all; the same site gets the same one, other sites and
  // other sessions another.
  assert.equal(preloads.size, 0);
  const ses = {};
  assert.equal(privacy.pageNoise(ses, shop), '');
  privacy.setConfig({ fingerprint: true });
  assert.equal(preloads.size, 1);
  const code = privacy.pageNoise(ses, shop);
  new vm.Script(code);
  assert.equal(privacy.pageNoise(ses, 'https://www.sklepik.pl/x'), code);
  assert.notEqual(privacy.pageNoise(ses, 'https://other.pl/'), code);
  assert.notEqual(privacy.pageNoise({}, shop), code);
  assert.equal(privacy.pageNoise(ses, 'https://www.paypal.com/'), '');
  privacy.setConfig({ fingerprint: false });
  assert.equal(preloads.size, 0);

  function readBack(seed, fill) {
    class CanvasRenderingContext2D {
      getImageData() {
        return { width: 40, data: Uint8ClampedArray.from({ length: 6400 }, fill) };
      }
    }
    fingerprintNoise(seed, { CanvasRenderingContext2D, Uint8ClampedArray });
    return [...new CanvasRenderingContext2D().getImageData().data];
  }
  const picture = (_, i) => (i % 4 === 3 ? 255 : (i * 7) % 251);
  const plain = Array.from({ length: 6400 }, picture);
  assert.notDeepEqual(readBack(5, picture), plain);
  assert.deepEqual(readBack(5, picture), readBack(5, picture));
  assert.notDeepEqual(readBack(5, picture), readBack(6, picture));
  assert.ok(readBack(5, picture).every((v, i) => Math.abs(v - plain[i]) <= 1), 'nobody can see it');
  assert.ok(readBack(5, () => 255).every((v) => v === 255), 'a flat colour stays exact');

  fs.rmSync(userData, { recursive: true, force: true });
  console.log('shields.test.cjs OK');
})();
