import assert from 'node:assert/strict';

const PERSIST_KEY = 'moja-przegladarka-v8';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  get length() {
    return mem.size;
  },
};
globalThis.window = globalThis;

const oldPersist = {
  state: {
    settings: {
      searchEngine: 'ddg',
      theme: 'ocean',
      accent: '#4db6e2',
      useThemeAccent: true,
      homepage: 'about:home',
      homeLayout: 'dashboard',
      homeAlign: 'center',
      homeShowClock: true,
      homeShowApps: true,
      homeWidgets: [{ id: 'w-notes', type: 'notes', size: 'M', settings: { text: 'hi' } }],
      allowInspect: false,
      perfSpellcheck: false,
      sidebarMode: 'on',
      showSidebar: true,
    },
    bangs: [{ key: 'yt', url: 'https://www.youtube.com/results?search_query=%s' }],
    shortcuts: [{ id: 'gmail', label: 'Gmail', url: 'https://mail.google.com/' }],
    sideApps: [{ id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' }],
    bookmarks: [
      {
        id: 'bm1',
        title: 'Example',
        url: 'https://example.com/',
        folderId: 'folder-bar',
        createdAt: 1700000000000,
      },
    ],
    bookmarkFolders: [
      { id: 'folder-bar', title: 'Bookmarks bar' },
      { id: 'folder-other', title: 'Other bookmarks' },
    ],
    history: [{ q: 'should-not-hydrate-as-truth', at: 1 }],
  },
  version: 0,
};

mem.set(PERSIST_KEY, JSON.stringify(oldPersist));

const { useStore, PERSIST_KEY: key, DEFAULT_SETTINGS } = await import('../src/store/index.ts');

assert.equal(key, PERSIST_KEY);

const s = useStore.getState();

assert.equal(s.settings.searchEngine, 'ddg');
assert.equal(s.settings.theme, 'ocean');
assert.equal(s.settings.homepage, 'about:home');
assert.ok(Array.isArray(s.settings.homeWidgets));
assert.ok(s.settings.homeWidgets.some((w) => w.type === 'notes'));
assert.equal(s.settings.homeLayoutPreset, 'centered');

assert.ok(s.bangs.some((b) => b.key === 'yt'));
assert.equal(s.shortcuts[0]?.id, 'gmail');
assert.equal(s.sideApps[0]?.id, 'chatgpt');
assert.equal(s.bookmarks[0]?.url, 'https://example.com/');
assert.ok(s.bookmarkFolders.some((f) => f.id === 'folder-bar'));
assert.ok(s.bookmarkFolders.some((f) => f.id === 'folder-other'));

// history ephemeral: merge keeps array via historyMustStayEphemeral; partialize never writes it
assert.ok(Array.isArray(s.history));
assert.equal(s.history.length, 1);
assert.equal(s.history[0].q, 'should-not-hydrate-as-truth');

assert.ok(s.tabs.length >= 1);
assert.ok(s.tabs.every((t) => typeof t.id === 'string'));

// Force a persist write (hydrate itself does not rewrite localStorage)
useStore.getState().patchSettings({ omniboxPlaceholder: 'hydrate-test' });
const written = JSON.parse(mem.get(PERSIST_KEY));
assert.ok(written.state);
const allowed = new Set([
  'settings',
  'bangs',
  'shortcuts',
  'sideApps',
  'bookmarks',
  'bookmarkFolders',
]);
for (const k of Object.keys(written.state)) {
  assert.ok(allowed.has(k), `unexpected persist key: ${k}`);
}
assert.equal('history' in written.state, false);
assert.equal('tabs' in written.state, false);
assert.equal(written.state.settings.omniboxPlaceholder, 'hydrate-test');
assert.equal(written.state.settings.searchEngine, 'ddg');

assert.equal(typeof s.settings.torProxyUrl, 'string');
assert.equal(useStore.getState().settings.torProxyUrl, DEFAULT_SETTINGS.torProxyUrl);

// A dark theme becomes the one for the night, unless the change says otherwise ("Undo changes").
const look = () => useStore.getState().settings;
useStore.getState().patchSettings({ theme: 'black' });
assert.equal(look().themeDarkPick, 'black');
useStore.getState().patchSettings({ theme: 'graphite', themeDarkPick: 'ocean' });
assert.deepEqual([look().theme, look().themeDarkPick], ['graphite', 'ocean']);

// Another window saves its settings: they come here, but its side panel does not open here.
{
  const saved = JSON.parse(mem.get(PERSIST_KEY));
  Object.assign(saved.state.settings, {
    sidePanelOpen: true,
    activeSideAppId: 'messenger',
    clock24h: false,
  });
  saved.state.sideApps = [];
  mem.set(PERSIST_KEY, JSON.stringify(saved));
  await useStore.persist.rehydrate();
  assert.equal(look().clock24h, false);
  assert.equal(look().sidePanelOpen, false);
  assert.equal(look().activeSideAppId, null);
  assert.deepEqual(useStore.getState().sideApps, [], 'removed side apps do not come back');
}

// The column with tabs: too narrow for a title means icons only, and a damaged width is the usual one.
{
  const { SIDE_TABS } = await import('../src/features/tabs/sideTabs.ts');
  assert.deepEqual(
    [10, 60, 94, 96, 300, 9999, NaN].map((w) => SIDE_TABS.fit(w)),
    [50, 50, 50, 140, 300, 420, 220],
  );
  assert.equal(look().tabsPlace, 'top');
  const saved = JSON.parse(mem.get(PERSIST_KEY));
  Object.assign(saved.state.settings, {
    tabsPlace: 'x',
    sideTabsWidth: 'y',
    reader: 7,
    forgetSites: {},
  });
  mem.set(PERSIST_KEY, JSON.stringify(saved));
  await useStore.persist.rehydrate();
  assert.deepEqual([look().tabsPlace, look().sideTabsWidth], ['top', 220]);
  assert.deepEqual(look().reader, DEFAULT_SETTINGS.reader);
  assert.deepEqual(look().forgetSites, []);
}

// Only a change of what is saved is written: bringing a tab to the front is not.
{
  let writes = 0;
  const setItem = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = (k, v) => {
    if (k === PERSIST_KEY) writes += 1;
    setItem(k, v);
  };
  useStore.getState().patchSettings({ clock24h: true });
  assert.equal(writes, 1);
  const { newTab, setActive } = useStore.getState();
  newTab('https://a.example/');
  newTab('https://b.example/');
  setActive(useStore.getState().tabs[0].id);
  assert.equal(writes, 1, 'tabs do not write the settings');
  useStore.getState().setShortcuts([]);
  assert.equal(writes, 2);
  assert.deepEqual(JSON.parse(mem.get(PERSIST_KEY)).state.shortcuts, []);
  useStore.getState().patchSettings({ clock24h: false });
  assert.equal(JSON.parse(mem.get(PERSIST_KEY)).state.settings.clock24h, false);
  globalThis.localStorage.setItem = setItem;
}

console.log('store-persist-hydrate.test.mjs: ok');
