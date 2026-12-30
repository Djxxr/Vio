'use strict';

// Runs in service workers after the preload of electron-chrome-extensions: takes back what
// extension-preload.cjs left in the workers of web pages.
const { contextBridge } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    if (!globalThis.location.href.startsWith('chrome-extension://')) delete globalThis.electron;
  },
});
