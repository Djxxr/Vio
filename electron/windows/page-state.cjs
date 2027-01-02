'use strict';

// What a tab shows about its page: sound, the microphone and the camera, and that it stopped answering.

const { ipcMain } = require('electron');
const C = require('../ipc/channels.cjs');

const states = new WeakMap();

// Electron passes on the whole list with every new icon, so a page that keeps adding them froze all of
// Vio within a second. A real page names a few.
const ICONS_MAX = 400;

function tell(wc, patch) {
  const old = states.get(wc) || {};
  const next = { ...old, ...patch };
  if (Object.keys(patch).every((key) => Boolean(old[key]) === Boolean(patch[key]))) return;
  states.set(wc, next);
  const host = wc.hostWebContents;
  if (host && !host.isDestroyed()) {
    host.send(C.PAGE_STATE, { webContentsId: wc.id, ...patch });
  }
}

function attach(wc) {
  wc.on('audio-state-changed', (event) => tell(wc, { audible: event.audible }));
  // Electron leaves the zoom to the program.
  wc.on('zoom-changed', (_event, direction) => {
    const host = wc.hostWebContents;
    if (host && !host.isDestroyed()) {
      host.send(C.PAGE_ZOOM, { webContentsId: wc.id, out: direction === 'out' });
    }
  });
  wc.on('unresponsive', () => tell(wc, { hung: true }));
  wc.on('responsive', () => tell(wc, { hung: false }));
  wc.on('did-navigate', () => tell(wc, { mic: false, camera: false, hung: false }));
  wc.on('page-favicon-updated', (_event, icons) => {
    if (icons.length > ICONS_MAX && !wc.isCrashed()) wc.forcefullyCrashRenderer();
  });
  wc.on('render-process-gone', () =>
    tell(wc, { mic: false, camera: false, hung: false, audible: false }),
  );
}

function register() {
  ipcMain.on(C.PAGE_CAPTURE, (event, on) => {
    if (event.senderFrame !== event.sender.mainFrame) return;
    tell(event.sender, { mic: on?.audio === true, camera: on?.video === true });
  });
}

module.exports = { attach, register };
