import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import session from '../electron/data/session.cjs';
import { createSplitsSlice, isShownTab, settleSplits, shownSplit } from '../src/store/splits.ts';

const page = (id, more = {}) => ({ id, title: id, url: `https://${id}.example/`, ...more });

function windowWith(tabs, activeId) {
  const s = { tabs, activeId, setActive: (id) => set({ activeId: id }) };
  const set = (patch) => {
    Object.assign(s, typeof patch === 'function' ? patch(s) : patch);
    const change = settleSplits(s);
    if (change) set(change);
  };
  Object.assign(
    s,
    createSplitsSlice(set, () => s),
  );
  return { s, set, order: () => s.tabs.map((t) => t.id).join('') };
}

{
  const { s, set, order } = windowWith([page('a'), page('b'), page('c'), page('d')], 'd');
  assert.ok(s.openSplit('a', 'right'));
  assert.equal(order(), 'bcda');
  assert.equal(s.activeId, 'a');
  assert.deepEqual(
    [isShownTab(s, 'd'), isShownTab(s, 'a'), isShownTab(s, 'b')],
    [true, true, false],
  );

  // A third tab takes one side; the tab that was there stays open.
  assert.ok(s.openSplit('b', 'left'));
  assert.deepEqual([s.splits[0].left, s.splits[0].right, s.splits.length], ['b', 'a', 1]);
  assert.equal(s.tabs.length, 4);

  // A tab dropped between them does not part them, and none of the two sleeps.
  set({ tabs: [page('b'), page('x'), page('a', { discarded: true }), page('c')] });
  assert.equal(order(), 'baxc');
  assert.equal(s.tabs[1].discarded, false);

  s.setSplitRatio('a', 3);
  assert.equal(s.splits[0].ratio, 20);

  // The start page has no other side; the pair returns with the next page.
  set({ tabs: s.tabs.map((t) => (t.id === 'a' ? { ...t, url: 'about:home' } : t)) });
  assert.equal(shownSplit(s), null);
  assert.equal(s.splits.length, 1);

  set({ tabs: s.tabs.filter((t) => t.id !== 'a'), activeId: 'b' });
  assert.equal(s.splits.length, 0);
}

// Two sessions never share the screen.
for (const other of [
  { mode: 'private', partition: 'private-1' },
  { mode: 'tor', partition: 'tor-1' },
]) {
  const { s } = windowWith([page('a'), page('b', other)], 'a');
  assert.equal(s.openSplit('b', 'right'), false);
  assert.equal(s.openSplit('b', 'right', 'a'), false);
  assert.equal(s.splits.length, 0);
}

// The saved file may be damaged.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-splits-'));
session._setRootForTests(dir);
session.saveSnapshot({
  tabs: [page('a'), page('b'), page('c')],
  activeId: 'a',
  splits: [
    { left: 'a', right: 'b', ratio: 900 },
    { left: 'b', right: 'c', ratio: 50 },
    { left: 'c', right: 'c' },
    { left: 'c', right: 'gone' },
    null,
    'x',
  ],
});
session.flushSync();
const saved = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
assert.deepEqual(saved.splits, [{ left: 'a', right: 'b', ratio: 80 }]);
session._setRootForTests(null);
fs.rmSync(dir, { recursive: true, force: true });
console.log('splits.test.mjs OK');
