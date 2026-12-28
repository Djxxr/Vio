'use strict';

const { t: tr } = require('../lib/locale.cjs');

const path = require('node:path');
const { app, dialog, BrowserWindow } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const C = require('./channels.cjs');

/**
 * Bookmarks: disk store (djxxr-bookmarks.json) + profile import + HTML export.
 */
function register(deps) {
  const { ipcMain, wrapApp, bookmarksImport, bookmarks, appWindows } = deps;

  ipcMain.handle(C.BOOKMARKS_DISCOVER_PROFILES, wrapApp(() => bookmarksImport.discoverProfiles()));
  ipcMain.handle(
    C.BOOKMARKS_READ_PROFILE,
    wrapApp((_e, profilePath) => bookmarksImport.readProfileBookmarks(profilePath)),
  );

  ipcMain.handle(C.BOOKMARKS_GET, wrapApp(() => bookmarks.getAll()));
  ipcMain.handle(
    C.BOOKMARKS_REPLACE,
    wrapApp((e, payload) => {
      const res = bookmarks.replaceAll(payload && typeof payload === 'object' ? payload : {});
      // Each window sends its whole list, so the others must have the current one.
      for (const win of appWindows) {
        if (win.isDestroyed() || win.webContents === e.sender) continue;
        win.webContents.send(C.BOOKMARKS_CHANGED, { bookmarks: res.bookmarks, folders: res.folders });
      }
      return res;
    }),
  );
  ipcMain.handle(
    C.BOOKMARKS_MIGRATE,
    wrapApp((_e, payload) =>
      bookmarks.migrateFromLegacy(payload && typeof payload === 'object' ? payload : {}),
    ),
  );

  /** Save Netscape/HTML (or any text) bookmarks export atomically (temp + rename). */
  ipcMain.handle(
    C.BOOKMARKS_SAVE_EXPORT,
    wrapApp(async (event, html, opts) => {
      const content = typeof html === 'string' ? html : '';
      if (!content) return { ok: false, error: 'empty' };
      const parent = BrowserWindow.fromWebContents(event.sender);
      let filePath = opts && typeof opts.forcePath === 'string' ? opts.forcePath : null;
      if (!filePath) {
        const dlg = await dialog.showSaveDialog(parent || undefined, {
          title: tr('main.exportBookmarks'),
          defaultPath: path.join(app.getPath('downloads'), 'bookmarks.html'),
          filters: [
            { name: 'HTML', extensions: ['html', 'htm'] },
            { name: tr('menu.filterAllFiles'), extensions: ['*'] },
          ],
        });
        if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
        filePath = dlg.filePath;
      }
      try {
        writeAtomicSync(filePath, content, 'utf8');
        return { ok: true, filePath };
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    }),
  );
}

module.exports = { register };
