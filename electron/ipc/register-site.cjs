'use strict';

const C = require('./channels.cjs');
const popups = require('../security/popups.cjs');
const { clearSite } = require('../data/forget-sites.cjs');
const { siteOf } = require('../lib/site.cjs');
const contextMenu = require('../windows/context-menu.cjs');

function register(deps) {
  const { ipcMain, wrapApp, security, adblock, guestWebContentsById } = deps;
  const PANEL_PERMISSIONS = ['camera', 'microphone', 'geolocation', 'notifications', 'local-network', 'downloads'];

  function target(event, id) {
    const wc = guestWebContentsById(id);
    if (!wc || wc.isDestroyed() || wc.hostWebContents !== event.sender) return null;
    let url;
    try {
      url = new URL(wc.getURL());
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return { wc, origin: url.origin };
  }

  ipcMain.handle(
    C.PAGE_MENU_RUN,
    wrapApp((event, token, path, offset) =>
      contextMenu.runPageMenuItem(event.sender, token, path, offset),
    ),
  );

  const pageShot = require('../windows/page-shot.cjs');
  ipcMain.handle(
    C.PAGE_SHOT_TAKE,
    wrapApp((event, id, whole) => {
      const wc = guestWebContentsById(id);
      if (!wc || wc.hostWebContents !== event.sender) return null;
      return pageShot.capture(wc, Boolean(whole), (part) => {
        if (!event.sender.isDestroyed()) event.sender.send(C.PAGE_SHOT_PROGRESS, part);
      });
    }),
  );
  ipcMain.handle(
    C.PAGE_SHOT_COPY,
    wrapApp((_event, png) => pageShot.copy(png)),
  );
  ipcMain.handle(
    C.PAGE_SHOT_SAVE,
    wrapApp((event, png, name) => pageShot.save(event.sender, png, name)),
  );

  ipcMain.handle(
    C.SITE_INFO,
    wrapApp((event, id) => {
      const t = target(event, id);
      if (!t) return null;
      return {
        origin: t.origin,
        blocked: adblock.getTabBlockedCount(String(t.wc.id)),
        permissions: security.getSitePermissions(t.wc.session, t.origin, PANEL_PERMISSIONS),
        popups: popups.isPopupAllowedForOrigin(t.origin),
      };
    }),
  );

  ipcMain.handle(
    C.SITE_SET_PERMISSION,
    wrapApp((event, id, name, allow) => {
      const t = target(event, id);
      if (!t) return { ok: false };
      if (name === 'popups') {
        if (allow) popups.allowPopupsForOrigin(t.origin);
        else popups.disallowPopupsForOrigin(t.origin);
        return { ok: true };
      }
      // Permissions only exist for HTTPS pages; the handlers deny everything else.
      if (!PANEL_PERMISSIONS.includes(name) || !t.origin.startsWith('https:')) return { ok: false };
      security.setSitePermission(t.wc.session, t.origin, name, Boolean(allow));
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.SITE_CLEAR_DATA,
    wrapApp(async (event, id) => {
      const t = target(event, id);
      if (!t) return { ok: false };
      await clearSite(t.wc.session, siteOf(t.origin), [t.origin]);
      return { ok: true, origin: t.origin };
    }),
  );
}

module.exports = { register };
