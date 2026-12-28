'use strict';

const fs = require('node:fs');
const C = require('./channels.cjs');

let browserActionSource = null;
function readBrowserActionSource() {
  if (browserActionSource == null) {
    try {
      browserActionSource = fs.readFileSync(
        require.resolve('electron-chrome-extensions/browser-action'),
        'utf8',
      );
    } catch (err) {
      console.warn('[ext] browser-action source', err && err.message);
      browserActionSource = '';
    }
  }
  return browserActionSource;
}

function register(deps) {
  const { ipcMain, wrapApp, wrapAppOrGuest, extensions, appWindows, BrowserWindow } = deps;
  extensions.register(ipcMain, wrapApp, wrapAppOrGuest);

  // The app preload is sandboxed and cannot require npm packages, so
  // require('electron-chrome-extensions/browser-action') always failed and pinned extension icons never
  // showed.
  ipcMain.on(C.EXTENSIONS_BROWSER_ACTION_SOURCE, (event) => {
    let ok = false;
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      ok = Boolean(win && appWindows.has(win) && event.sender === win.webContents);
    } catch {
      ok = false;
    }
    event.returnValue = ok ? readBrowserActionSource() : '';
  });
}

module.exports = { register };
