'use strict';

// Links that open another program: mail, a phone call, a game, a meeting. Asked about once, and on
// request never again for the same site and the same kind of link.

const { app, dialog, shell, BrowserWindow } = require('electron');
const { t: tr } = require('../lib/locale.cjs');

/** Without it a page could start a program by itself, over and over. */
const AFTER_CLICK = 5000;

let asking = false;
const askedAfter = new WeakMap();

async function openExternalLink(url, wc, { security, lastGesture, activeWindow }) {
  const kind = url.slice(0, url.indexOf(':')).toLowerCase();
  const key = `external:${kind}`;
  const live = wc && !wc.isDestroyed();
  let site = null;
  try {
    const page = new URL(live ? wc.getURL() : '');
    if (page.protocol === 'https:') site = page;
  } catch {}
  const clicked = live && Date.now() - lastGesture(wc) < AFTER_CLICK;
  const always =
    site && security.getSitePermissions(wc.session, site.origin, [key])[key] === 'allow';
  if (always && clicked) return shell.openExternal(url).catch(() => {});
  if (asking) return;
  // One click, one question: a page could ask again and again and nothing else could be clicked.
  if (live) {
    const turn = `${lastGesture(wc)} ${site?.origin}`;
    if (askedAfter.get(wc) === turn) return;
    askedAfter.set(wc, turn);
  }
  const parent =
    (live && BrowserWindow.fromWebContents(wc.hostWebContents || wc)) || activeWindow();
  if (!parent) return;
  asking = true;
  try {
    const program = app.getApplicationNameForProtocol(url);
    const { response, checkboxChecked } = await dialog.showMessageBox(parent, {
      type: 'question',
      buttons: [tr('common.cancel'), tr('common.open')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Vio',
      message: program
        ? tr('dialogs.externalProgram', { program })
        : tr('dialogs.externalProtocol'),
      detail: String(url).slice(0, 400),
      ...(site ? { checkboxLabel: tr('dialogs.externalAlways', { kind, site: site.host }) } : {}),
    });
    if (response !== 1) return;
    if (checkboxChecked && site && !wc.isDestroyed()) {
      security.setSitePermission(wc.session, site.origin, key, true);
    }
    await shell.openExternal(url).catch(() => {});
  } finally {
    asking = false;
  }
}

module.exports = { openExternalLink };
