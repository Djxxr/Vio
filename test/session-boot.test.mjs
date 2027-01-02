import assert from 'node:assert/strict';

// What a window starts with: old tabs, a link that started Vio, or a question after a crash.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, v),
  removeItem: (k) => mem.delete(k),
};
const answers = {};
const asked = [];
const answer = (name) => async () => {
  asked.push(name);
  if (answers[name] instanceof Error) throw answers[name];
  return answers[name];
};
globalThis.window = {
  shell: {
    windowKind: 'normal',
    getWindowBoot: answer('boot'),
    sessionStatus: answer('status'),
    sessionLoad: answer('saved'),
    launchUrls: answer('links'),
  },
  addEventListener() {},
};

const { useStore } = await import('../src/store/index.ts');
const { HOME_URL } = await import('../src/store/constants.ts');
const { startTabs } = await import('../src/lib/sessionBoot.ts');
const S = useStore.getState;
const start = async (given) => {
  for (const k of Object.keys(answers)) delete answers[k];
  Object.assign(answers, { boot: { mode: 'normal' }, status: {}, links: [] }, given);
  asked.length = 0;
  useStore.setState({
    tabs: [{ id: 'home', title: 'New tab', url: HOME_URL, mode: 'normal' }],
    activeId: 'home',
    closedTabs: [],
    sessionReady: false,
  });
  return startTabs();
};
const urls = () => S().tabs.map((t) => t.url);
const front = () => S().tabs.find((t) => t.id === S().activeId);
const saved = {
  activeId: 'b',
  tabs: [
    { id: 'a', url: 'https://a.example/', title: 'A' },
    { id: 'b', url: 'https://b.example/', title: 'B' },
  ],
  closedTabs: [{ url: 'https://closed.example/', title: 'C' }],
};

assert.equal(await start({}), null);
assert.deepEqual(urls(), [HOME_URL]);
assert.equal(S().sessionReady, true);

assert.equal(await start({ saved }), null);
assert.deepEqual(urls(), ['https://a.example/', 'https://b.example/']);
assert.deepEqual([front().id, front().discarded], ['b', false]);
assert.equal(S().tabs[0].discarded, true);

// A slow answer: a page opened in the meantime stays, and stays in front.
{
  let go;
  window.shell.sessionLoad = () => new Promise((r) => (go = () => r(saved)));
  const slow = start({});
  S().newTab('https://meanwhile.example/');
  go();
  await slow;
  assert.deepEqual(urls(), [
    'https://a.example/',
    'https://b.example/',
    'https://meanwhile.example/',
  ]);
  assert.equal(front().url, 'https://meanwhile.example/');
  window.shell.sessionLoad = answer('saved');
}

// A link comes to the front, and the tab that was there loads when it is clicked.
await start({ saved, links: ['https://link.example/', 'https://second.example/'] });
assert.deepEqual(urls().slice(2), ['https://link.example/', 'https://second.example/']);
assert.equal(front().url, 'https://second.example/');
assert.equal(S().tabs.find((t) => t.id === 'b').discarded, true);

// After a crash Vio asks first. The link does not wait for the answer.
const kept = await start({ saved, status: { dirtyExit: true }, links: ['https://link.example/'] });
assert.equal(kept, saved);
assert.deepEqual(urls(), [HOME_URL, 'https://link.example/']);
assert.equal(front().url, 'https://link.example/');
assert.equal(S().sessionReady, false, 'the old tabs are not written over before the answer');

// Chosen pages instead of the old tabs, also after a crash.
S().patchSettings({
  startupMode: 'pages',
  startupPages: 'https://one.example/\n\nhttps://two.example/',
});
assert.equal(await start({ saved, status: { dirtyExit: true } }), null);
assert.deepEqual(urls(), ['https://one.example/', 'https://two.example/']);
S().patchSettings({ startupMode: 'session' });

// Another window gets the tabs handed to it, or none. Never a copy of the first one.
await start({ saved, boot: { mode: 'normal', secondary: true } });
assert.deepEqual(urls(), [HOME_URL]);
await start({
  saved,
  boot: { mode: 'normal', secondary: true, restoreTabs: [{ url: 'https://moved.example/' }] },
});
assert.deepEqual(urls(), ['https://moved.example/']);

// A window whose process died gets its own tabs back, also when it would start with an empty one.
useStore.setState((s) => ({ settings: { ...s.settings, startupMode: 'newtab' } }));
const recovered = { ...saved, tabs: [{ id: 'z', url: 'https://was-open.example/', title: 'Z' }], activeId: 'z' };
for (const secondary of [false, true]) {
  await start({ saved, boot: { mode: 'normal', secondary, recovered, restoreTabs: [{ url: 'https://moved.example/' }] } });
  assert.ok(urls().includes('https://was-open.example/'));
  assert.ok(!urls().includes('https://moved.example/'));
}
await start({ saved, boot: { mode: 'private', recovered } });
assert.deepEqual(urls(), [HOME_URL]);
useStore.setState((s) => ({ settings: { ...s.settings, startupMode: 'session' } }));

// Private and Tor windows neither ask for the saved tabs nor for the link.
for (const kind of ['private', 'tor']) {
  window.shell.windowKind = kind;
  assert.equal(
    await start({ saved, links: ['https://link.example/'], boot: { mode: kind } }),
    null,
  );
  assert.deepEqual(asked, ['boot']);
  assert.deepEqual(urls(), [HOME_URL]);
}
window.shell.windowKind = 'normal';

// No answer from the main process: an empty window that works.
assert.equal(await start({ saved: new Error('x') }), null);
assert.equal(S().sessionReady, true);

console.log('session-boot.test.mjs: ok');
