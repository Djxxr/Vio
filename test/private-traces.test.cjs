'use strict';

// Private windows must leave nothing on disk: history, download list, favicon cache.
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-private-'));
const PRIVATE_PART = 'private-11111111-2222-3333-4444-555555555555';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(16)]);
const tick = () => new Promise((r) => setTimeout(r, 30));

function fakeSession(persistent) {
  const ses = new EventEmitter();
  ses.isPersistent = () => persistent;
  ses.fetched = [];
  ses.restarted = [];
  ses.downloadURL = (u) => ses.restarted.push(u);
  ses.fetch = async (u) => {
    ses.fetched.push(u);
    return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  };
  return ses;
}
const mainSes = fakeSession(true);
const privSes = fakeSession(false);
const sessions = { 'persist:main': mainSes, [PRIVATE_PART]: privSes };

const electron = {
  app: {
    getPath: () => userData,
    getLocale: () => 'en',
    getPreferredSystemLanguages: () => ['en'],
    isPackaged: false,
    isReady: () => false,
    whenReady: () => new Promise(() => {}),
    on() {},
  },
  session: { fromPartition: (p) => sessions[p] || fakeSession(true) },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  net: {
    fetch: (u) => mainSes.fetch(u),
    // Goes through the session it is given, like the real one.
    request: ({ url, session: ses = mainSes }) => {
      const on = {};
      const req = { on: (name, fn) => (on[name] = fn), abort() {} };
      req.end = async () => {
        const res = await ses.fetch(url);
        const parts = {};
        on.response({ statusCode: 200, on: (name, fn) => (parts[name] = fn) });
        parts.data(Buffer.from(await res.arrayBuffer()));
        parts.end();
      };
      return req;
    },
  },
  dialog: {},
  shell: {},
  protocol: {},
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? electron : load.call(this, id, ...rest);
};

const nop = () => {};
const anything = new Proxy({}, { get: () => nop });

async function testHistory() {
  const history = require('../electron/data/history.cjs');
  history.init();
  const { createWireGuest } = require('../electron/windows/wire-guest.cjs');
  const win = { isDestroyed: () => false, webContents: { send: nop } };
  const { wireGuestNavigation } = createWireGuest({
    session: electron.session,
    BrowserWindow: electron.BrowserWindow,
    security: anything,
    adblock: anything,
    downloads: anything,
    privacy: {
      hardenGuest: nop,
      isException: () => false,
      getConfig: () => ({}),
      stripTrackingParams: (u) => u,
    },
    spellcheck: anything,
    tor: { isTorWebContents: () => false },
    windowMode: { isPrivatePartition: () => false, getWindowMeta: () => ({ mode: 'normal' }) },
    uaChrome: anything,
    contextMenu: { hostWindowForGuest: () => win, attachContextMenu: nop },
    getMainWindow: () => win,
    certificate: anything,
    history,
    mouseNav: anything,
    shortcutsGuest: anything,
  });
  const visit = (id, ses, url) => {
    const wc = new EventEmitter();
    Object.assign(wc, {
      id,
      session: ses,
      isDestroyed: () => false,
      getType: () => 'browserView',
      getTitle: () => 'Title',
      getURL: () => url,
    });
    wireGuestNavigation(wc);
    wc.emit('did-navigate', {}, url);
    wc.emit('did-finish-load');
    wc.emit('page-title-updated', {}, 'Title');
  };
  visit(1, privSes, 'https://private.example/page');
  visit(2, mainSes, 'https://normal.example/page');
  assert.deepEqual(
    history.list({}).items.map((x) => x.url),
    ['https://normal.example/page'],
    'only the normal page is in history',
  );
}

async function testDownloads() {
  const downloads = require('../electron/data/downloads.cjs');
  downloads.setConfig({ folder: path.join(userData, 'dl') });
  downloads.attachToSession(mainSes, { tor: false });
  downloads.attachToSession(privSes, { tor: false, ephemeral: true });
  const start = async (ses, url) => {
    const item = new EventEmitter();
    Object.assign(item, {
      pause: nop,
      resume: nop,
      cancel: nop,
      getState: () => 'progressing',
      setSavePath: nop,
      getFilename: () => path.basename(url),
      getURL: () => url,
      getTotalBytes: () => 1,
      getReceivedBytes: () => 0,
    });
    ses.emit('will-download', {}, item);
    await tick();
    return item;
  };
  const saved = () => fs.readFileSync(path.join(userData, 'downloads.json'), 'utf8');

  const priv = await start(privSes, 'https://private.example/secret.pdf');
  await start(mainSes, 'https://normal.example/file.pdf');
  assert.match(saved(), /normal\.example/);
  assert.doesNotMatch(saved(), /private\.example|secret\.pdf/);

  // Retry of a broken private download stays in the private session.
  priv.emit('done', {}, 'interrupted');
  assert.deepEqual(
    downloads.list().map((r) => r.filename),
    ['file.pdf'],
    'normal windows do not list private downloads',
  );
  assert.equal(downloads.list(privSes).length, 1, 'the private window lists only its own');
  const rec = downloads.list(privSes).find((r) => r.filename === 'secret.pdf');
  assert.equal(downloads.resume(rec.id).ok, true);
  assert.deepEqual(privSes.restarted, ['https://private.example/secret.pdf']);
  assert.deepEqual(mainSes.restarted, []);
  assert.doesNotMatch(saved(), /private\.example|secret\.pdf/);

  await start(privSes, 'https://private.example/other.pdf');
  downloads.forgetPrivateSession(privSes);
  assert.equal(downloads.list(privSes).length, 0, 'closing the private window forgets them');
}

async function testFavicons() {
  const handlers = {};
  const privSender = {};
  const torSender = {};
  const { isPrivatePartition } = require('../electron/lib/partition-names.cjs');
  require('../electron/ipc/register-misc.cjs').register({
    ipcMain: { handle: (ch, fn) => (handlers[ch] = fn), on() {} },
    wrapApp: (fn) => fn,
    session: electron.session,
    homeBg: { register: nop },
    faviconCache: require('../electron/data/favicon-cache.cjs'),
    bookmarks: { getAll: () => ({ bookmarks: [] }) },
    windowMode: {
      isPrivatePartition,
      getMetaForWebContents: (wc) =>
        wc === privSender
          ? { mode: 'private', partition: PRIVATE_PART }
          : { mode: wc === torSender ? 'tor' : 'normal', partition: null },
    },
  });
  const put = (sender, host) =>
    handlers['shell:favicon-cache-put']({ sender }, `https://${host}/`, `https://${host}/icon.png`);
  const dir = path.join(userData, 'favicon-cache');
  mainSes.fetched.length = 0;

  assert.match(await put(privSender, 'private.example'), /^data:image\/png;base64,/);
  assert.equal(await put(torSender, 'tor.example'), null);
  assert.equal(fs.existsSync(dir), false, 'private / Tor windows write no favicon files');
  assert.deepEqual(privSes.fetched, ['https://private.example/icon.png']);
  assert.deepEqual(mainSes.fetched, [], 'private favicon is not fetched by the normal session');

  assert.match(await put({}, 'normal.example'), /^data:image\/png;base64,/);
  assert.equal(fs.readdirSync(dir).length, 2);
}

(async () => {
  await testHistory();
  await testDownloads();
  await testFavicons();
  console.log('private-traces.test.cjs OK');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
