'use strict';

// Pages that warn about changes that were not saved. Electron asks nobody: a link on such a page simply
// did nothing, and closing its tab threw the text away.

const { dialog, BrowserWindow, webContents } = require('electron');
const { t: tr } = require('../lib/locale.cjs');
const { lastGesture } = require('../security/popups.cjs');

/** A page that does not answer cannot be saved in either. */
const ANSWER = 700;

/** Runs in the page and in every frame of it. Like Chrome, only pages that somebody touched may object. */
const PROBE = `(() => {
  try {
    if (!navigator.userActivation.hasBeenActive) return false;
    const e = document.createEvent('BeforeUnloadEvent');
    e.initEvent('beforeunload', false, true);
    dispatchEvent(e);
    return e.defaultPrevented || (typeof e.returnValue === 'string' && e.returnValue !== '');
  } catch {
    return false;
  }
})()`;

const loadedAt = new WeakMap();

function isTouched(wc) {
  return lastGesture(wc) > (loadedAt.get(wc) || 0);
}

async function objects(wc) {
  if (!wc || wc.isDestroyed() || !isTouched(wc) || wc.isCrashed()) return false;
  const frames = wc.mainFrame.framesInSubtree.filter((f) => /^(https?|file):/i.test(f.url));
  const answers = Promise.all(
    frames.map((f) =>
      f.executeJavaScript(PROBE).then(
        (v) => v === true,
        () => false,
      ),
    ),
  ).then((list) => list.includes(true));
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, ANSWER, false)));
  const result = await Promise.race([answers, late]);
  clearTimeout(timer);
  return result;
}

function box(wcs, action) {
  let site = '';
  try {
    site = new URL(wcs[0].getURL()).host;
  } catch {}
  return {
    type: 'warning',
    buttons: [tr(`main.unsaved.${action}`), tr('main.unsaved.stay')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: 'Vio',
    message: tr('main.unsaved.title'),
    detail:
      wcs.length > 1
        ? tr('main.unsaved.many', { site, n: wcs.length - 1 })
        : tr('main.unsaved.one', { site }),
  };
}

/** Two quick clicks on the cross must not ask twice. */
const asking = new WeakSet();

/** True when the pages may be closed: they have nothing to lose, or the person agreed. */
async function mayClose(wcs, win) {
  const found = await Promise.all(wcs.map(objects));
  const list = wcs.filter((wc, i) => found[i] && !wc.isDestroyed());
  if (!list.length) return true;
  if (!win || win.isDestroyed()) return true;
  if (asking.has(win)) return false;
  asking.add(win);
  try {
    if (!win.isVisible()) win.show();
    const { response } = await dialog.showMessageBox(win, box(list, 'close'));
    return response === 0;
  } finally {
    asking.delete(win);
  }
}

const touchedPages = (win) =>
  webContents
    .getAllWebContents()
    .filter(
      (wc) =>
        !wc.isDestroyed() &&
        wc.getType() === 'webview' &&
        wc.hostWebContents === win.webContents &&
        isTouched(wc),
    );

/** Closing a window: false when it has to wait for an answer, and then `go` closes it. */
function windowMayClose(win, go) {
  if (win.__vioUnsavedChecked) return true;
  const pages = touchedPages(win);
  if (!pages.length) return true;
  void mayClose(pages, win).then((ok) => {
    if (!ok || win.isDestroyed()) return;
    win.__vioUnsavedChecked = true;
    go();
  });
  return false;
}

/** Quitting and installing an update: every window is asked before anything is closed. */
async function mayQuit() {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.__vioUnsavedChecked) continue;
    const pages = touchedPages(win);
    if (pages.length && !(await mayClose(pages, win))) {
      for (const w of BrowserWindow.getAllWindows()) w.__vioUnsavedChecked = false;
      return false;
    }
    if (!win.isDestroyed()) win.__vioUnsavedChecked = true;
  }
  return true;
}

const quitNeedsAnswer = () =>
  BrowserWindow.getAllWindows().some(
    (win) => !win.isDestroyed() && !win.__vioUnsavedChecked && touchedPages(win).length > 0,
  );

/** Leaving a page by a link, going back or reloading it, and closing a window that a page opened. */
function attach(wc) {
  wc.on('did-navigate', () => loadedAt.set(wc, Date.now()));
  wc.on('will-prevent-unload', (event) => {
    const win = BrowserWindow.fromWebContents(wc.hostWebContents || wc);
    // Electron waits for the answer only like this. The page is stopped at this point anyway.
    const answer =
      win && !win.isDestroyed() ? dialog.showMessageBoxSync(win, box([wc], 'leave')) : 0;
    if (answer === 0) event.preventDefault();
  });
}

module.exports = { attach, mayClose, objects, windowMayClose, mayQuit, quitNeedsAnswer, PROBE };
