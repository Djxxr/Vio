'use strict';

// Pages must not reach autofill, and Tor tabs must not get it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const preload = read('electron/passwords/autofill-preload.cjs');
for (const [name, src] of Object.entries({ preload, webview: read('electron/windows/webview-preload.cjs') })) {
  assert.doesNotMatch(src, /contextBridge|exposeInMainWorld/, `${name}: nothing for page scripts`);
}
assert.doesNotMatch(preload, /createElement|appendChild|innerHTML|postMessage|dispatchEvent\(new CustomEvent/, 'nothing drawn in or sent to the page');
assert.match(preload, /window === window\.top && location\.protocol === 'https:'/, 'top frame, https only');
assert.match(preload, /msg\.origin !== location\.origin/, 'a password for the previous page is dropped');

const registered = [];
const sessions = new Map();
const electronMock = {
  session: {
    fromPartition: (p) => {
      if (!sessions.has(p)) sessions.set(p, { registerPreloadScript: (s) => registered.push([p, s.id]) });
      return sessions.get(p);
    },
  },
};
const load = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? electronMock : load(request, ...rest));
const { registerAutofill } = require('../electron/passwords/autofill.cjs');
const priv = 'private-0123abcd-4567';
for (const p of ['persist:main', priv, 'persist:main', 'tor-0123abcd-4567', 'persist:side', 'persist:side-x', '', undefined]) {
  registerAutofill(p);
}
assert.deepEqual(registered, [['persist:main', 'vio-autofill'], [priv, 'vio-autofill']]);
console.log('autofill.test.cjs OK');
