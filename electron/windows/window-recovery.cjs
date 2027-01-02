'use strict';

// A window of Vio is a page too, and its process can die: no memory left, a fault in a graphics driver.
// What stayed was an empty frame with every tab gone. The window loads again and gets its tabs back.
const TRIES = 3;
const PER_MS = 60_000;

/**
 * @param {Electron.BrowserWindow} win
 * @param {{ meta: () => object, lastTabs: () => object | null, quitting: () => boolean }} of
 */
function recover(win, { meta, lastTabs, quitting }) {
  let times = [];
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || win.isDestroyed() || quitting()) return;
    const now = Date.now();
    times = times.filter((t) => now - t < PER_MS);
    if (times.length >= TRIES) return;
    times.push(now);
    console.warn('[window] its process is gone:', reason);
    meta().recovered = lastTabs();
    win.webContents.reload();
  });
}

module.exports = { recover };
