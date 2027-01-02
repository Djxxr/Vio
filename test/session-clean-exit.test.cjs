'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const session = require('../electron/data/session.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-session-'));
session._setRootForTests(tmp);

session.markDirtyOnBoot();
session.saveSnapshot({
  tabs: [{ id: 'a', url: 'about:home', title: 'Home', pinned: false, index: 0 }],
  activeId: 'a',
});
session.flushSync();

let raw = JSON.parse(fs.readFileSync(path.join(tmp, 'session.json'), 'utf8'));
assert.equal(raw.dirtyExit, true, 'in-session dirtyExit must be true');

session.markCleanExit();
raw = JSON.parse(fs.readFileSync(path.join(tmp, 'session.json'), 'utf8'));
assert.equal(raw.dirtyExit, false, 'clean exit must clear dirtyExit');

// Late save after clean exit must not resurrect dirtyExit
session.saveSnapshot({
  window: { width: 800, height: 600, isMaximized: false },
});
raw = JSON.parse(fs.readFileSync(path.join(tmp, 'session.json'), 'utf8'));
assert.equal(raw.dirtyExit, false, 'post-clean saveSnapshot must keep dirtyExit false');

// A second window, then the power goes: its tabs are found among the closed windows, once.
{
  session._setRootForTests(null);
  session._setRootForTests(tmp);
  session.saveSnapshot({ tabs: [{ id: 'a', url: 'https://a.example/' }], activeId: 'a' });
  const page = (url) => ({ tabs: [{ id: url, url }, { id: 'h', url: 'about:home' }] });
  session.saveSecondary(7, page('https://second.example/'));
  session.saveSecondary(8, page('https://third.example/'));
  session.dropSecondary(8);
  session.flushSync();
  const closed = () => session.load().closedWindows.map((w) => w.tabs.map((t) => t.url));
  assert.deepEqual(closed(), []);
  session._setRootForTests(null);
  session._setRootForTests(tmp);
  assert.deepEqual(closed(), [['https://second.example/']]);
  assert.equal(session.getStatus().dirtyExit, true);
  session.saveSnapshot({ tabs: [{ id: 'a', url: 'https://a.example/' }] });
  session.flushSync();
  session._setRootForTests(null);
  session._setRootForTests(tmp);
  assert.deepEqual(closed(), [['https://second.example/']], 'not twice');
  // An ordinary end puts them there once as well.
  session.saveSecondary(9, page('https://fourth.example/'));
  session.keepSecondaryWindows();
  session.markCleanExit();
  session._setRootForTests(null);
  session._setRootForTests(tmp);
  assert.deepEqual(closed(), [['https://fourth.example/'], ['https://second.example/']]);
}

// What a window had open, for when its process dies.
session.saveSnapshot({ tabs: [{ id: 'a', url: 'https://a.example/' }] });
session.saveSecondary(3, { tabs: [{ id: 'b', url: 'https://b.example/' }, { id: 'o', url: 'http://x.onion/' }] });
assert.deepEqual(session.lastTabs(null).tabs.map((t) => t.url), ['https://a.example/']);
assert.deepEqual(session.lastTabs(3).tabs.map((t) => t.url), ['https://b.example/']);
assert.equal(session.lastTabs(8), null);

session._setRootForTests(null);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('session-clean-exit.test.cjs OK');
