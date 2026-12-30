'use strict';

// Registered only while a microphone or a camera is chosen in the settings.
const { ipcRenderer, contextBridge } = require('electron');

if (/^https?:$/.test(window.location.protocol)) {
  try {
    const code = ipcRenderer.sendSync('shell:media-devices-page');
    if (code) contextBridge.executeInMainWorld({ func: new Function(code) });
  } catch (err) {
    console.warn('[media] devices', err && err.message);
  }
}
