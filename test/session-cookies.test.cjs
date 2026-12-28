'use strict';

const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

// A sign-in that lasts until the browser is closed comes back with the tabs of the last session.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-cookies-'));
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(Buffer.from(s).toString('hex')),
  decryptString: (b) => Buffer.from(b.toString(), 'hex').toString(),
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? { app: { getPath: () => userData }, safeStorage } : load.call(this, id, ...rest);
};
const store = require('../electron/data/session-cookies.cjs');
const file = path.join(userData, 'session-cookies.bin');

const cookies = Object.assign(new EventEmitter(), {
  set: async (c) => void cookies.added.push(c),
  added: [],
  get: async () => [
    { name: 'xs', value: 'secret', domain: '.chat.pl', path: '/', secure: true, httpOnly: true, session: true },
    { name: 'own', value: '1', domain: 'chat.pl', hostOnly: true, path: '/a', secure: false, session: true },
    { name: 'kept', value: '2', domain: 'chat.pl', path: '/', session: false },
  ],
});

(async () => {
  await store.restore({ cookies });
  assert.equal(cookies.added.length, 0, 'nothing saved yet');
  await store.save();
  assert.equal(fs.existsSync(file), false, 'not before the setting is known');
  store.setEnabled(true);
  await store.save();
  assert.equal(fs.readFileSync(file).includes('secret'), false);

  await store.restore({ cookies });
  assert.deepEqual(
    cookies.added.map((c) => [c.name, c.url, c.domain]),
    [
      ['xs', 'https://chat.pl/', '.chat.pl'],
      ['own', 'http://chat.pl/a', undefined],
    ],
    'the lasting ones are in the cookie database already',
  );
  assert.ok(cookies.added.every((c) => !('expirationDate' in c)));

  store.setEnabled(false);
  assert.equal(fs.existsSync(file), false, 'turned off: nothing stays on the disk');
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('session-cookies.test.cjs OK');
  process.exit(0);
})();
