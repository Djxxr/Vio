'use strict';

const C = require('./channels.cjs');
const { siteOf, isPublicSuffix } = require('../lib/site.cjs');

function register({ ipcMain, wrapApp, BrowserWindow, windowMode, forgetSites }) {
  const ordinary = (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win && windowMode.getWindowMeta(win).mode === 'normal' ? win : null;
  };
  const watched = new WeakSet();
  ipcMain.handle(
    C.FORGET_REPORT,
    wrapApp((event, sites) => {
      if (!ordinary(event) || !Array.isArray(sites)) return;
      const id = event.sender.id;
      if (!watched.has(event.sender)) {
        watched.add(event.sender);
        event.sender.once('destroyed', () => forgetSites.windowClosed(id));
      }
      forgetSites.report(
        id,
        sites
          .slice(0, 200)
          .map((x) => [siteOf(x?.[0]), Array.isArray(x?.[1]) ? x[1].slice(0, 50).map(String) : []])
          .filter(([site]) => site && !isPublicSuffix(site)),
      );
    }),
  );
  ipcMain.handle(
    C.FORGET_KEEP,
    wrapApp((event, site) => {
      if (ordinary(event)) forgetSites.keep(siteOf(site));
    }),
  );
  ipcMain.handle(
    C.SITE_NAME,
    wrapApp((_event, url) => (/^https?:/i.test(String(url)) ? siteOf(url) : '')),
  );
}

module.exports = { register };
