'use strict';

const { dialog, BrowserWindow } = require('electron');
const C = require('./channels.cjs');

function register(deps) {
  const { ipcMain, wrapApp, downloads, windowMode, appWindows } = deps;

  const viewFor = (wc) => windowMode.privateSessionOf(windowMode.getMetaForWebContents(wc));
  downloads.setPushHandler(() => {
    for (const win of appWindows) {
      if (win.isDestroyed()) continue;
      win.webContents.send(C.DOWNLOADS_CHANGED, downloads.list(viewFor(win.webContents)));
    }
  });

  ipcMain.handle(
    C.DOWNLOADS_LIST,
    wrapApp((e) => downloads.list(viewFor(e.sender))),
  );
  ipcMain.handle(
    C.DOWNLOADS_CONFIG,
    wrapApp((_e, next) => {
      if (next && typeof next === 'object') return downloads.setConfig(next);
      return downloads.getConfig();
    }),
  );
  ipcMain.handle(
    C.DOWNLOADS_PICK_FOLDER,
    wrapApp(async (event) => {
      const { filePaths } = await dialog.showOpenDialog(
        BrowserWindow.fromWebContents(event.sender),
        {
          properties: ['openDirectory', 'createDirectory'],
        },
      );
      return filePaths[0] || '';
    }),
  );
  ipcMain.handle(
    C.DOWNLOADS_PAUSE,
    wrapApp((_e, id) => downloads.pause(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_RESUME,
    wrapApp((_e, id) => downloads.resume(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_CANCEL,
    wrapApp((_e, id) => downloads.cancel(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_REMOVE,
    wrapApp((_e, id) => downloads.remove(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_CLEAR,
    wrapApp((e) => downloads.clearCompleted(viewFor(e.sender))),
  );
  ipcMain.handle(
    C.DOWNLOADS_OPEN,
    wrapApp((_e, id) => downloads.openFile(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_TRASH,
    wrapApp((_e, id) => downloads.trashFile(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_ICON,
    wrapApp((_e, id) => downloads.fileIcon(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_SHOW,
    wrapApp((_e, id) => downloads.showInFolder(String(id || ''))),
  );
  ipcMain.handle(
    C.DOWNLOADS_DRAG,
    wrapApp((_e, id) => downloads.startDrag(String(id || ''))),
  );
}

module.exports = { register };
