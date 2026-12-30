'use strict';

const { dialog, BrowserWindow } = require('electron');
const { t: tr } = require('../lib/locale.cjs');

const MOST = 6;

/** Electron sends the first certificate of the system to any site that asks, with the person's name in it. */
async function choose(event, wc, url, list, callback, activeWindow) {
  event.preventDefault();
  const win = BrowserWindow.fromWebContents(wc?.hostWebContents || wc) || activeWindow();
  if (!win || !list.length) return callback();
  const shown = list.slice(0, MOST);
  let site = url;
  try {
    site = new URL(url.includes('://') ? url : `https://${url}`).host;
  } catch {}
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: [
      tr('main.certificate.none'),
      ...shown.map((c) => `${c.subjectName} (${c.issuerName})`.slice(0, 80)),
    ],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Vio',
    message: tr('main.certificate.title', { site }),
    detail: tr('main.certificate.detail'),
  });
  return response > 0 ? callback(shown[response - 1]) : callback();
}

module.exports = { choose };
