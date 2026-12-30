'use strict';

const { BrowserWindow } = require('electron');

const STEP = 0.1;

/** In a window that a page opened these belong to it. Sent on, they closed or reloaded the tab behind it. */
const ACTIONS = {
  close: (wc) => BrowserWindow.fromWebContents(wc)?.close(),
  reload: (wc) => wc.reload(),
  hardReload: (wc) => wc.reloadIgnoringCache(),
  back: (wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack(),
  forward: (wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward(),
  print: (wc) => wc.print({ printBackground: true }),
  zoomIn: (wc) => zoom(wc, STEP),
  zoomOut: (wc) => zoom(wc, -STEP),
  zoomReset: (wc) => wc.setZoomFactor(1),
  devtools: (wc) => wc.openDevTools({ mode: 'detach' }),
  // There is no bar for these here, and the tab behind would answer instead.
  none: () => {},
};

function zoom(wc, by) {
  wc.setZoomFactor(Math.min(5, Math.max(0.25, wc.getZoomFactor() + by)));
}

function actionFor({ key, ctrl, meta, shift, alt }) {
  const mod = ctrl || meta;
  const k = String(key).toLowerCase();
  if (alt && !mod && !shift) return { arrowleft: 'back', arrowright: 'forward', d: 'none' }[k];
  if (alt) return undefined;
  if (k === 'f5') return mod || shift ? 'hardReload' : 'reload';
  if (k === 'f12') return 'devtools';
  if (!mod) return /^(f3|f6)$/.test(k) ? 'none' : undefined;
  if (k === '+' || k === '=') return 'zoomIn';
  if (shift) return { r: 'hardReload', i: 'devtools', x: 'none' }[k];
  return {
    w: 'close',
    f4: 'close',
    r: 'reload',
    p: 'print',
    '-': 'zoomOut',
    0: 'zoomReset',
    d: 'none',
    f: 'none',
    h: 'none',
    j: 'none',
    k: 'none',
    l: 'none',
    s: 'none',
    u: 'none',
    ',': 'none',
  }[k];
}

/** True when the shortcut was for this window. */
function run(wc, input) {
  const action = actionFor(input);
  if (!action) return false;
  ACTIONS[action](wc);
  return true;
}

module.exports = { run, actionFor, zoom, STEP };
