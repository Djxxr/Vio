/**
 * Every tab of a private / Tor window stays private / Tor, however it was opened, and a page
 * never falls back to the normal session there.
 * Run: npx tsx test/private-tabs.test.mjs
 */
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
globalThis.window = globalThis;

const { useStore, HOME_URL, TOR_HOME_URL, PERSIST_KEY } = await import('../src/store/index.ts');
const { setWindowBoot } = await import('../src/lib/windowBoot.ts');
const { tabPartition } = await import('../src/lib/tabPartition.ts');

const PRIV = 'private-11111111-2222-3333-4444-555555555555';
const TOR = 'tor-11111111-2222-3333-4444-555555555555';
const st = () => useStore.getState();
const last = () => st().tabs[st().tabs.length - 1];
const partitions = () => [...new Set(st().tabs.map((t) => tabPartition(t)))];

function everyWayToOpenATab() {
  st().newTab();
  st().newTab('https://a.example/');
  st().newTabBeside(st().tabs[0].id, 'https://b.example/');
  st().closeTab(last().id);
  st().reopenClosedTab();
  if (st().tabs[0].mode !== 'tor') st().duplicateTab(st().tabs[0].id);
}
function closeAll() {
  for (const t of [...st().tabs]) st().closeTab(t.id);
}

// Private window
setWindowBoot({ mode: 'private', partition: PRIV });
useStore.setState({ tabs: [], activeId: '', closedTabs: [] });
st().newPrivateTab(HOME_URL);
everyWayToOpenATab();
assert.deepEqual(partitions(), [PRIV]);
closeAll();
assert.equal(st().tabs.length, 1);
assert.deepEqual(partitions(), [PRIV], 'the tab that replaces the last one is private too');
assert.equal(tabPartition({ mode: 'normal' }), PRIV, 'a stray normal tab still loads privately');

// Zoom of a site visited privately must not be written to disk
st().patchSettings({ zoomFactors: { 'secret.example': 1.5 }, bookmarksBarMode: 'never' });
const saved = JSON.parse(mem.get(PERSIST_KEY)).state.settings;
assert.equal(saved.bookmarksBarMode, 'never');
assert.equal(JSON.stringify(saved).includes('secret.example'), false);
assert.equal(st().settings.zoomFactors['secret.example'], 1.5);

// Private window that lost its partition: nothing loads
setWindowBoot({ mode: 'private', partition: null });
assert.equal(tabPartition({ mode: 'private' }), null);

// Tor window
setWindowBoot({ mode: 'tor' });
useStore.setState({ tabs: [], activeId: '', closedTabs: [] });
st().newTab();
assert.equal(last().url, TOR_HOME_URL);
assert.equal(tabPartition(last()), null, 'before Tor starts nothing loads');
st().newTorTab({ url: TOR_HOME_URL, partition: TOR });
everyWayToOpenATab();
assert.deepEqual(partitions(), [TOR]);
closeAll();
assert.deepEqual(partitions(), [TOR]);
assert.equal(last().url, TOR_HOME_URL);
const TOR2 = TOR.replace('tor-1', 'tor-2');
st().newTorTab({ url: TOR_HOME_URL, partition: TOR2 });
assert.deepEqual(partitions(), [TOR2], 'the left-over start page joins the new identity');
assert.equal(tabPartition({ mode: 'normal' }), null, 'a stray normal tab never loads in a Tor window');

// Normal window
setWindowBoot({ mode: 'normal' });
useStore.setState({ tabs: [], activeId: '', closedTabs: [] });
st().newTab('https://a.example/');
assert.equal(tabPartition(last()), 'persist:main');

console.log('private-tabs.test.mjs OK');
process.exit(0);
