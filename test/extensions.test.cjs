'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-ext-'));
const loaded = new Map();
let refuse = '';
const ses = {
  extensions: {
    loadExtension: async (dir) => {
      const { key, version } = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      if (version === refuse) throw new Error('Chromium refused it');
      const { decodeManifestKey, publicKeyDerToExtensionId } = require('../electron/extensions/chrome-extension-id.cjs');
      const ext = { id: publicKeyDerToExtensionId(decodeManifestKey(key)) };
      loaded.set(ext.id, dir);
      return ext;
    },
    removeExtension: (id) => loaded.delete(id),
  },
};
const electron = {
  app: { getPath: () => root, getVersion: () => '9.9.9', whenReady: async () => {}, getLocale: () => 'en' },
  session: { fromPartition: () => ses },
  dialog: {},
  net: {},
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? electron : load.call(this, id, ...rest);
};
const { unzip } = require('../electron/extensions/unzip.cjs');
const extensions = require('../electron/extensions/extensions.cjs');

function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(8, 4);
    head.writeUInt32LE(zlib.crc32(data), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), head, n, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), head, tail, n]));
    locals.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
const pack = (name, files) => {
  const file = path.join(root, name);
  fs.writeFileSync(file, zip(files));
  return file;
};
const manifest = (version, more = {}) =>
  JSON.stringify({ manifest_version: 3, name: 'uBlock test', version, ...more });
const stored = () =>
  JSON.parse(fs.readFileSync(path.join(root, 'extensions.json'), 'utf8')).extensions;

function extensionPage(manifestVersion, event, more = {}) {
  const native = { runtime: { id: 'x' }, alarms: { native: true } };
  const page = vm.createContext({ console, queueMicrotask, location: { href: 'chrome-extension://abc/bg.html' } });
  page.chrome = { alarms: { native: true }, runtime: { id: 'abc', getManifest: () => ({ manifest_version: manifestVersion, ...more }) } };
  page.browser = native;
  page.process = { contextIsolated: false, type: 'renderer' };
  page.require = () => ({ ipcRenderer: { invoke: async () => event, on() {}, send() {} }, contextBridge: {} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'extensions', 'extension-preload.cjs'), 'utf8'), page);
  vm.runInContext(
    `chrome.permissions = { from: 'library' }; chrome.runtime = { ...chrome.runtime }; Object.freeze(chrome);`,
    page,
  );
  return (code) => vm.runInContext(code, page);
}

// The library's preload, which comes next in the same world, must not write every call to the console.
for (const [contextIsolated, quiet] of [[true, true], [false, false]]) {
  const log = () => {};
  const page = vm.createContext({ console: { log }, queueMicrotask, location: { href: 'chrome-extension://abc/p.html' } });
  Object.assign(page, { chrome: { runtime: { getManifest: () => ({}) } }, browser: {}, process: { contextIsolated, type: 'renderer' } });
  page.require = () => ({
    ipcRenderer: { invoke: async () => null, on() {}, send() {} },
    contextBridge: { executeInMainWorld: () => () => {} },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'extensions', 'extension-preload.cjs'), 'utf8'), page);
  assert.equal(page.console.log !== log, quiet);
}

// Extensions hear of a tab opened by a page only when there is one, and only with the right permission.
{
  const sent = [];
  const shownNotes = [];
  const deep = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.iterator ? [][Symbol.iterator].bind([]) : k === 'then' ? undefined : deep), apply: () => deep });
  const router = {
    handlers: new Map([['notifications.create', { callback: (_event, ...args) => shownNotes.push(args) }]]),
    listeners: new Map(['onCreatedNavigationTarget', 'onCommitted'].map((n) => [`webNavigation.${n}`, [{ extensionId: 'a' }, { extensionId: 'b' }]])),
    handle() {},
    broadcastEvent() {},
    onExtensionMessage() {},
    sendEvent: (id, name) => sent.push(`${id} ${name}`),
  };
  const session = { extensions: { getExtension: (id) => ({ id, manifest: { permissions: id === 'a' ? ['webNavigation'] : [] } }) } };
  const { addChromeApis } = require('../electron/extensions/chrome-apis.cjs');
  addChromeApis({ api: { ctx: { router, store: deep, session }, api: deep }, tellWindow() {}, tabPlace() {}, history: deep, bookmarks: { BAR_ID: 'bar', OTHER_ID: 'other' }, downloads: deep, bookmarksChanged: deep, guardPage() {} });
  router.broadcastEvent('webNavigation.onCreatedNavigationTarget', { sourceTabId: 4, tabId: 4 });
  assert.deepEqual(sent, []);
  router.broadcastEvent('webNavigation.onCreatedNavigationTarget', { sourceTabId: 4, tabId: 5 });
  router.broadcastEvent('webNavigation.onCommitted', { tabId: 4 });
  assert.deepEqual(sent, ['a webNavigation.onCreatedNavigationTarget', 'a webNavigation.onCommitted']);

  // A notification without a name gets one of its own, and its icon may come with the whole address.
  const ext = { id: 'a', manifest: { icons: { 16: 's.png', 128: 'b.png' } } };
  const note = (...args) => router.handlers.get('notifications.create').callback({ extension: ext }, ...args);
  note({ title: 't', message: 'm', iconUrl: 'chrome-extension://a/i.png' });
  note('', { title: 't', iconUrl: 'https://x.pl/i.png' });
  note('mine', { title: 't', message: 'm', iconUrl: 'i.png' });
  assert.notEqual(shownNotes[0][0], shownNotes[1][0]);
  assert.ok(shownNotes[1][0]);
  assert.equal(shownNotes[2][0], 'mine');
  assert.deepEqual(shownNotes.map((n) => n[1].iconUrl), ['i.png', 'b.png', 'i.png']);

  // Requests: only those of tabs, only of the sites it may use, only the kinds it asked for, and cookies only
  // for who asks for them by name.
  {
    const on = {};
    const heard = [];
    let watch;
    const may = { a: ['https://*.a.pl/*'], b: ['<all_urls>'] };
    const webRequest = Object.fromEntries(['onBeforeRequest', 'onSendHeaders', 'onHeadersReceived', 'onCompleted', 'onErrorOccurred', 'onResponseStarted', 'onBeforeRedirect'].map((n) => [n, (...args) => (on[n] = args.at(-1))]));
    const extensionOf = (id) => ({ id, manifest: { manifest_version: 3, permissions: id === 'c' ? [] : ['webRequest'], host_permissions: may[id] || ['<all_urls>'] } });
    require('../electron/extensions/request-watch.cjs').createRequestWatch({
      ses: { webRequest, extensions: { getExtension: extensionOf } },
      router: { sendEvent: (id, name, d) => heard.push([id, name.split('.').at(-1), d]) },
      handle: (_name, fn) => (watch = fn),
      isTab: (id) => id === 7,
    });
    const ask = (id, ...args) => watch({ extension: extensionOf(id) }, ...args);
    assert.deepEqual(Object.keys(on), [], 'costs nothing until an extension asks');
    ask('a', 'onSendHeaders', { urls: ['<all_urls>'], types: ['xmlhttprequest'] }, ['requestHeaders']);
    ask('b', 'onSendHeaders', { urls: ['*://b.pl/*'] }, ['requestHeaders', 'extraHeaders']);
    ask('c', 'onSendHeaders', { urls: ['<all_urls>'] });
    ask('a', 'constructor', { urls: ['<all_urls>'] });
    assert.deepEqual(Object.keys(on), ['onSendHeaders']);
    const send = (url, resourceType, webContentsId = 7) =>
      on.onSendHeaders({ id: 1, url, method: 'GET', resourceType, webContentsId, requestHeaders: { Cookie: 'x', Accept: 'y' } });
    send('https://x.a.pl/1', 'xhr');
    send('https://x.a.pl/1', 'image');
    send('https://x.a.pl/1', 'xhr', 9);
    send('https://b.pl/1', 'xhr');
    assert.deepEqual(heard.map(([id, name, d]) => [id, name, d.type, d.requestHeaders.map((h) => h.name).join()]), [
      ['a', 'onSendHeaders', 'xmlhttprequest', 'Accept'],
      ['b', 'onSendHeaders', 'xmlhttprequest', 'Cookie,Accept'],
    ]);
  }

  // Bookmarks: the main folders have the names of Chrome, and every change is told once.
  {
    let data = { folders: [{ id: 'other', title: 'O' }, { id: 'bar', title: 'B' }], bookmarks: [] };
    let changed;
    const api = {};
    const heard = [];
    require('../electron/extensions/bookmarks-api.cjs').addBookmarks({
      handle: (name, fn) => (api[name.split('.')[1]] = (...args) => fn({}, ...args)),
      router: { listeners: new Map([['bookmarks.onMoved', [1]]]), broadcastEvent: (name, id, more) => heard.push(`${name.split('.')[1]} ${more.parentId ?? more.title}`) },
      bookmarks: {
        BAR_ID: 'bar',
        OTHER_ID: 'other',
        getAll: () => data,
        watch: (fn) => (changed = fn),
        replaceAll: (next) => {
          const before = data;
          data = JSON.parse(JSON.stringify(next));
          changed(before, data);
        },
      },
      bookmarksChanged() {},
    });
    assert.deepEqual(api.getTree()[0].children.map((c) => c.id), ['1', '2']);
    const f = api.create({ parentId: '1', title: 'F' });
    const a = api.create({ parentId: f.id, title: 'A', url: 'https://a.pl/' });
    const b = api.create({ title: 'B', url: 'https://b.pl/' });
    assert.deepEqual([f.parentId, a.parentId, b.parentId], ['1', f.id, '2']);
    assert.equal(data.folders.find((x) => x.id === f.id).parentId, 'bar');
    assert.equal(api.move(b.id, { parentId: f.id, index: 0 }).index, 0);
    assert.deepEqual(api.getChildren(f.id).map((x) => x.title), ['B', 'A']);
    assert.throws(() => api.move(f.id, { parentId: f.id }), /itself/);
    assert.throws(() => api.remove(f.id), /non-empty/);
    assert.throws(() => api.removeTree('1'), /root/);
    api.update(a.id, { title: 'A2' });
    api.removeTree(f.id);
    assert.deepEqual(data.bookmarks, []);
    assert.deepEqual(heard, ['onCreated 1', `onCreated ${f.id}`, 'onCreated 2', `onMoved ${f.id}`, 'onChanged A2', 'onRemoved 1']);
  }

  // As in Chrome: a loading page comes with its new address, once, and never with the old one.
  const told = [];
  router.listeners.set('tabs.onUpdated', [{ extensionId: 'a' }]);
  router.sendEvent = (_id, name, _tab, change) => name === 'tabs.onUpdated' && told.push(Object.entries(change).join(' '));
  const go = (change) => router.broadcastEvent('tabs.onUpdated', 4, change, { id: 4, url: 'https://a.pl/' });
  const commit = (url, frameId = 0) => router.broadcastEvent('webNavigation.onCommitted', { tabId: 4, url, frameId });
  go({ status: 'loading' });
  commit('https://b.pl/');
  go({ title: 'B', url: 'https://b.pl/' });
  commit('https://ad.pl/', 7);
  go({ status: 'complete' });
  go({ status: 'loading' });
  commit('https://b.pl/');
  go({ status: 'complete' });
  go({ status: 'loading' });
  go({ url: 'https://b.pl/#x' });
  go({ status: 'complete' });
  go({ title: 'B 2' });
  assert.deepEqual(told, [
    'status,loading url,https://b.pl/',
    'title,B',
    'status,complete',
    'status,loading url,https://b.pl/',
    'status,complete',
    'status,loading url,https://b.pl/#x',
    'status,complete',
    'title,B 2',
  ]);
}

// The synced storage is the real one that scripts in pages see too. Settings from the time when it was the
// local one are carried over, once, without what is too big.
const syncedStorage = (async () => {
  for (const answer of ['move', 'no']) {
    const area = (data) => ({
      data,
      onChanged: {},
      QUOTA_BYTES: 102400,
      get: async () => ({ ...data }),
      set: async (more) => void Object.assign(data, more),
    });
    const local = area({ theme: 'dark', page: 'old', cache: 'x'.repeat(9000) });
    const real = area({ page: 'new' });
    const asked = [];
    const page = vm.createContext({ console, queueMicrotask, TextEncoder, setTimeout, location: { href: 'chrome-extension://abc/bg.html' } });
    page.chrome = { runtime: { id: 'abc', getManifest: () => ({ manifest_version: 3, permissions: ['storage'] }) }, storage: { local, sync: real } };
    page.browser = { runtime: { id: 'x' } };
    page.process = { contextIsolated: false, type: 'renderer' };
    page.require = () => ({ ipcRenderer: { invoke: async (_ch, _id, name) => (asked.push(name), name === 'vio.oldSync' ? answer : null), on() {}, send() {} }, contextBridge: {} });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'extensions', 'extension-preload.cjs'), 'utf8'), page);
    vm.runInContext('chrome.storage = { ...chrome.storage, sync: chrome.storage.local, managed: chrome.storage.local }; chrome.runtime = { ...chrome.runtime }; Object.freeze(chrome);', page);
    const got = await page.chrome.storage.sync.get(null);
    assert.deepEqual({ ...got }, answer === 'move' ? { theme: 'dark', page: 'old' } : { page: 'new' });
    await page.chrome.storage.sync.set({ b: 1 });
    assert.equal(local.data.b, undefined);
    assert.equal(real.data.b, 1);
    assert.equal(page.chrome.storage.sync.onChanged, real.onChanged);
    assert.equal(asked.includes('vio.oldSyncMoved'), answer === 'move');
  }
})();

(async () => {
  await syncedStorage;
  await unzip(pack('a.zip', { 'x/manifest.json': '{}', 'x/deep/a.txt': 'zażółć'.repeat(500) }), path.join(root, 'a'));
  assert.equal(fs.readFileSync(path.join(root, 'a/x/deep/a.txt'), 'utf8'), 'zażółć'.repeat(500));
  await assert.rejects(unzip(pack('evil.zip', { '../evil.txt': 'x' }), path.join(root, 'b')), /Unsafe path/);
  assert.equal(fs.existsSync(path.join(root, 'evil.txt')), false);
  fs.writeFileSync(path.join(root, 'bad.zip'), 'not a zip at all, really not a zip');
  await assert.rejects(unzip(path.join(root, 'bad.zip'), path.join(root, 'c')), /Not a zip/);

  const blocker = { permissions: ['webRequest', 'webRequestBlocking'] };
  const one = await extensions.installFromArchive(pack('v1.zip', { 'manifest.json': manifest('1.0', blocker) }));
  assert.equal(one.ok, true, one.error);
  assert.deepEqual(stored()[0].installEvent, { reason: 'install' });
  assert.deepEqual(one.extension.warnings, ['blocking'], 'the user is told it cannot block here');
  const two = await extensions.installFromArchive(pack('v2.zip', { 'manifest.json': manifest('2.0', blocker) }));
  assert.equal(two.extension.id, one.extension.id);
  assert.equal(two.extension.version, '2.0');
  assert.equal(loaded.size, 1);
  assert.deepEqual(stored()[0].installEvent, { reason: 'update', previousVersion: '1.0' });
  assert.deepEqual(fs.readdirSync(extensions.unpackedRoot()), [one.extension.id]);

  const bad = await extensions.installFromArchive(pack('v3.zip', { 'manifest.json': '{oops' }));
  assert.equal(bad.ok, false);
  assert.equal(extensions.list()[0].version, '2.0');
  assert.equal(loaded.size, 1);

  // The built-in adblock is not switched off by an adblocker extension (which cannot block)
  const adblock = require('../electron/adblock/adblock-plus.cjs');
  assert.equal(adblock.setExtensionWebRequestPriority, undefined);
  assert.equal(adblock.getStatus().enabled, true);

  // An update that wants more waits for the user; without his consent the old version stays.
  const greedy = pack('v4.zip', { 'manifest.json': manifest('4.0', { ...blocker, host_permissions: ['<all_urls>'] }) });
  const waits = await extensions.installFromArchive(greedy, { update: true });
  assert.equal(waits.waiting, true);
  assert.equal(extensions.list()[0].version, '2.0');
  assert.deepEqual(extensions.list()[0].waiting, { version: '4.0', permissions: ['<all_urls>'] });
  assert.equal((await extensions.installFromArchive(greedy, { update: true, accept: true })).extension.version, '4.0');
  assert.equal(extensions.list()[0].waiting, undefined);

  // Chosen sites end up in the manifest Chromium reads, and come back out of it.
  const inUse = () =>
    JSON.parse(fs.readFileSync(path.join(extensions.unpackedRoot(), one.extension.id, 'manifest.json'), 'utf8'));
  await extensions.setSites(one.extension.id, ['https://www.a.pl/x', 'not a site', 'b.pl']);
  assert.deepEqual(inUse().host_permissions, ['*://*.a.pl/*', '*://*.b.pl/*']);
  assert.equal(extensions.list()[0].allSites, true);
  await extensions.setSites(one.extension.id, null);
  assert.deepEqual(inUse().host_permissions, ['<all_urls>']);

  // A version that Chromium refuses must not cost the user the one that worked.
  refuse = '5.0';
  const refused = await extensions.installFromArchive(pack('v5.zip', { 'manifest.json': manifest('5.0', blocker) }));
  assert.equal(refused.ok, false);
  assert.equal(extensions.list()[0].version, '4.0');
  assert.equal(inUse().version, '4.0');
  assert.equal(loaded.size, 1);

  await extensions.remove(one.extension.id);
  assert.equal(loaded.size, 0);
  assert.deepEqual(stored(), []);

  // Items of the right-click menu outlive a start, for extensions that make them once.
  const { createKeptMenus, makesThemOnce } = require('../electron/extensions/kept-menus.cjs');
  assert.equal(makesThemOnce({ manifest_version: 3 }), true);
  assert.equal(makesThemOnce({ manifest_version: 2, background: { scripts: [] } }), false);
  assert.equal(makesThemOnce({ manifest_version: 2, background: { persistent: false } }), true);
  const file = path.join(root, 'menus.json');
  const menus = new Map([['a', new Map([['up', { id: 'up', title: 'U' }], ['in', { id: 'in', parentId: 'up', title: 'I' }]])]]);
  const before = createKeptMenus({ menus, file });
  before.note('a');
  await new Promise((done) => setTimeout(done, 500));
  const next = new Map();
  const after = createKeptMenus({ menus: next, file });
  after.restore('a');
  after.restore('b');
  assert.deepEqual([...next.get('a').keys()], ['up', 'in']);
  assert.equal(next.has('b'), false);
  after.forget('a');
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  fs.writeFileSync(file, '[oops');
  createKeptMenus({ menus: new Map(), file }).restore('a');

  // What it kept goes at the next start.
  const waiting = () => JSON.parse(fs.readFileSync(path.join(root, 'extensions.json'), 'utf8')).removed;
  assert.deepEqual(waiting(), [one.extension.id]);
  const { wipe } = require('../electron/extensions/leftovers.cjs');
  const other = 'p'.repeat(32);
  for (const id of [one.extension.id, other])
    for (const kind of ['Local', 'Sync']) fs.mkdirSync(path.join(root, `${kind} Extension Settings`, id), { recursive: true });
  assert.deepEqual(wipe(root, [one.extension.id, '..', '']), []);
  assert.deepEqual(fs.readdirSync(path.join(root, 'Local Extension Settings')), [other]);
  assert.deepEqual(fs.readdirSync(path.join(root, 'Sync Extension Settings')), [other]);

  let run = extensionPage(3, { reason: 'install' });
  assert.equal(run('browser.permissions.from'), 'library');
  assert.equal(run('browser.alarms.native'), true);
  assert.equal(run('chrome.extra = 1; chrome.extra'), 1, 'polyfills may add to chrome');
  assert.equal(run(`chrome.permissions = 'bare'; chrome.permissions.from`), 'library');
  run('var seen = []; chrome.runtime.onInstalled.addListener((d) => seen.push(d.reason))');
  await new Promise((r) => setTimeout(r, 5));
  run('chrome.runtime.onInstalled.addListener((d) => seen.push("late " + d.reason))');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(run('seen.join()'), 'install,late install');
  run = extensionPage(3, { reason: 'chrome_update', startup: true });
  run('var heard = []; chrome.runtime.onStartup.addListener(() => heard.push("start")); chrome.runtime.onInstalled.addListener((d) => heard.push(JSON.stringify(d)))');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(run('heard.join()'), 'start,{"reason":"chrome_update"}');
  // What Vio does not have must not stop an extension that only mentions it.
  run = extensionPage(3, null, { omnibox: { keyword: 'x' }, permissions: ['declarativeContent', 'contextMenus'] });
  run('chrome.omnibox.onInputEntered.addListener(() => {})');
  run(`var did = 0; const C = chrome.declarativeContent;
    C.onPageChanged.removeRules(undefined, () => C.onPageChanged.addRules([{ conditions: [new C.PageStateMatcher({ css: ['a'] })], actions: [new C.ShowAction()] }], () => did++))`);
  assert.equal(run('did'), 1);
  assert.equal(run('chrome.contextMenus.ContextType.SELECTION + chrome.contextMenus.ItemType.CHECKBOX'), 'selectioncheckbox');
  assert.equal(extensionPage(3)('typeof chrome.omnibox'), 'undefined');
  // What the user has not agreed to yet is not there. An extension looks for the name to know.
  run = extensionPage(3, null, { permissions: ['tabs'], optional_permissions: ['tabGroups', 'bookmarks'] });
  assert.equal(run('typeof chrome.tabGroups + typeof browser.tabGroups + typeof chrome.bookmarks'), 'undefinedundefinedundefined');
  run = extensionPage(3, null, { permissions: ['tabs', 'tabGroups'], optional_permissions: ['bookmarks'] });
  assert.equal(run('chrome.tabGroups.TAB_GROUP_ID_NONE + typeof chrome.bookmarks'), '-1undefined');
  run = extensionPage(3, { startup: true });
  run('var heard = []; chrome.runtime.onStartup.addListener(() => heard.push("start")); chrome.runtime.onInstalled.addListener(() => heard.push("no"))');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(run('heard.join()'), 'start');

  // Manifest V2: polyfills must take `chrome`, not a half-empty `browser`
  run = extensionPage(2, null);
  assert.equal(run('browser instanceof Object'), false);
  assert.equal(run('typeof browser.runtime'), 'undefined');
  assert.equal(run('chrome.permissions.from'), 'library');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('extensions.test.cjs OK');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
