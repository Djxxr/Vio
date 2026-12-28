'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLaunchArgs } = require('../electron/system/launch-args.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-args-'));
const page = path.join(dir, 'moja strona.html');
fs.writeFileSync(page, '<h1>x</h1>');
fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
const read = (...a) => readLaunchArgs(['vio', ...a], dir);

assert.deepEqual(read(), { url: '', window: '' });
assert.equal(read('--flag', 'https://a.pl/x').url, 'https://a.pl/x');
assert.equal(read(page).url, pathToFileURL(page).href);
assert.equal(read('moja strona.html').url, pathToFileURL(page).href);
assert.equal(read(pathToFileURL(page).href).url, pathToFileURL(page).href);
for (const bad of ['notes.txt', 'missing.html', 'javascript:alert(1)//.html', '--x=a.html', dir])
  assert.equal(read(bad).url, '', bad);
assert.equal(read('--private-window').window, 'private');
assert.equal(read('--new-window').window, 'normal');
fs.rmSync(dir, { recursive: true, force: true });
console.log('launch-args.test.cjs OK');
