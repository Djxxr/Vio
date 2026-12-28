'use strict';
const { t: tr, getAppLocale } = require('../lib/locale.cjs');

const fs = require('node:fs');
const path = require('node:path');
const { app, session, dialog } = require('electron');
const {
  publicKeyDerToExtensionId,
  decodeManifestKey,
  extractPublicKeyFromCrx,
  ensureManifestKey,
  generateDevPublicKey,
  isChromeExtensionId,
  isChromeWebStoreUrl,
} = require('./chrome-extension-id.cjs');
const { extraPermissions } = require('./extension-permissions.cjs');
const {
  storeIdOf,
  compareVersions,
  friendlyInstallError,
} = require('./extension-store.cjs');
const { unzip } = require('./unzip.cjs');
const { readManifest, assessCompatibility, iconDataUrl } = require('./manifest.cjs');
const { parseChromeStoreId, downloadCrx, latestStoreVersion } = require('./store-client.cjs');
const { wireTabCaptureVolumeBridge, resolveGuestForVolume } = require('./volume-bridge.cjs');

const storeFile = () => path.join(app.getPath('userData'), 'djxxr-extensions.json');
const unpackedRoot = () => path.join(app.getPath('userData'), 'extensions');
const stagingRoot = () => path.join(app.getPath('userData'), 'extensions-staging');

let records = [];
const loadedMain = new Map();
let initPromise = null;
let markLoaded;
const loadedAtStart = new Promise((resolve) => (markLoaded = resolve));

const pendingInstallAsks = new Map();
let onInstallAsk = null;

function setInstallAskHandler(fn) {
  onInstallAsk = typeof fn === 'function' ? fn : null;
}

function respondInstallAsk(askId, allow) {
  const id = String(askId || '');
  const p = pendingInstallAsks.get(id);
  if (!p) return { ok: false };
  clearTimeout(p.timer);
  pendingInstallAsks.delete(id);
  p.resolve(Boolean(allow));
  return { ok: true };
}

// In-chrome confirm (not OS dialog), used when install is triggered from the Web Store guest.
function friendlyResult(result) {
  if (!result || result.ok || result.canceled || !result.error) return result;
  console.warn('[ext] install failed:', result.error);
  return { ...result, error: friendlyInstallError(result.error) };
}

function askInstallConfirm(opts) {
  const extensionId = String(opts?.extensionId || '');
  return new Promise((resolve) => {
    // Fail closed: a guest-triggered install without a consent UI must not proceed.
    if (!onInstallAsk || !extensionId) {
      resolve(false);
      return;
    }
    const askId = `ext-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => {
      pendingInstallAsks.delete(askId);
      resolve(false);
    }, 120_000);
    pendingInstallAsks.set(askId, { resolve, timer });
    try {
      onInstallAsk({
        askId,
        extensionId,
        sourceUrl: typeof opts.sourceUrl === 'string' ? opts.sourceUrl : '',
        name: typeof opts.name === 'string' ? opts.name.slice(0, 80) : '',
      });
    } catch (err) {
      console.warn('[ext] install ask', err && err.message);
      clearTimeout(timer);
      pendingInstallAsks.delete(askId);
      resolve(false);
    }
  });
}

function loadStore() {
  try {
    let text = fs.readFileSync(storeFile(), 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const raw = JSON.parse(text);
    records = Array.isArray(raw?.extensions)
      ? raw.extensions.map((r) => ({
          ...r,
          pinned: Boolean(r.pinned),
          permissions: Array.isArray(r.permissions) ? r.permissions : [],
          enabled: r.enabled !== false,
          chromeId: typeof r.chromeId === 'string' ? r.chromeId : undefined,
        }))
      : [];
    let dirty = false;
    for (const rec of records) {
      try {
        if (!rec.path || !fs.existsSync(rec.path)) continue;
        const meta = readManifest(rec.path);
        if (meta.name && !meta.name.startsWith('__MSG_') && rec.name !== meta.name) {
          rec.name = meta.name;
          dirty = true;
        }
        if (!rec.iconRel && meta.iconRel) {
          rec.iconRel = meta.iconRel;
          dirty = true;
        }
      } catch {}
    }
    if (dirty) saveStore();
  } catch {
    records = [];
  }
}

function saveStore() {
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
    fs.writeFileSync(storeFile(), JSON.stringify({ extensions: records }, null, 2), { mode: 0o600 });
  } catch (err) {
    console.warn('[ext] save', err);
  }
}

function mainSession() {
  return session.fromPartition('persist:main');
}

function pinChromeIdentity(destDir, opts = {}) {
  const meta = readManifest(destDir);
  const preferred =
    opts.preferredId && isChromeExtensionId(opts.preferredId) ? opts.preferredId.toLowerCase() : null;
  let keyDer = opts.publicKeyDer || null;

  if (keyDer) {
    const fromKey = publicKeyDerToExtensionId(keyDer);
    if (preferred && preferred !== fromKey) {
      console.warn('[ext] ignoring CRX key (id', fromKey, '≠ store', preferred, ')');
      keyDer = null;
    }
  }

  if (!keyDer && meta.key) {
    const existing = decodeManifestKey(meta.key);
    if (existing) {
      const fromExisting = publicKeyDerToExtensionId(existing);
      if (!preferred || preferred === fromExisting) keyDer = existing;
    }
  }

  if (!keyDer) {
    if (preferred) {
      throw new Error(
        `Could not read the CRX key for ${preferred}. Remove the extension and install it again from the store.`,
      );
    }
    const gen = generateDevPublicKey();
    keyDer = gen.der;
  }

  const { id } = ensureManifestKey(destDir, keyDer);
  if (preferred && id !== preferred) {
    throw new Error(`Extension ID ${id} ≠ expected ${preferred}`);
  }
  return { id, keyDer };
}

function extensionsApi(ses) {
  return ses && ses.extensions && typeof ses.extensions.loadExtension === 'function' ? ses.extensions : ses;
}

async function loadOneMain(rec) {
  if (!rec.enabled || loadedMain.has(rec.id)) return;
  if (!fs.existsSync(rec.path)) {
    console.warn('[ext] missing path', rec.path);
    return;
  }
  try {
    // Re-pin key on every load so Chromium keeps the Chrome Web Store ID
    try {
      const meta = readManifest(rec.path);
      if (meta.key) {
        const der = decodeManifestKey(meta.key);
        if (der) ensureManifestKey(rec.path, der);
      }
    } catch {}
    const ext = await extensionsApi(mainSession()).loadExtension(rec.path, { allowFileAccess: true });
    loadedMain.set(rec.id, ext);
    if (ext?.id && isChromeExtensionId(ext.id)) {
      rec.chromeId = ext.id;
      if (isChromeExtensionId(rec.id)) rec.id = ext.id;
    }
    console.log('[ext] loaded', rec.name, ext.id);
  } catch (err) {
    console.warn('[ext] load failed', rec.name, err && err.message);
  }
}

async function unloadOneMain(rec) {
  const ext = loadedMain.get(rec.id);
  if (!ext) return;
  try {
    extensionsApi(mainSession()).removeExtension(ext.id);
  } catch (err) {
    console.warn('[ext] unload', err);
  }
  loadedMain.delete(rec.id);
}

async function loadAllEnabled() {
  for (const rec of records) {
    if (rec.enabled) await loadOneMain(rec);
  }
}

function migrateLegacyIds() {
  let changed = false;
  for (const rec of records) {
    try {
      if (!fs.existsSync(rec.path)) continue;
      const meta = readManifest(rec.path);
      if (!meta.key) continue;
      const der = decodeManifestKey(meta.key);
      if (!der) continue;
      const chromeId = publicKeyDerToExtensionId(der);
      if (rec.id === chromeId) {
        rec.chromeId = chromeId;
        continue;
      }
      const newPath = path.join(unpackedRoot(), chromeId);
      if (rec.path !== newPath) {
        if (fs.existsSync(newPath)) {
          try {
            fs.rmSync(rec.path, { recursive: true, force: true });
          } catch {}
          rec.path = newPath;
        } else {
          try {
            fs.renameSync(rec.path, newPath);
            rec.path = newPath;
          } catch {
            try {
              fs.cpSync(rec.path, newPath, { recursive: true });
              fs.rmSync(rec.path, { recursive: true, force: true });
              rec.path = newPath;
            } catch (err) {
              console.warn('[ext] migrate path', err && err.message);
              continue;
            }
          }
        }
      }
      ensureManifestKey(rec.path, der);
      const dup = records.find((r) => r !== rec && r.id === chromeId);
      if (dup) {
        records = records.filter((r) => r !== rec);
        changed = true;
        continue;
      }
      rec.id = chromeId;
      rec.chromeId = chromeId;
      changed = true;
      console.log('[ext] migrated id →', chromeId, rec.name);
    } catch (err) {
      console.warn('[ext] migrate', err && err.message);
    }
  }
  if (changed) saveStore();
}

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await app.whenReady();
    loadStore();
    fs.mkdirSync(unpackedRoot(), { recursive: true });
    fs.mkdirSync(stagingRoot(), { recursive: true });
    migrateLegacyIds();
    await loadAllEnabled();
    markLoaded();
    scheduleUpdateChecks();
  })();
  return initPromise;
}

function list() {
  let storeDirty = false;
  const out = records.map((r) => {
    let icon = null;
    let limitedSupport = false;
    let warnings = [];
    let displayName = r.name;
    let hasPopup = false;
    let hasOptions = false;
    try {
      if (fs.existsSync(r.path)) {
        const meta = readManifest(r.path);
        icon = iconDataUrl(r.path, meta.iconRel || r.iconRel);
        const assessed = assessCompatibility(r, meta.raw);
        limitedSupport = assessed.limitedSupport;
        warnings = assessed.warnings;
        if (meta.name && !meta.name.startsWith('__MSG_')) {
          displayName = meta.name;
          if (r.name !== displayName) {
            r.name = displayName;
            storeDirty = true;
          }
        }
        const action = meta.raw?.action || meta.raw?.browser_action;
        hasPopup = Boolean(action && typeof action === 'object' && action.default_popup);
        hasOptions = Boolean(meta.raw?.options_ui?.page || meta.raw?.options_page);
      }
    } catch {}
    return {
      ...r,
      name: displayName,
      loaded: loadedMain.has(r.id),
      electronId: loadedMain.get(r.id)?.id || r.chromeId || null,
      icon,
      limitedSupport,
      warnings,
      hasPopup,
      hasOptions,
      canUpdate: Boolean(
        (r.chromeId && isChromeExtensionId(r.chromeId)) ||
          (isChromeExtensionId(r.id) && String(r.source || '').startsWith('cws:')),
      ),
    };
  });
  if (storeDirty) saveStore();
  return out;
}

function findManifestDir(root) {
  const direct = path.join(root, 'manifest.json');
  if (fs.existsSync(direct)) return root;
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const sub = path.join(root, ent.name);
    if (fs.existsSync(path.join(sub, 'manifest.json'))) return sub;
  }
  return null;
}

function crxToZip(crxPath, zipOut, preferredId) {
  const buf = fs.readFileSync(crxPath);
  if (buf.length < 16 || buf.toString('utf8', 0, 4) !== 'Cr24') {
    fs.copyFileSync(crxPath, zipOut);
    return null;
  }
  const version = buf.readUInt32LE(4);
  let zipStart = 0;
  if (version === 2) {
    const pubkeyLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    zipStart = 16 + pubkeyLen + sigLen;
  } else if (version === 3) {
    const headerLen = buf.readUInt32LE(8);
    zipStart = 12 + headerLen;
  } else {
    throw new Error(`Unsupported CRX version: ${version}`);
  }
  fs.writeFileSync(zipOut, buf.subarray(zipStart));
  return extractPublicKeyFromCrx(buf, preferredId);
}

// A package without a key (GitHub zips) gets a random id.
function keyOfInstalled(meta, identity) {
  if (meta.key || identity.preferredId || identity.publicKeyDer) return null;
  const same = records.find((r) => r.name === meta.name && !String(r.source || '').startsWith('cws:'));
  try {
    const key = same && readManifest(same.path).key;
    return key ? decodeManifestKey(key) : null;
  } catch {
    return null;
  }
}

async function installFromUnpacked(srcDir, sourceLabel, identity = {}) {
  const manifestDir = findManifestDir(srcDir);
  if (!manifestDir) {
    return { ok: false, error: 'No manifest.json in the folder / archive' };
  }
  const meta = readManifest(manifestDir);
  const stagePin = path.join(stagingRoot(), `pin-${Date.now()}`);
  fs.mkdirSync(stagePin, { recursive: true });
  try {
    fs.cpSync(manifestDir, stagePin, { recursive: true });
    const { id } = pinChromeIdentity(stagePin, {
      ...identity,
      publicKeyDer: identity.publicKeyDer || keyOfInstalled(meta, identity),
    });
    const dest = path.join(unpackedRoot(), id);
    const previous = records.find((r) => r.id === id);
    if (previous) await unloadOneMain(previous);
    // Copy first, swap after: a full disk must not leave the user without the old version.
    const fresh = `${dest}.new`;
    fs.rmSync(fresh, { recursive: true, force: true });
    fs.cpSync(stagePin, fresh, { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(fresh, dest);
    const pinnedMeta = readManifest(dest);
    const rec = {
      id,
      chromeId: id,
      name: pinnedMeta.name || meta.name,
      version: pinnedMeta.version || meta.version,
      path: dest,
      enabled: true,
      pinned: previous ? Boolean(previous.pinned) : roomOnToolbar(),
      permissions: pinnedMeta.permissions,
      manifestVersion: pinnedMeta.manifestVersion,
      source: sourceLabel || 'folder',
      iconRel: pinnedMeta.iconRel || null,
      installEvent: previous
        ? { reason: 'update', previousVersion: previous.version }
        : { reason: 'install' },
    };
    records = records.filter((r) => r.id !== id);
    records.push(rec);
    saveStore();
    await loadOneMain(rec);
    notifyChanged(previous ? null : rec);
    return { ok: true, extension: list().find((x) => x.id === id) };
  } finally {
    try {
      fs.rmSync(stagePin, { recursive: true, force: true });
    } catch {}
  }
}

async function installFromFolder(sourcePath) {
  const src = String(sourcePath || '');
  if (!src || !fs.existsSync(src)) {
    return { ok: false, error: tr('main.ext.pathMissing') };
  }
  return installFromUnpacked(src, 'folder');
}

async function installFromArchive(filePath, identity = {}) {
  const src = String(filePath || '');
  if (!src || !fs.existsSync(src)) return { ok: false, error: tr('main.ext.fileMissing') };
  const lower = src.toLowerCase();
  const stage = path.join(stagingRoot(), `pack-${Date.now()}`);
  fs.mkdirSync(stage, { recursive: true });
  try {
    let zipPath = src;
    let publicKeyDer = identity.publicKeyDer || null;
    const preferredId = identity.preferredId || null;
    if (lower.endsWith('.crx')) {
      zipPath = path.join(stage, 'ext.zip');
      publicKeyDer = crxToZip(src, zipPath, preferredId) || publicKeyDer;
    } else if (!lower.endsWith('.zip')) {
      return { ok: false, error: tr('main.ext.supportedTypes') };
    }
    const extractTo = path.join(stage, 'out');
    await unzip(zipPath, extractTo);
    return await installFromUnpacked(extractTo, lower.endsWith('.crx') ? 'crx' : 'zip', {
      preferredId,
      publicKeyDer,
    });
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  } finally {
    try {
      fs.rmSync(stage, { recursive: true, force: true });
    } catch {}
  }
}

async function installFromStore(input) {
  const id = parseChromeStoreId(input);
  if (!id) return { ok: false, error: tr('main.ext.enterId') };
  try {
    const crx = await downloadCrx(id, stagingRoot());
    const result = await installFromArchive(crx, { preferredId: id });
    try {
      fs.unlinkSync(crx);
    } catch {}
    if (result.ok && result.extension) {
      const rec = records.find((r) => r.id === result.extension.id);
      if (rec) {
        rec.source = `cws:${id}`;
        rec.chromeId = rec.chromeId || id;
        saveStore();
      }
    }
    return result;
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

let updateTimer = null;
let updating = false;

// Check every Web Store extension; install newer versions one by one. Never at boot.
async function checkUpdatesInBackground() {
  if (updating) return { ok: false, busy: true };
  updating = true;
  const updated = [];
  try {
    for (const rec of [...records]) {
      const storeId = storeIdOf(rec);
      if (!storeId) continue;
      try {
        const newer = await latestStoreVersion(storeId, rec.version);
        if (!newer) continue;
        const r = await updateFromStore(rec.id);
        if (r?.ok) updated.push(`${rec.name} ${newer}`);
      } catch (err) {
        console.warn('[ext] update check', rec.name, err && err.message);
      }
    }
  } finally {
    updating = false;
  }
  if (updated.length) {
    console.log('[ext] updated in background:', updated.join(', '));
    notifyChanged();
  }
  return { ok: true, updated };
}

function scheduleUpdateChecks() {
  if (updateTimer) return;
  const run = () => void checkUpdatesInBackground().catch((err) => console.warn('[ext] updates', err));
  updateTimer = setTimeout(function tick() {
    run();
    updateTimer = setTimeout(tick, 6 * 60 * 60 * 1000);
    if (typeof updateTimer.unref === 'function') updateTimer.unref();
  }, 3 * 60 * 1000);
  if (typeof updateTimer.unref === 'function') updateTimer.unref();
}

// New extensions show their icon next to the address bar only while there are few of them. The rest wait
// in the extensions menu until the user pins them.
const TOOLBAR_ICONS = 4;
const roomOnToolbar = () => records.filter((r) => r.enabled && r.pinned).length < TOOLBAR_ICONS;

async function updateFromStore(id) {
  const rec = records.find((r) => r.id === id);
  if (!rec) return { ok: false, error: 'not_found' };
  const storeId = storeIdOf(rec);
  if (!storeId) {
    return { ok: false, error: tr('main.ext.noStoreId') };
  }
  const wasPinned = rec.pinned;
  const wasEnabled = rec.enabled;
  const result = await installFromStore(storeId);
  if (result.ok) {
    const next = records.find((r) => r.id === storeId || r.chromeId === storeId || r.id === result.extension?.id);
    if (next && next !== rec && records.includes(rec)) {
      await unloadOneMain(rec);
      records = records.filter((r) => r !== rec);
      try {
        if (rec.path.startsWith(unpackedRoot()) && rec.path !== next.path) {
          fs.rmSync(rec.path, { recursive: true, force: true });
        }
      } catch {}
    }
    if (next) {
      next.pinned = wasPinned;
      if (!wasEnabled) {
        next.enabled = true;
        saveStore();
        await setEnabled(next.id, false);
      } else {
        saveStore();
      }
    }
  }
  return result;
}

async function pickAndInstall(parent) {
  const { canceled, filePaths } = await dialog.showOpenDialog(parent || undefined, {
    title: tr('main.ext.installTitle'),
    properties: ['openDirectory', 'openFile'],
    filters: [
      { name: tr('main.ext.filterChrome'), extensions: ['crx', 'zip'] },
      { name: tr('menu.filterAllFiles'), extensions: ['*'] },
    ],
  });
  if (canceled || !filePaths?.[0]) return { ok: false, canceled: true };
  const p = filePaths[0];
  const st = fs.statSync(p);
  if (st.isDirectory()) return installFromFolder(p);
  return installFromArchive(p);
}

async function setEnabled(id, enabled) {
  const rec = records.find((r) => r.id === id);
  if (!rec) return { ok: false, error: 'not_found' };
  rec.enabled = Boolean(enabled);
  saveStore();
  if (rec.enabled) {
    await loadOneMain(rec);
  } else {
    await unloadOneMain(rec);
  }
  notifyChanged(rec.enabled ? rec : null);
  return { ok: true, extension: list().find((x) => x.id === id) };
}

async function setPinned(id, pinned) {
  const rec = records.find((r) => r.id === id);
  if (!rec) return { ok: false, error: 'not_found' };
  rec.pinned = Boolean(pinned);
  saveStore();
  notifyChanged();
  return { ok: true, extension: list().find((x) => x.id === id) };
}

async function remove(id) {
  const rec = records.find((r) => r.id === id);
  if (!rec) return { ok: false, error: 'not_found' };
  await unloadOneMain(rec);
  records = records.filter((r) => r.id !== id);
  saveStore();
  try {
    if (rec.path.startsWith(unpackedRoot())) fs.rmSync(rec.path, { recursive: true, force: true });
  } catch {}
  notifyChanged();
  return { ok: true };
}

let onChanged = null;
/** `added`: works only in pages opened from now on, so the window offers to reload the open one. */
function notifyChanged(added = null) {
  let name = '';
  try {
    if (added && readManifest(added.path).raw?.content_scripts?.length) name = added.name;
  } catch {}
  try {
    onChanged?.(name);
  } catch {}
}
function setChangedListener(fn) {
  onChanged = typeof fn === 'function' ? fn : null;
}

function extensionWindowBackground() {
  try {
    const { nativeTheme } = require('electron');
    return nativeTheme.shouldUseDarkColors ? '#1e1f24' : '#ffffff';
  } catch {
    return '#ffffff';
  }
}

// chrome.runtime.onInstalled does not fire in Electron, and many extensions create their defaults and
// menus there.
function takeInstallEvent(url) {
  const id = /^chrome-extension:\/\/([a-p]{32})\//.exec(String(url || ''))?.[1];
  const rec = id && records.find((r) => r.id === id || r.chromeId === id);
  if (!rec?.installEvent) return null;
  const event = rec.installEvent;
  delete rec.installEvent;
  saveStore();
  return event;
}

function serveInstallEvents(ses) {
  const channel = 'vio:extension-install-event';
  ses.serviceWorkers.on('running-status-changed', ({ runningStatus, versionId }) => {
    if (runningStatus !== 'starting') return;
    const worker = ses.serviceWorkers.getWorkerFromVersionID(versionId);
    if (!worker?.scope?.startsWith('chrome-extension://')) return;
    worker.ipc.removeHandler(channel);
    worker.ipc.handle(channel, () => takeInstallEvent(worker.scope));
  });
  require('electron').ipcMain.handle(channel, (event) =>
    event.sender.getType() === 'backgroundPage' ? takeInstallEvent(event.sender.getURL()) : null,
  );
}

let actionPopupWin = null;
const EXTENSION_PAGE_PREFS = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  // Still sandboxed: only makes the session preloads (chrome.* APIs) run in frames as well.
  nodeIntegrationInSubFrames: true,
  webviewTag: false,
};

const pageWindows = new Map();

// Links from extension pages open as normal tabs, not as bare Electron windows.
function wireExtensionWindow(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) openUrlHandler?.(url, { window: win.getParentWindow() });
    else if (isExtensionPage(url)) void openPageWindow(url, win.getParentWindow());
    return { action: 'deny' };
  });
}

function isExtensionPage(url) {
  const id = /^chrome-extension:\/\/([a-p]{32})\//.exec(String(url || ''))?.[1];
  return Boolean(id && [...loadedMain.values()].some((ext) => ext.id === id));
}

// Extension page in a window of its own: tabs are for web pages only, their guard refuses
// chrome-extension://.
async function openPageWindow(url, parent, size = {}) {
  const key = url.split('#')[0];
  const existing = pageWindows.get(key);
  if (existing && !existing.isDestroyed()) {
    if (existing.webContents.getURL() !== url) await existing.loadURL(url).catch(() => {});
    existing.focus();
    return existing;
  }
  const { BrowserWindow } = require('electron');
  const win = new BrowserWindow({
    width: Number(size.width) || 960,
    height: Number(size.height) || 720,
    autoHideMenuBar: true,
    backgroundColor: extensionWindowBackground(),
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    webPreferences: {
      ...EXTENSION_PAGE_PREFS,
      session: mainSession(),
    },
  });
  pageWindows.set(key, win);
  win.on('closed', () => pageWindows.delete(key));
  wireExtensionWindow(win);
  try {
    await win.loadURL(url);
    return win;
  } catch (err) {
    // A page that changes its own address while loading aborts the first load: not a failure.
    if (err?.code === 'ERR_ABORTED' && !win.isDestroyed()) return win;
    if (!win.isDestroyed()) win.close();
    throw err;
  }
}

async function openOptions(id, fromWin = null) {
  const key = String(id || '');
  const rec = records.find((r) => r.id === key || r.chromeId === key);
  if (!rec) return { ok: false, error: tr('main.ext.notFound') };
  let page = '';
  try {
    const raw = readManifest(rec.path).raw || {};
    page = String(raw.options_ui?.page || raw.options_page || '').replace(/^\//, '');
  } catch {
    page = '';
  }
  if (!page) return { ok: false, error: tr('main.ext.noOptions') };
  if (!rec.enabled) {
    const en = await setEnabled(rec.id, true);
    if (!en?.ok) return { ok: false, error: tr('main.ext.enableFailed') };
  } else if (!loadedMain.has(rec.id)) {
    await loadOneMain(rec);
  }
  const extId = loadedMain.get(rec.id)?.id || rec.chromeId || rec.id;
  try {
    await openPageWindow(`chrome-extension://${extId}/${page}`, fromWin || getMainWindow?.() || null);
    return { ok: true };
  } catch (err) {
    console.warn('[ext] options page', rec.name, err && err.message);
    return { ok: false, error: tr('main.ext.optionsFailed') };
  }
}

// Guests that arrived before electron-chrome-extensions was ready.
const pendingGuestTabs = [];
const activeGuestTab = () => chromeExtApi?.ctx?.store?.getActiveTabOfCurrentWindow?.();

function flushPendingGuestTabs() {
  const { BrowserWindow } = require('electron');
  while (pendingGuestTabs.length) {
    const item = pendingGuestTabs.shift();
    if (!item?.guest || item.guest.isDestroyed()) continue;
    const host =
      item.host && !item.host.isDestroyed()
        ? item.host
        : BrowserWindow.fromWebContents(item.guest) || getMainWindow?.();
    trackGuestTab(item.guest, host, { tor: item.tor });
  }
}

function rescanGuestTabs() {
  const { webContents, BrowserWindow } = require('electron');
  try {
    for (const wc of webContents.getAllWebContents()) {
      if (wc.isDestroyed()) continue;
      if (wc.getType?.() !== 'webview') continue;
      let host = null;
      try {
        host = BrowserWindow.fromWebContents(wc);
      } catch {}
      if (!host) host = getMainWindow?.();
      trackGuestTab(wc, host, { tor: false });
    }
  } catch (err) {
    console.warn('[ext] rescan guests', err && err.message);
  }
}

async function openAction(id, opts = {}, fromWin = null) {
  const key = String(id || '');
  const rec = records.find((r) => r.id === key || r.chromeId === key);
  if (!rec) return { ok: false, error: tr('main.ext.notFound') };

  if (!rec.enabled) {
    const en = await setEnabled(rec.id, true);
    if (!en?.ok) return { ok: false, error: en?.error || tr('main.ext.enableFailed') };
  } else if (!loadedMain.has(rec.id)) {
    await loadOneMain(rec);
  }

  let popupRel = '';
  try {
    const meta = readManifest(rec.path);
    const action = meta.raw?.action || meta.raw?.browser_action;
    if (action && typeof action === 'object' && typeof action.default_popup === 'string') {
      popupRel = action.default_popup.replace(/^\//, '');
    }
  } catch (err) {
    return { ok: false, error: err?.message || tr('main.ext.manifestError') };
  }
  if (!popupRel) {
    return {
      ok: false,
      error: tr('main.ext.noPopup'),
    };
  }

  const loaded = loadedMain.get(rec.id);
  const extId = loaded?.id || rec.chromeId || rec.id;
  const url = `chrome-extension://${extId}/${popupRel}`;
  const filePopup = path.join(rec.path, popupRel);

  const { BrowserWindow, screen } = require('electron');
  const parent = fromWin || getMainWindow?.() || BrowserWindow.getFocusedWindow();
  if (!parent || parent.isDestroyed()) {
    return { ok: false, error: tr('main.ext.noWindow') };
  }

  // Prefer the active *guest* webview as chrome.tabs target (never the host chrome, host uses
  // defaultSession and is not audible).
  const guestHint =
    opts?.webContentsId != null ? Number(opts.webContentsId) : NaN;
  let actionTabId = parent.webContents.id;
  try {
    flushPendingGuestTabs();
    rescanGuestTabs();
    const hinted = Number.isFinite(guestHint) ? guestHint : null;
    const guest = resolveGuestForVolume(hinted, mainSession(), activeGuestTab);
    if (guest && !guest.isDestroyed()) {
      try {
        chromeExtApi?.addTab?.(guest, parent);
        chromeExtApi?.selectTab?.(guest, parent);
        actionTabId = guest.id;
      } catch (err) {
        console.warn('[ext] select guest tab', err && err.message);
      }
    }
  } catch {}

  try {
    if (chromeExtApi?.api?.browserAction?.activateClick) {
      const anchor = opts?.anchorRect || { x: 0, y: 48, width: 28, height: 28 };
      chromeExtApi.api.browserAction.activateClick({
        extensionId: extId,
        tabId: actionTabId,
        anchorRect: {
          x: Number(anchor.x) || 0,
          y: Number(anchor.y) || 48,
          width: Number(anchor.width) || 28,
          height: Number(anchor.height) || 28,
        },
        alignment: 'bottom left',
      });
      return { ok: true, via: 'browserAction', tabId: actionTabId };
    }
  } catch (err) {
    console.warn('[ext] browserAction.activateClick', err && err.message);
  }

  try {
    if (actionPopupWin && !actionPopupWin.isDestroyed()) {
      actionPopupWin.close();
    }
  } catch {}
  actionPopupWin = null;

  const anchor = opts?.anchorRect || null;
  let x;
  let y;
  try {
    const pb = parent.getBounds();
    if (anchor && typeof anchor.x === 'number') {
      x = Math.round(pb.x + anchor.x + (anchor.width || 0) / 2 - 180);
      y = Math.round(pb.y + anchor.y + (anchor.height || 28) + 8);
    } else {
      x = Math.round(pb.x + pb.width - 400);
      y = Math.round(pb.y + 80);
    }
    const disp = screen.getDisplayMatching(pb);
    const wa = disp.workArea;
    x = Math.min(Math.max(wa.x + 8, x), wa.x + wa.width - 360);
    y = Math.min(Math.max(wa.y + 8, y), wa.y + wa.height - 200);
  } catch {}

  const win = new BrowserWindow({
    width: 360,
    height: 520,
    x,
    y,
    show: false,
    frame: true,
    autoHideMenuBar: true,
    parent,
    modal: false,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    backgroundColor: extensionWindowBackground(),
    webPreferences: {
      ...EXTENSION_PAGE_PREFS,
      session: mainSession(),
    },
  });
  actionPopupWin = win;
  win.on('closed', () => {
    if (actionPopupWin === win) actionPopupWin = null;
  });

  wireExtensionWindow(win);
  wireTabCaptureVolumeBridge(win.webContents, Number.isFinite(guestHint) ? guestHint : actionTabId, mainSession(), activeGuestTab);
  try {
    try {
      await win.loadURL(url);
    } catch (crxErr) {
      if (!fs.existsSync(filePopup)) throw crxErr;
      console.warn('[ext] chrome-extension popup failed, file fallback', crxErr && crxErr.message);
      await win.loadFile(filePopup);
    }
    win.show();
    try {
      win.focus();
    } catch {}
    return { ok: true, url };
  } catch (err) {
    try {
      if (!win.isDestroyed()) win.close();
    } catch {}
    return {
      ok: false,
      error: tr('main.ext.popupFailed', { err: String(err?.message || err) }),
    };
  }
}

const windowOf = (event) => require('electron').BrowserWindow.fromWebContents(event.sender);

function register(ipcMain, wrapApp, wrapAppOrGuest) {
  const wrapAnyGuest = typeof wrapAppOrGuest === 'function' ? wrapAppOrGuest : wrapApp;
  // Guests may only call from the Web Store page (preload gates too; this is the main-side check).
  const wrapGuestOk = (fn) =>
    wrapAnyGuest((e, ...args) => {
      const wc = e?.sender;
      if (wc?.getType?.() === 'webview' && !isChromeWebStoreUrl(wc.getURL())) {
        throw new Error('IPC rejected: sender is not the Chrome Web Store');
      }
      return fn(e, ...args);
    });

  ipcMain.handle(
    'shell:extensions-list',
    wrapGuestOk(() => ({ ok: true, extensions: list(), uiLocale: getAppLocale() })),
  );
  ipcMain.handle('shell:extensions-loaded', wrapApp(() => loadedAtStart.then(() => true)));
  ipcMain.handle('shell:extensions-install-folder', wrapApp(async (e) => {
    const { BrowserWindow } = require('electron');
    const parent = BrowserWindow.fromWebContents(e.sender);
    return friendlyResult(await pickAndInstall(parent));
  }));
  ipcMain.handle(
    'shell:extensions-install-store',
    wrapGuestOk(async (e, input) => {
      const id = parseChromeStoreId(input);
      if (!id) return { ok: false, error: tr('main.ext.enterId') };
      // Guest (Chrome Web Store): in-chrome bar confirm, not an OS dialog
      try {
        const wc = e?.sender;
        const isGuest =
          wc && !wc.isDestroyed() && typeof wc.getType === 'function' && wc.getType() === 'webview';
        if (isGuest) {
          let sourceUrl = '';
          let name = '';
          try {
            sourceUrl = typeof wc.getURL === 'function' ? wc.getURL() : '';
            name = String(wc.getTitle?.() || '')
              .replace(/\s*[-–—]\s*Chrome Web Store\s*$/i, '')
              .trim();
          } catch {}
          const allowed = await askInstallConfirm({ extensionId: id, sourceUrl, name });
          if (!allowed) return { ok: false, canceled: true };
        }
      } catch (err) {
        console.warn('[ext] install confirm', err && err.message);
        return { ok: false, error: tr('main.ext.confirmFailed') };
      }
      return friendlyResult(await installFromStore(id));
    }),
  );
  ipcMain.handle(
    'shell:extensions-install-respond',
    wrapApp((_e, askId, allow) => respondInstallAsk(String(askId || ''), Boolean(allow))),
  );
  ipcMain.handle('shell:extensions-set-enabled', wrapApp((_e, id, enabled) => setEnabled(String(id || ''), enabled)));
  ipcMain.handle('shell:extensions-set-pinned', wrapApp((_e, id, pinned) => setPinned(String(id || ''), pinned)));
  ipcMain.handle('shell:extensions-remove', wrapApp((_e, id) => remove(String(id || ''))));
  ipcMain.handle(
    'shell:extensions-update',
    wrapApp(async (_e, id) => friendlyResult(await updateFromStore(String(id || '')))),
  );
  ipcMain.handle(
    'shell:extensions-open-action',
    wrapApp((e, id, opts) =>
      openAction(String(id || ''), opts && typeof opts === 'object' ? opts : {}, windowOf(e)),
    ),
  );
  ipcMain.handle(
    'shell:extensions-open-options',
    wrapApp((e, id) => openOptions(String(id || ''), windowOf(e))),
  );
  ipcMain.handle(
    'shell:extensions-select-tab',
    wrapApp((_e, webContentsId) => {
      try {
        const { webContents } = require('electron');
        const wc = webContents.fromId(Number(webContentsId));
        if (wc && !wc.isDestroyed() && chromeExtApi && wc.session === mainSession()) {
          chromeExtApi.selectTab(wc);
          return { ok: true };
        }
      } catch (err) {
        console.warn('[ext] selectTab', err);
      }
      return { ok: false };
    }),
  );
}

let chromeExtApi = null;
let openUrlHandler = null;
let getMainWindow = null;
let isNormalWindow = null;

function tabWindow(windowId) {
  const { BrowserWindow } = require('electron');
  const asked = windowId > 0 ? BrowserWindow.fromId(windowId) : null;
  const own = [...pageWindows.values()].includes(asked) ? asked.getParentWindow() : asked;
  const win = own && isNormalWindow?.(own) ? own : getMainWindow?.();
  return win && !win.isDestroyed() ? win : null;
}

const waitingForGuest = [];
function nextGuest(win) {
  return new Promise((resolve, reject) => {
    const entry = { win, resolve };
    waitingForGuest.push(entry);
    setTimeout(() => {
      const i = waitingForGuest.indexOf(entry);
      if (i >= 0) waitingForGuest.splice(i, 1);
      reject(new Error('The tab did not open'));
    }, 10_000).unref?.();
  });
}

function initChromeApi(opts = {}) {
  openUrlHandler = typeof opts.onOpenUrl === 'function' ? opts.onOpenUrl : null;
  getMainWindow = typeof opts.getMainWindow === 'function' ? opts.getMainWindow : null;
  isNormalWindow = typeof opts.isNormalWindow === 'function' ? opts.isNormalWindow : null;
  if (chromeExtApi) return chromeExtApi;
  try {
    const { ElectronChromeExtensions } = require('electron-chrome-extensions');
    const ses = mainSession();
    try {
      ElectronChromeExtensions.handleCRXProtocol(ses);
    } catch (err) {
      console.warn('[ext] handleCRXProtocol main', err && err.message);
    }
    try {
      ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);
    } catch (err) {
      console.warn('[ext] handleCRXProtocol default', err && err.message);
    }
    serveInstallEvents(ses);
    // Before the library registers its own preload: they run in this order.
    for (const type of ['frame', 'service-worker']) {
      ses.registerPreloadScript({
        type,
        id: `vio-extension-${type}`,
        filePath: path.join(__dirname, 'extension-preload.cjs'),
      });
    }
    chromeExtApi = new ElectronChromeExtensions({
      license: 'GPL-3.0',
      session: ses,
      createTab: async (details) => {
        const win = tabWindow(details?.windowId);
        if (!win) throw new Error('no window');
        const url = details?.url || 'about:blank';
        if (isExtensionPage(url)) {
          const page = await openPageWindow(url, win);
          return [page.webContents, page];
        }
        // The page's own webContents, not the browser UI: as a "tab" of the extension the UI could be
        // reloaded or sent to another address by chrome.tabs.
        const guest = nextGuest(win);
        openUrlHandler?.(url, { background: details?.active === false, window: win });
        return [await guest, win];
      },
      selectTab: (tab, win) => {
        if (!win || win.isDestroyed() || !tab || tab.isDestroyed() || tab.getType() !== 'webview') return;
        win.webContents.send('shell:extensions-activate-tab', { webContentsId: tab.id });
      },
      removeTab: (tab, win) => {
        if (!tab || tab.isDestroyed()) return;
        if (tab.getType() === 'webview') {
          if (win && !win.isDestroyed()) {
            win.webContents.send('shell:extensions-close-tab', { webContentsId: tab.id });
          }
        } else if (win && !win.isDestroyed() && [...pageWindows.values()].includes(win)) win.close();
      },
      createWindow: async (details) => {
        const url = [details?.url].flat().find((u) => typeof u === 'string');
        if (isExtensionPage(url)) return openPageWindow(url, getMainWindow?.() || null, details);
        return opts.createWindow(url);
      },
      removeWindow: (bw) => {
        try {
          if (bw && !bw.isDestroyed()) bw.close();
        } catch {}
      },
      requestPermissions: askExtensionPermissions,
    });
    chromeExtApi.api.browserAction.activateContextMenu = showIconMenu;
    try {
      chromeExtApi.on('browser-action-popup-created', (popup) => {
        try {
          if (popup?.browserWindow && !popup.browserWindow.isDestroyed()) {
            popup.browserWindow.setBackgroundColor(extensionWindowBackground());
            wireExtensionWindow(popup.browserWindow);
            let guestId = null;
            try {
              const active = chromeExtApi.ctx?.store?.getActiveTabOfCurrentWindow?.();
              if (active && !active.isDestroyed()) guestId = active.id;
            } catch {}
            wireTabCaptureVolumeBridge(popup.browserWindow.webContents, guestId, mainSession(), activeGuestTab);
          }
        } catch {}
      });
    } catch {}
    flushPendingGuestTabs();
    rescanGuestTabs();
    console.log('[ext] electron-chrome-extensions ready');
  } catch (err) {
    console.warn('[ext] electron-chrome-extensions unavailable', err && err.message);
    chromeExtApi = null;
  }
  return chromeExtApi;
}

// An extension asks for more than it was installed with. The answer is kept, so it asks once.
async function askExtensionPermissions(extension, request) {
  const rec = records.find((r) => [r.id, r.chromeId, loadedMain.get(r.id)?.id].includes(extension?.id));
  const wanted = extraPermissions(extension?.manifest, rec?.granted, request);
  if (!wanted.length) return true;
  const { dialog, BrowserWindow } = require('electron');
  const parent = BrowserWindow.getFocusedWindow() || getMainWindow?.();
  const options = {
    type: 'question',
    buttons: [tr('main.ext.permAllow'), tr('main.ext.permDeny')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: 'Vio',
    message: tr('main.ext.permAsk', { name: String(extension?.name || '').slice(0, 80) }),
    detail: wanted.slice(0, 20).join('\n'),
  };
  const ask = parent && !parent.isDestroyed() ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  if ((await ask).response !== 0) return false;
  if (rec) {
    rec.granted = [...new Set([...(rec.granted || []), ...wanted])];
    saveStore();
  }
  return true;
}

// Right click on an extension icon. Replaces the library's English menu, which could not hide the icon.
function showIconMenu({ extensionId, anchorRect }) {
  const { Menu } = require('electron');
  const rec = records.find((r) => [r.id, r.chromeId, loadedMain.get(r.id)?.id].includes(extensionId));
  if (!rec) return;
  const row = list().find((x) => x.id === rec.id);
  const own = chromeExtApi.ctx.store.buildMenuItems(extensionId, 'browser_action');
  const menu = Menu.buildFromTemplate([
    { label: row.name.replace(/&/g, '&&'), enabled: false },
    { type: 'separator' },
    ...own,
    ...(own.length ? [{ type: 'separator' }] : []),
    { label: tr('main.ext.menuOptions'), enabled: Boolean(row.hasOptions), click: () => void openOptions(rec.id) },
    { label: tr('main.ext.menuHide'), click: () => void setPinned(rec.id, false) },
    { type: 'separator' },
    { label: tr('main.ext.menuManage'), click: () => openUrlHandler?.('about:extensions', {}) },
  ]);
  menu.popup({ x: Math.floor(anchorRect.x), y: Math.floor(anchorRect.y + anchorRect.height) });
}

// Register a guest webContents as a chrome.tabs tab (never Tor).
function trackGuestTab(guestWc, hostWin, opts = {}) {
  if (!guestWc || guestWc.isDestroyed()) return;
  if (opts.tor) return;
  // Extensions run in persist:main. Private and Tor pages are never shown to them as tabs.
  if (guestWc.session !== mainSession()) return;
  if (!chromeExtApi) {
    pendingGuestTabs.push({ guest: guestWc, host: hostWin || null, tor: Boolean(opts.tor) });
    return;
  }
  if (guestWc.__djxxrExtTab) {
    try {
      chromeExtApi.selectTab?.(guestWc, hostWin);
    } catch {}
    return;
  }
  try {
    if (hostWin && !hostWin.isDestroyed()) {
      require('../windows/window-events.cjs').patchWindow(hostWin);
      try {
        require('../windows/webcontents-events.cjs').patchWebContents(hostWin.webContents);
      } catch {}
    }
    require('../windows/webcontents-events.cjs').patchWebContents(guestWc);
    chromeExtApi.addTab(guestWc, hostWin);
    guestWc.__djxxrExtTab = true;
    const waiting = waitingForGuest.findIndex((w) => w.win === hostWin);
    if (waiting >= 0) waitingForGuest.splice(waiting, 1)[0].resolve(guestWc);
    // Extensions see a tab start or stop playing sound.
    guestWc.on('audio-state-changed', () => guestWc.emit('tab-updated'));
  } catch (err) {
    console.warn('[ext] addTab', err && err.message);
  }
}

function getContextMenuItems(guestWc, params) {
  if (!chromeExtApi || !guestWc) return [];
  try {
    return chromeExtApi.getContextMenuItems(guestWc, params) || [];
  } catch {
    return [];
  }
}

module.exports = {
  loadedAtStart,
  init,
  list,
  installFromFolder,
  installFromArchive,
  installFromStore,
  updateFromStore,
  pickAndInstall,
  setEnabled,
  setPinned,
  remove,
  openAction,
  register,
  unpackedRoot,
  initChromeApi,
  trackGuestTab,
  getContextMenuItems,
  getChromeApi: () => chromeExtApi,
  setInstallAskHandler,
  respondInstallAsk,
  setChangedListener,
  checkUpdatesInBackground,
  compareVersions,
  storeIdOf,
};
