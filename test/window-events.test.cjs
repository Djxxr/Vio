'use strict';

// Listeners of a window must hear that it was closed: the private session, Tor and the saved
// session are cleaned up there.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { patchWindow, counts } = require('../electron/windows/window-events.cjs');

const win = new EventEmitter();
win.isDestroyed = () => false;
patchWindow(win);

const heard = [];
win.on('closed', () => heard.push('on'));
win.once('closed', () => heard.push('once'));
win.on('focus', () => heard.push('focus'));
win.emit('focus');
win.emit('closed');
assert.deepEqual(heard, ['focus', 'on', 'once']);

setImmediate(() => {
  assert.deepEqual(counts(win).events, {}, 'nothing is kept for a window that is gone');
  console.log('window-events.test.cjs: ok');
});
