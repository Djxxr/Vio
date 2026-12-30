'use strict';

const { ipcMain } = require('electron');
const C = require('./channels.cjs');
const { mayQuit } = require('../windows/unsaved.cjs');
const updater = require('../system/updater.cjs');

function register({ wrapApp }) {
  ipcMain.handle(
    C.UPDATE_CHECK,
    wrapApp(() => updater.checkForUpdates()),
  );
  ipcMain.handle(
    C.UPDATE_DOWNLOAD,
    wrapApp(() => updater.downloadUpdate()),
  );
  ipcMain.handle(
    C.UPDATE_SKIP,
    wrapApp((_e, version) => updater.skipVersion(version)),
  );
  ipcMain.handle(
    C.UPDATE_INSTALL,
    wrapApp(async () => ((await mayQuit()) ? updater.installDownloaded() : { ok: false })),
  );
  ipcMain.handle(
    C.UPDATE_STATUS,
    wrapApp(() => updater.getStatus()),
  );
}

module.exports = { register };
