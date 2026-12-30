'use strict';

// Pages that warn about changes that were not saved. Electron asks nobody: a link on such a page simply
// did nothing, and closing its tab threw the text away.

const { dialog, BrowserWindow, webContents } = require('electron');
const { t: tr } = require('../lib/locale.cjs');
const { lastGesture } = require('../security/popups.cjs');
const downloads = require('../data/downloads.cjs');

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

/** The last window takes the downloads with it. */
async function mayStopDownloads(win) {
  const n = downloads.activeCount();
  if (!n || asking.has(win)) return !n;
  asking.add(win);
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: [tr('main.unsaved.close'), tr('main.unsaved.stay')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Vio',
      message: tr('main.unsaved.downloads'),
      detail: tr('main.unsaved.downloadsDetail', { n }),
    });
    return response === 0;
  } finally {
    asking.delete(win);
  }
}

/** Not the small windows that a page opened, and not the picture of a dragged tab. */
const isAppWindow = (win) => win.__vioApp === true;
const appWindows = () =>
  BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed() && isAppWindow(win));
const needsAnswer = (win, last) =>
  !win.__vioUnsavedChecked &&
  (touchedPages(win).length > 0 || (last && downloads.activeCount() > 0));

async function mayGo(win, last) {
  const pages = touchedPages(win);
  if (pages.length && !(await mayClose(pages, win))) return false;
  return !last || win.isDestroyed() || mayStopDownloads(win);
}

/** Closing a window: false when it has to wait for an answer, and then `go` closes it. */
function windowMayClose(win, go) {
  const last = appWindows().length === 1;
  if (!needsAnswer(win, last)) return true;
  void mayGo(win, last).then((ok) => {
    if (!ok || win.isDestroyed()) return;
    win.__vioUnsavedChecked = true;
    go();
  });
  return false;
}

/** Quitting and installing an update: every window is asked before anything is closed. */
async function mayQuit() {
  const windows = appWindows();
  for (const [i, win] of windows.entries()) {
    if (win.isDestroyed()) continue;
    if (needsAnswer(win, i === 0) && !(await mayGo(win, i === 0))) {
      for (const w of windows) w.__vioUnsavedChecked = false;
      return false;
    }
    win.__vioUnsavedChecked = true;
  }
  return true;
}

const quitNeedsAnswer = () => appWindows().some((win, i) => needsAnswer(win, i === 0));

/** Leaving a page by a link, going back or reloading it, and closing a window that a page opened. */
function attach(wc) {
  wc.on('did-navigate', () => loadedAt.set(wc, Date.now()));
  let stayed = 0;
  wc.on('will-prevent-unload', (event) => {
    // A page that sends itself away in a loop must not cover Vio with questions.
    if (Date.now() - stayed < 1500) return;
    const win = BrowserWindow.fromWebContents(wc.hostWebContents || wc);
    // Electron waits for the answer only like this. The page is stopped at this point anyway.
    const answer =
      win && !win.isDestroyed() ? dialog.showMessageBoxSync(win, box([wc], 'leave')) : 0;
    if (answer === 0) event.preventDefault();
    else stayed = Date.now();
  });
}

module.exports = { attach, mayClose, objects, windowMayClose, mayQuit, quitNeedsAnswer, PROBE };
