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
    ? { app: { getPath: () => userData, on() {} }, dialog: {}, session: {}, webContents: {}, ipcMain: {} }
    : load.call(this, id, ...rest);
};
const security = require('../electron/security.cjs');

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

// Without a question: keeping the screen on is allowed, screen sharing is refused, and neither one is
// taken for something else.
const asked = [];
security.setPermissionAskHandler((req) => asked.push(req));
const request = (permission, details) =>
  new Promise((resolve) => {
    const page = { getURL: () => 'https://film.pl/', on() {}, once() {}, removeListener() {} };
    normal.request(page, permission, resolve, details);
    setTimeout(() => resolve('asked'), 50);
  });
(async () => {
  assert.equal(see(normal, 'screen-wake-lock', 'https://film.pl/'), true);
  assert.equal(await request('screen-wake-lock', {}), true);
  assert.equal(await request('media', { mediaTypes: [] }), false);
  assert.equal(asked.length, 0);
  assert.equal(await request('media', { mediaTypes: ['audio'] }), 'asked');
  assert.equal(asked[0].permission, 'microphone');

  fs.rmSync(userData, { recursive: true, force: true });
  console.log('permissions.test.cjs OK');
  process.exit(0);
})();
