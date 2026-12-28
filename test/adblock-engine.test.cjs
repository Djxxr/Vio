'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

// After an update the engine saved by the older Vio may no longer load. The bundled one has to take over
// at once, and it has to match the library in package.json (rebuild it after updating the library).
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-engine-'));
const cache = path.join(userData, 'adblock-lists');
fs.mkdirSync(cache);
fs.writeFileSync(path.join(cache, 'engine.bin'), Buffer.from([0, 0, 3, 1, 9, 9]));
fs.copyFileSync(
  path.join(__dirname, '..', 'resources', 'adblock-engine.rules.json'),
  path.join(cache, 'engine.rules.json'),
);
const electron = {
  app: { getPath: () => userData },
  ipcMain: { handle() {}, removeHandler() {} },
  webContents: { fromId: () => null },
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? electron : load.call(this, id, ...rest);
};

const r = require('../electron/adblock/adblock-plus.cjs').loadCachedEngineSync();
assert.equal(r.ok, true, r.error);
assert.equal(r.fromBundle, true);
fs.rmSync(userData, { recursive: true, force: true });
console.log('adblock-engine.test.cjs OK');
process.exit(0);
