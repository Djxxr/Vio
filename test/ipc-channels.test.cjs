'use strict';

/** Every channel preload.cjs uses must exist in electron/ipc/channels.cjs. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const channels = require('../electron/ipc/channels.cjs');
const preload = fs.readFileSync(path.join(root, 'electron/preload.cjs'), 'utf8');

const known = new Set(Object.values(channels));
const used = [...preload.matchAll(/'(shell:[^']+)'/g)].map((m) => m[1]);
const missing = [...new Set(used)].filter((ch) => !known.has(ch));
assert.deepEqual(missing, [], 'preload.cjs uses channels missing from channels.cjs');

console.log(`ipc-channels.test.cjs OK (${known.size} channels)`);
