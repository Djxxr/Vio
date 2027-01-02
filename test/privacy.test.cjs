'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-privacy-'));
const store = path.join(userData, 'privacy.json');
fs.writeFileSync(store, JSON.stringify({ siteExceptions: ['com.pl', 'bank.pl'] }));
const nativeTheme = { shouldUseDarkColors: true };
const told = {};
const resolver = [];
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron'
    ? {
        app: {
          getPath: () => userData,
          commandLine: { appendSwitch() {} },
          on: (name, fn) => (told[name] = fn),
          configureHostResolver: (to) => resolver.push(to.secureDnsMode),
        },
        nativeTheme,
      }
    : load.call(this, id, ...rest);
};
const privacy = require('../electron/privacy/privacy.cjs');
const { siteOf, isPublicSuffix } = require('../electron/lib/site.cjs');

assert.equal(siteOf('https://www.sklep.com.pl/x'), 'sklep.com.pl');
assert.equal(siteOf('a.b.onet.pl'), 'onet.pl');
assert.equal(siteOf('localhost'), 'localhost');
assert.equal(siteOf('192.168.0.1'), '192.168.0.1');
assert.equal(isPublicSuffix('com.pl'), true);
assert.equal(isPublicSuffix('localhost'), false);
assert.equal(isPublicSuffix('onet.pl'), false);

const hooks = {};
privacy.attachToSession(
  {
    webRequest: {
      onBeforeSendHeaders: (_f, fn) => (hooks.send = fn),
      onHeadersReceived: (_f, fn) => (hooks.receive = fn),
    },
    setUserAgent() {},
  },
  { isTracker: (url, page) => url.includes('tracker') && page.startsWith('http') },
);
assert.deepEqual(
  privacy.getConfig().siteExceptions,
  ['bank.pl'],
  'the old com.pl entry is dropped',
);

privacy.addException('https://www.sklep.com.pl/koszyk');
assert.equal(privacy.isException('https://m.sklep.com.pl/'), true);
assert.equal(privacy.isException('https://inny.com.pl/'), false);
privacy.addException('com.pl');
assert.equal(privacy.isException('https://inny.com.pl/'), false);
privacy.removeException('m.sklep.com.pl');
assert.equal(privacy.isException('https://sklep.com.pl/'), false);

function cookies(url, page, extra = {}) {
  const base = { url, resourceType: 'image', frame: { top: { url: page } }, ...extra };
  let sent;
  let stored;
  hooks.send(
    { ...base, requestHeaders: { Cookie: 'a=1' } },
    (r) => (sent = 'Cookie' in r.requestHeaders),
  );
  hooks.receive({ ...base, responseHeaders: { 'Set-Cookie': ['a=1'] } }, (r) => {
    stored = 'Set-Cookie' in r.responseHeaders;
  });
  assert.equal(sent, stored, 'the same rule both ways');
  return sent;
}
const PAGE = 'https://news.com.pl/';
privacy.setConfig({ thirdPartyCookies: 'trackers' });
assert.equal(cookies('https://tracker.example/p', PAGE), false, 'no referrer is no way around');
assert.equal(cookies('https://cdn.example/p', PAGE), true);
assert.equal(cookies('https://img.news.com.pl/p', PAGE), true, 'same site');
assert.equal(
  cookies('https://tracker.com.pl/p', PAGE),
  false,
  'other .com.pl site is a third party',
);
assert.equal(cookies('https://tracker.example/', PAGE, { resourceType: 'mainFrame' }), true);
privacy.setConfig({ thirdPartyCookies: 'all' });
assert.equal(cookies('https://cdn.example/p', PAGE), false);
assert.equal(cookies('https://accounts.google.com/x', PAGE), true, 'sign-in keeps working');
privacy.addException(PAGE);
assert.equal(cookies('https://cdn.example/p', PAGE), true, 'protection off for the page');
privacy.removeException(PAGE);
privacy.setConfig({ thirdPartyCookies: 'allow' });
assert.equal(cookies('https://tracker.example/p', PAGE), true);

fs.rmSync(userData, { recursive: true, force: true });
// Only Google's own pages hear about the dark mode, and only when a page itself is opened.
const scheme = (url, resourceType = 'mainFrame') => {
  let sent;
  hooks.send({ url, resourceType, requestHeaders: {} }, (r) => (sent = r.requestHeaders));
  return sent['sec-ch-prefers-color-scheme'];
};
privacy.setConfig({ enabled: true, chromeUa: true });
assert.equal(scheme('https://www.google.com/search?q=x'), 'dark');
assert.equal(scheme('https://www.google.co.uk/'), 'dark');
for (const other of [
  'https://accounts.google.com/',
  'https://google.com.evil.example/',
  'https://a.example/',
])
  assert.equal(scheme(other), undefined, other);
assert.equal(scheme('https://www.google.com/x.js', 'script'), undefined);
nativeTheme.shouldUseDarkColors = false;
assert.equal(scheme('https://www.google.com/search?q=x'), undefined);

// Cleaning at the end asks for everything and names only what stays: storage without a cookie counts too.
(async () => {
  let asked = null;
  const ses = {
    cookies: { get: async () => [{ domain: '.poczta.keep.example' }, { domain: 'other.example' }] },
    extensions: { getAllExtensions: () => [{ id: 'abc' }] },
    clearData: async (options) => (asked = options),
  };
  privacy.setConfig({ clearOnQuit: false });
  await privacy.clearOnQuitIfNeeded(ses);
  assert.equal(asked, null);
  privacy.setConfig({ clearOnQuit: true, clearOnQuitKeep: ['keep.example'] });
  await privacy.clearOnQuitIfNeeded(ses, [
    'https://app.keep.example/x',
    'https://notkeep.example/',
    'nonsense',
  ]);
  assert.equal(asked.origins, undefined);
  for (const type of ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'cache'])
    assert.ok(asked.dataTypes.includes(type), type);
  assert.deepEqual(asked.excludeOrigins.filter((o) => !o.startsWith('http:')).sort(), [
    'chrome-extension://abc',
    'https://app.keep.example',
    'https://keep.example',
    'https://poczta.keep.example',
    'https://www.keep.example',
  ]);

  // A new network process starts without encrypted DNS, so it is told of it again.
  privacy.applyDoh('quad9');
  assert.deepEqual(resolver, ['secure']);
  told['child-process-gone']({}, { serviceName: 'audio.mojom.AudioService' });
  told['child-process-gone']({}, { serviceName: 'network.mojom.NetworkService' });
  await new Promise((done) => setTimeout(done, 1700));
  assert.ok(resolver.length > 2 && resolver.every((mode) => mode === 'secure'));
  console.log('privacy.test.cjs OK');
})();
