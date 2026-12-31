'use strict';

// Tor ends with its last window or tab, never earlier, and the next one starts with an empty session.
const assert = require('node:assert/strict');
const { createTorUsers } = require('../electron/tor/tor-users.cjs');

const torSession = {};
const ui = (id) => ({ id });
let windows = [];
let guests = [];
const log = [];
let active = true;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tor = {
  status: () => ({ active, partition: active ? 'tor-1' : null }),
  start: async () => {
    log.push('start');
    active = true;
    return tor.status();
  },
  stop: async () => {
    log.push('stop…');
    await wait(20);
    active = false;
    log.push('stopped');
    return tor.status();
  },
};
const users = createTorUsers({
  tor,
  windowMode: { getWindowMeta: (w) => ({ mode: w.mode }) },
  electron: {
    BrowserWindow: { getAllWindows: () => windows },
    webContents: { getAllWebContents: () => guests },
    session: { fromPartition: (p) => (p === 'tor-1' ? torSession : {}) },
  },
});
const win = (mode, id) => ({ mode, webContents: ui(id), isDestroyed: () => false });
const tab = (host, session = torSession) => ({
  session,
  hostWebContents: host.webContents,
  getType: () => 'webview',
  isDestroyed: () => false,
});

(async () => {
  const ordinary = win('normal', 1);
  const first = win('tor', 2);
  windows = [ordinary, first];
  guests = [tab(ordinary, {}), tab(first)];

  const left = await users.leave(ordinary.webContents);
  assert.deepEqual([left.active, left.kept], [false, true], 'another window still uses Tor');
  await users.windowClosed();
  assert.deepEqual(log, []);

  windows = [ordinary];
  guests = [tab(ordinary)];
  await users.windowClosed();
  assert.deepEqual(log, [], 'a Tor tab of the ordinary window keeps it');

  guests = [tab(ordinary, {})];
  const closing = users.windowClosed();
  const next = users.start({});
  await Promise.all([closing, next]);
  assert.deepEqual(log, ['stop…', 'stopped', 'start'], 'a start waits until the old one is wiped');
  assert.equal(tor.status().active, true);

  log.length = 0;
  windows = [ordinary, first];
  await users.leave(first.webContents);
  assert.deepEqual(log, ['stop…', 'stopped'], 'the last one ends it');
  console.log('tor-users.test.cjs: ok');
})();
