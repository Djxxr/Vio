'use strict';

const { t: tr } = require('../lib/locale.cjs');

const fs = require('node:fs');
const path = require('node:path');
const { dataFile } = require('../lib/data-file.cjs');
const os = require('node:os');
const { writeAtomicSync, keepCorruptCopy } = require('../lib/atomic-write.cjs');

let app;
try {
  ({ app } = require('electron'));
} catch {
  app = null;
}

const VERSION = 1;
const FLUSH_MS = 220;
const BAR_ID = 'folder-bar';
const OTHER_ID = 'folder-other';

let rootOverride = null;

function bookmarksDir() {
  if (rootOverride) return rootOverride;
  try {
    if (app && typeof app.getPath === 'function') return app.getPath('userData');
  } catch {}
  return path.join(os.tmpdir(), 'djxxr-bookmarks');
}

function storePath() {
  return dataFile(bookmarksDir(), 'bookmarks.json');
}

let store = null;
let dirty = false;
let flushTimer = null;

function defaultFolders() {
  return [
    { id: BAR_ID, title: tr('folders.bookmarksBar') },
    { id: OTHER_ID, title: tr('folders.otherBookmarks') },
  ];
}

function ensureDefaults(data) {
  const folders = Array.isArray(data.folders) ? [...data.folders] : [];
  for (const def of defaultFolders()) {
    if (!folders.some((f) => f.id === def.id)) folders.unshift(def);
  }
  return {
    version: VERSION,
    bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
    folders,
  };
}

function load() {
  if (store) return store;
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    store = ensureDefaults(JSON.parse(text));
  } catch {
    keepCorruptCopy(storePath());
    store = ensureDefaults({ bookmarks: [], folders: [] });
  }
  return store;
}

function scheduleFlush() {
  dirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushNow();
  }, FLUSH_MS);
}

function flushNow() {
  if (!dirty || !store) return;
  dirty = false;
  try {
    fs.mkdirSync(bookmarksDir(), { recursive: true });
    writeAtomicSync(storePath(), `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  } catch (err) {
    console.warn('[bookmarks] save', err && err.message);
    dirty = true;
  }
}

function getAll() {
  const s = load();
  return { ok: true, bookmarks: s.bookmarks, folders: s.folders };
}

const watchers = new Set();

function replaceAll(payload) {
  const s = load();
  const before = { bookmarks: s.bookmarks, folders: s.folders };
  if (Array.isArray(payload?.bookmarks)) s.bookmarks = payload.bookmarks;
  if (Array.isArray(payload?.folders)) s.folders = payload.folders;
  store = ensureDefaults(s);
  scheduleFlush();
  for (const tell of watchers) tell(before, { bookmarks: store.bookmarks, folders: store.folders });
  return getAll();
}

function migrateFromLegacy(payload) {
  const s = load();
  const hasDisk = s.bookmarks.length > 0 || s.folders.some((f) => f.id !== BAR_ID && f.id !== OTHER_ID);
  if (hasDisk) return { ok: true, migrated: false, ...getAll() };
  const bookmarks = Array.isArray(payload?.bookmarks) ? payload.bookmarks : [];
  const folders = Array.isArray(payload?.folders) ? payload.folders : [];
  if (!bookmarks.length && folders.length <= 2) {
    return { ok: true, migrated: false, ...getAll() };
  }
  store = ensureDefaults({ bookmarks, folders });
  dirty = true;
  flushNow();
  return { ok: true, migrated: true, ...getAll() };
}

function _setRootForTests(dir) {
  rootOverride = dir || null;
  store = null;
  dirty = false;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

module.exports = {
  getAll,
  replaceAll,
  /** `tell(before, after)` with every change. */
  watch: (tell) => void watchers.add(tell),
  migrateFromLegacy,
  flushNow,
  load,
  _setRootForTests,
  BAR_ID,
  OTHER_ID,
};
