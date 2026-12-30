'use strict';

// Runs before the scripts of every https page: what the page may still ask for, and the devices chosen in
// the settings. See permission-state.cjs and media/prefer-devices.cjs.
const { ipcRenderer, contextBridge } = require('electron');

if (window.location.protocol === 'https:') {
  try {
    const code = ipcRenderer.sendSync('shell:page-start');
    if (code) {
      contextBridge.executeInMainWorld({
        func: new Function('notificationClicked', 'captureChanged', 'askForFiles', code),
        args: [
          () => ipcRenderer.send('shell:notification-clicked'),
          (audio, video) => ipcRenderer.send('shell:page-capture', { audio, video }),
          () => ipcRenderer.invoke('shell:file-access-ask'),
        ],
      });
    }
  } catch (err) {
    console.warn('[page]', err && err.message);
  }
}
