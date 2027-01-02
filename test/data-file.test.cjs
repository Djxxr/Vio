'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dataFile } = require('../electron/lib/data-file.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-data-file-'));
const at = (name) => path.join(dir, name);
const text = (name) => fs.readFileSync(at(name), 'utf8');

// A new profile: nothing to move.
assert.equal(dataFile(dir, 'privacy.json'), at('privacy.json'));
assert.deepEqual(fs.readdirSync(dir), []);

// An old one: the file keeps its content and gets its plain name, once.
fs.writeFileSync(at('djxxr-bookmarks.json'), 'mine');
assert.equal(dataFile(dir, 'bookmarks.json'), at('bookmarks.json'));
assert.equal(text('bookmarks.json'), 'mine');
assert.deepEqual(fs.readdirSync(dir), ['bookmarks.json']);

// The newer file is never written over by an old one that turns up again.
fs.writeFileSync(at('djxxr-bookmarks.json'), 'old');
assert.equal(dataFile(dir, 'bookmarks.json'), at('bookmarks.json'));
assert.equal(text('bookmarks.json'), 'mine');

// Cannot be renamed now: used where it is, so nothing looks lost.
fs.writeFileSync(at('djxxr-permissions.json'), 'kept');
const { renameSync } = fs;
const { warn } = console;
fs.renameSync = () => {
  throw Object.assign(new Error('busy'), { code: 'EBUSY' });
};
console.warn = () => {};
assert.equal(dataFile(dir, 'permissions.json'), at('djxxr-permissions.json'));
Object.assign(fs, { renameSync });
Object.assign(console, { warn });
assert.equal(dataFile(dir, 'permissions.json'), at('permissions.json'));
assert.equal(text('permissions.json'), 'kept');

fs.rmSync(dir, { recursive: true, force: true });
console.log('data-file.test.cjs OK');
