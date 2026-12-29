'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

// The window mode decides whether a tab may have the sign-ins of the second account.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-second-'));
let mode = 'normal';
let opened = 0;
const load = Module._load;
Module._load = function patched(id, ...rest) {
  if (id === 'electron')
    return { app: { getPath: () => userData, isPackaged: false }, session: {} };
  if (id === '../lib/second-account.cjs')
    return { PARTITION: 'persist:second', open: () => (opened += 1) };
  if (id === '../windows/window-mode.cjs') return { getMetaForWebContents: () => ({ mode }) };
  if (id === '../passwords/autofill.cjs') return { registerAutofill() {} };
  if (id === '../privacy/ua-chrome.cjs')
    return { buildChromeUa: () => 'ua', buildMobileChromeUa: () => 'ua' };
  return load.call(this, id, ...rest);
};
const security = require('../electron/security/security.cjs');

function mayAttach(partition) {
  let listener;
  let refused = false;
  security.attachWebviewGuard({}, 'preload.cjs')({ on: (_name, fn) => (listener = fn) });
  listener(
    { preventDefault: () => (refused = true) },
    {},
    { src: 'https://a.example/', partition },
  );
  return !refused;
}

assert.equal(mayAttach('persist:second'), true);
assert.equal(opened, 1, 'protected before the first page');
for (mode of ['private', 'tor']) assert.equal(mayAttach('persist:second'), false, mode);
mode = 'normal';
for (const name of ['persist:second2', 'persist:third', 'persist:Second'])
  assert.equal(mayAttach(name), false, name);
assert.equal(opened, 1);
fs.rmSync(userData, { recursive: true, force: true });
console.log('second-account.test.cjs OK');
