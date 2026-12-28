'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-perm-'));
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron'
    ? {
        app: { getPath: () => userData, on() {} },
        dialog: {},
        session: {},
        webContents: {},
        ipcMain: {},
      }
    : load.call(this, id, ...rest);
};
const security = require('../electron/security/security.cjs');

function fakeSession(persistent) {
  const ses = {
    on() {},
    isPersistent: () => persistent,
    setPermissionRequestHandler: (fn) => (ses.request = fn),
    setPermissionCheckHandler: (fn) => (ses.check = fn),
  };
  security.attachPermissionHandlers(ses);
  return ses;
}
const normal = fakeSession(true);
const temporary = fakeSession(false);
const see = (ses, permission, origin) => ses.check(null, permission, origin, {});

security.setSitePermission(normal, 'https://chat.pl', 'notifications', true);
security.setSitePermission(normal, 'https://chat.pl', 'geolocation', false);
assert.equal(see(normal, 'notifications', 'https://chat.pl/'), true, 'Electron adds a slash');
assert.equal(see(normal, 'geolocation', 'https://chat.pl/'), false);
assert.equal(see(normal, 'notifications', 'https://other.pl/'), false);
assert.equal(see(normal, 'notifications', 'http://chat.pl/'), false);
assert.equal(see(normal, 'notifications', ''), false);

security.setSitePermission(temporary, 'https://secret.pl', 'camera', true);
assert.equal(see(normal, 'video', 'https://secret.pl/'), false, 'stays in the private window');

// Without a question: keeping the screen on is allowed, and it is not taken for
// screen sharing.
const asked = [];
security.setPermissionAskHandler((req) => asked.push(req));
const request = (permission, details, url = 'https://film.pl/') =>
  new Promise((resolve) => {
    const page = { getURL: () => url, on() {}, once() {}, removeListener() {} };
    normal.request(page, permission, resolve, details);
    setTimeout(() => resolve('asked'), 50);
  });
(async () => {
  assert.equal(see(normal, 'screen-wake-lock', 'https://film.pl/'), true);
  assert.equal(await request('screen-wake-lock', {}), true);
  assert.equal(asked.length, 0);
  assert.equal(await request('media', { mediaTypes: ['audio'] }), 'asked');
  assert.equal(asked[0].permission, 'microphone');

  // The screen never goes through a stored "yes", whichever way the engine reports it.
  security.setSitePermission(normal, 'https://film.pl', 'display-capture', true);
  assert.equal(await request('display-capture', { mediaTypes: ['video'] }), false);
  assert.equal(await request('media', { mediaTypes: [] }), false);
  assert.equal(see(normal, 'display-capture', 'https://film.pl/'), false);

  // An extension gets its own things without a question, the microphone and the screen only with one.
  const extension = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html';
  assert.equal(await request('storage-access', {}, extension), true);
  assert.equal(await request('media', { mediaTypes: ['audio'] }, extension), 'asked');
  assert.equal(await request('display-capture', { mediaTypes: ['video'] }, extension), false);

  fs.rmSync(userData, { recursive: true, force: true });
  console.log('permissions.test.cjs OK');
  process.exit(0);
})();
