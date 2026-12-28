'use strict';

// Registered only while fingerprint protection is on. Runs before the scripts of the page.
const { ipcRenderer, contextBridge } = require('electron');

if (/^https?:$/.test(window.location.protocol)) {
  try {
    const code = ipcRenderer.sendSync('shell:page-noise', window.location.href);
    if (code) contextBridge.executeInMainWorld({ func: new Function(code) });
  } catch (err) {
    console.warn('[privacy] page noise', err && err.message);
  }
}
