'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');

const asked = [];
let answer = 1;
const load = Module._load;
Module._load = function patched(id, ...rest) {
  if (id !== 'electron') return load.call(this, id, ...rest);
  return {
    app: { getPath: () => '/tmp', on() {}, getPreferredSystemLanguages: () => ['en'] },
    dialog: {
      showMessageBox: async (_win, box) => {
        asked.push(box.detail);
        return { response: answer };
      },
      showMessageBoxSync: () => answer,
    },
    BrowserWindow: { getAllWindows: () => [], fromWebContents: () => win },
    webContents: { getAllWebContents: () => [] },
    session: {},
    ipcMain: {},
  };
};
const unsaved = require('../electron/windows/unsaved.cjs');
const { attachGestureTracker } = require('../electron/security/popups.cjs');

const win = { isDestroyed: () => false, isVisible: () => true };
function page(reply, { touched = true } = {}) {
  const on = {};
  const wc = {
    on: (name, fn) => (on[name] ??= []).push(fn),
    emit: (name, ...args) => (on[name] || []).forEach((fn) => fn(...args)),
    isDestroyed: () => false,
    isCrashed: () => false,
    getURL: () => 'https://notes.example/a',
    mainFrame: { framesInSubtree: [{ url: 'https://notes.example/a', executeJavaScript: reply }] },
  };
  attachGestureTracker(wc);
  unsaved.attach(wc);
  if (touched) wc.emit('before-input-event', {}, { type: 'keyDown' });
  return wc;
}
const dirty = async () => true;

(async () => {
  assert.equal(await unsaved.mayClose([page(async () => false)], win), true);
  assert.equal(await unsaved.mayClose([page(dirty, { touched: false })], win), true);
  assert.equal(asked.length, 0, 'nobody is asked without a reason');

  assert.equal(await unsaved.mayClose([page(dirty)], win), false, 'stay');
  assert.match(asked[0], /notes\.example/);
  answer = 0;
  assert.equal(await unsaved.mayClose([page(dirty), page(dirty)], win), true);
  assert.equal(asked.length, 2, 'one question for many tabs');

  const started = Date.now();
  assert.equal(await unsaved.mayClose([page(() => new Promise(() => {}))], win), true);
  assert.ok(Date.now() - started < 1500, 'a hung page can be closed');

  for (const [response, leaves] of [
    [0, true],
    [1, false],
  ]) {
    answer = response;
    let left = false;
    page(dirty).emit('will-prevent-unload', { preventDefault: () => (left = true) });
    assert.equal(left, leaves);
  }
  console.log('unsaved.test.cjs OK');
})();
