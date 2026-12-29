'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, dialog, BrowserWindow } = require('electron');
const { t } = require('../lib/locale.cjs');
const { writeAtomic } = require('../lib/atomic-write.cjs');
const vioCopy = require('../data/vio-copy.cjs');
const C = require('./channels.cjs');

function register(deps) {
  const {
    ipcMain,
    wrapApp,
    bookmarks,
    notes,
    history,
    passwords,
    extensions,
    windowMode,
    appWindows,
  } = deps;
  /** The copy that was opened with its password and waits for the answer what to restore. */
  let opened = null;
  let picked = null;

  /** What was here before the last restore. Never on the disk, so it ends with Vio. */
  let before = null;

  const normal = (fn) =>
    wrapApp(async (event, ...args) => {
      if (windowMode.getMetaForWebContents(event.sender).mode !== 'normal') return { ok: false };
      return fn(event, ...args);
    });

  function present(settings, withHistory) {
    const { bookmarks: marks, folders } = bookmarks.getAll();
    return {
      createdAt: Date.now(),
      version: app.getVersion(),
      settings,
      bookmarks: marks,
      folders,
      notes: notes.all(),
      history: withHistory ? history.all() : [],
      extensions: extensions
        .list()
        .filter((x) => x.canUpdate)
        .map((x) => ({ id: x.chromeId || x.id, name: x.name })),
      vault: passwords.vaultFile(),
    };
  }

  function put(parts, want) {
    if (want.bookmarks) {
      bookmarks.replaceAll({ bookmarks: parts.bookmarks, folders: parts.folders });
      bookmarks.flushNow();
    }
    if (want.notes) notes.replaceAll(parts.notes);
    if (want.history) history.replaceAll(parts.history);
    if (want.passwords) passwords.replaceVault(parts.vault);
  }

  function tellWindows(want) {
    if (!want.bookmarks) return;
    const { bookmarks: marks, folders } = bookmarks.getAll();
    for (const win of appWindows) {
      if (!win.isDestroyed())
        win.webContents.send(C.BOOKMARKS_CHANGED, { bookmarks: marks, folders });
    }
  }

  ipcMain.handle(
    C.COPY_CREATE,
    normal(async (event, { password, withHistory, settings } = {}) => {
      const problem = await passwords.masterProblem(password);
      if (problem) return { ok: false, error: problem };
      const day = new Date().toISOString().slice(0, 10);
      const { canceled, filePath } = await dialog.showSaveDialog(
        BrowserWindow.fromWebContents(event.sender),
        {
          title: t('main.copySave'),
          defaultPath: path.join(app.getPath('documents'), `Vio ${day}.viocopy`),
          filters: [{ name: 'Vio', extensions: ['viocopy'] }],
        },
      );
      if (canceled || !filePath) return { ok: false, canceled: true };
      const parts = present(
        settings && typeof settings === 'object' ? settings : null,
        withHistory,
      );
      const file = await vioCopy.seal(parts, password);
      // Read back before anyone counts on it.
      await vioCopy.open(file, password);
      await writeAtomic(filePath, file);
      return { ok: true, name: path.basename(filePath) };
    }),
  );

  ipcMain.handle(
    C.COPY_PICK,
    normal(async (event) => {
      opened = null;
      picked = null;
      const { canceled, filePaths } = await dialog.showOpenDialog(
        BrowserWindow.fromWebContents(event.sender),
        {
          title: t('main.copyOpen'),
          properties: ['openFile'],
          filters: [{ name: 'Vio', extensions: ['viocopy'] }],
        },
      );
      if (canceled || !filePaths[0]) return { ok: false, canceled: true };
      if (fs.statSync(filePaths[0]).size > vioCopy.MAX_FILE) return { ok: false, code: 'format' };
      picked = fs.readFileSync(filePaths[0]);
      return { ok: true, name: path.basename(filePaths[0]) };
    }),
  );

  ipcMain.handle(
    C.COPY_UNLOCK,
    normal(async (_event, password) => {
      if (!picked) return { ok: false, code: 'format' };
      try {
        opened = await vioCopy.open(picked, String(password || ''));
      } catch (err) {
        return { ok: false, code: err.code || 'format' };
      }
      return {
        ok: true,
        createdAt: opened.createdAt,
        version: opened.version,
        bookmarks: opened.bookmarks.length,
        notes: opened.notes.length,
        history: opened.history.length,
        passwords: passwords.vaultCount(opened.vault),
        extensions: opened.extensions,
        settings: opened.settings,
      };
    }),
  );

  ipcMain.handle(
    C.COPY_RESTORE,
    normal((_event, want, settingsNow) => {
      if (!opened || !want || typeof want !== 'object') return { ok: false };
      const parts = opened;
      const take = { ...want, passwords: Boolean(want.passwords && parts.vault) };
      const old = { ...present(settingsNow, take.history), want: take };
      try {
        put(parts, take);
      } catch (err) {
        put(old, take);
        return { ok: false, error: String(err.message || err) };
      }
      before = old;
      tellWindows(take);
      opened = null;
      picked = null;
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.COPY_CAN_UNDO,
    normal(() => ({ ok: Boolean(before) })),
  );
  ipcMain.handle(
    C.COPY_UNDO,
    normal(() => {
      if (!before) return { ok: false };
      const { want, settings } = before;
      put(before, want);
      tellWindows(want);
      before = null;
      return { ok: true, settings: want.settings || want.protection ? settings : null };
    }),
  );
}

module.exports = { register };
