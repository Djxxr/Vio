'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isFirstStartAfterUpdate: first, whenOver } = require('../electron/splash/splash.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-splash-'));
assert.equal(first(dir, '0.4.2'), false, 'a new profile');
assert.equal(first(dir, '0.4.2'), false);
assert.equal(first(dir, '0.4.3'), true, 'an update');
assert.equal(first(dir, '0.4.3'), false, 'only once');
fs.rmSync(path.join(dir, 'last-version'));
fs.writeFileSync(path.join(dir, 'session.json'), '{}');
assert.equal(first(dir, '0.4.3'), true, 'from a version that did not write it');
fs.rmSync(dir, { recursive: true });

let shown = 0;
whenOver(() => shown++);
assert.equal(shown, 1, 'an ordinary start does not wait');
console.log('splash.test.cjs OK');
