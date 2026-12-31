'use strict';

const path = require('node:path');
const sessionCookies = require('../data/session-cookies.cjs');
const secondAccount = require('../lib/second-account.cjs');
const fs = require('node:fs');
const C = require('./channels.cjs');
const siteLogin = require('../security/site-login.cjs');
const mediaDevices = require('../media/devices.cjs');
const watchCapture = require('../media/watch-capture.cjs');
const fileAccessPage = require('../security/file-access-page.cjs');

function register(deps) {
  const {
    ipcMain,
    wrapApp,
    app,
    shell,
    session,
    security,
    getMainWindow,
    tor,
    torUsers,
    torDaemon,
    privacy,
    adblock,
    faviconCache,
    bookmarks,
    homeBg,
    perf,
    spellcheck,
    windowMode,
    BrowserWindow,
    takeLaunchUrl,
    guestWebContentsById,
  } = deps;
  const locale = require('../lib/locale.cjs');
  const defaultBrowser = require('../system/default-browser.cjs');

  const loginStart = require('../system/login-start.cjs');
  ipcMain.handle(
    C.LOGIN_START_GET,
    wrapApp(() => loginStart.status()),
  );
  ipcMain.handle(
    C.LOGIN_START_SET,
    wrapApp((_e, on) => loginStart.set(on)),
  );
  ipcMain.handle(
    C.DEFAULT_BROWSER_STATUS,
    wrapApp(() => defaultBrowser.status()),
  );
  ipcMain.handle(
    C.DEFAULT_BROWSER_SET,
    wrapApp(() => defaultBrowser.makeDefault()),
  );
  ipcMain.handle(
    C.SCREEN_RESPOND,
    wrapApp((e, askId, choice) =>
      require('../security/screen-share.cjs').respond(e.sender, askId, choice),
    ),
  );
  ipcMain.handle(
    C.LAUNCH_URL,
    wrapApp(() => takeLaunchUrl()),
  );

  ipcMain.handle(
    C.PLATFORM,
    wrapApp(() => process.platform),
  );
  ipcMain.handle(
    C.APP_INFO,
    wrapApp(() => ({
      appVersion: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
      platform: process.platform,
      // The rights of Vio on Linux depend on it.
      package:
        process.platform !== 'linux' || !app.isPackaged
          ? ''
          : process.env.FLATPAK_ID
            ? 'Flatpak'
            : process.env.APPIMAGE
              ? 'AppImage'
              : 'rpm',
      userData: app.getPath('userData'),
      packaged: app.isPackaged,
    })),
  );
  ipcMain.handle(
    C.OPEN_USER_DATA,
    wrapApp(async () => {
      await shell.openPath(app.getPath('userData'));
      return { ok: true };
    }),
  );
  ipcMain.handle(
    C.OPEN_LOGS_FOLDER,
    wrapApp(async () => {
      const logs = path.join(app.getPath('userData'), 'logs');
      try {
        fs.mkdirSync(logs, { recursive: true });
      } catch {}
      await shell.openPath(logs);
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.SET_DEVTOOLS_ENABLED,
    wrapApp((_e, enabled) => {
      global.__djxxrAllowInspect = Boolean(enabled);
      return { ok: true, enabled: Boolean(global.__djxxrAllowInspect) };
    }),
  );
  ipcMain.handle(
    C.SET_SHORTCUT_TRAP,
    wrapApp((e, enabled) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win) win.__djxxrShortcutTrap = Boolean(enabled);
      return { ok: true, enabled: Boolean(win?.__djxxrShortcutTrap) };
    }),
  );

  ipcMain.handle(
    C.TOR_START,
    wrapApp(async (_e, opts) => {
      const proxyUrl = typeof opts?.proxyUrl === 'string' ? opts.proxyUrl : undefined;
      return torUsers.start({ proxyUrl });
    }),
  );
  ipcMain.handle(
    C.TOR_STOP,
    wrapApp(async (e) => torUsers.leave(e.sender)),
  );
  ipcMain.handle(
    C.TOR_STATUS,
    wrapApp(() => tor.status()),
  );
  ipcMain.handle(
    C.TOR_REFRESH,
    wrapApp(async () => tor.refresh()),
  );
  ipcMain.handle(
    C.TOR_NEW_IDENTITY,
    wrapApp(async () => torUsers.newIdentity()),
  );
  ipcMain.handle(
    C.TOR_CIRCUIT,
    wrapApp(async () => tor.circuitInfo()),
  );
  ipcMain.handle(
    C.TOR_BRIDGES,
    wrapApp(async (_e, next) => {
      if (next && typeof next === 'object') {
        return torDaemon.applyBridges(next);
      }
      return { ok: true, ...torDaemon.loadBridgeConfig(), builtin: torDaemon.builtinBridges };
    }),
  );
  ipcMain.handle(
    C.TOR_SELFTEST,
    wrapApp(async (_e, proxyUrl) =>
      tor.selftest(typeof proxyUrl === 'string' ? proxyUrl : undefined),
    ),
  );
  ipcMain.handle(
    C.TOR_DAEMON_AUTOSTART,
    wrapApp((_e, enabled) => torDaemon.setAutostart(Boolean(enabled))),
  );
  ipcMain.handle(
    C.TOR_DAEMON_STATUS,
    wrapApp(() => torDaemon.status()),
  );

  // Sync, from privacy-preload.cjs before the scripts of the page run.
  ipcMain.on(C.PAGE_NOISE, (event, url) => {
    let code = '';
    try {
      code = privacy.pageNoise(event.sender.session, String(url || ''));
    } catch {}
    event.returnValue = code;
  });
  // Sync, from page-preload.cjs, for the same reason.
  ipcMain.on(C.PAGE_START, (event) => {
    let code = '';
    try {
      const ses = event.sender.session;
      code = `${security.pageCode(ses, event.senderFrame?.url)};${mediaDevices.pageCode(ses)};(${watchCapture})(captureChanged);(${fileAccessPage})(askForFiles)`;
    } catch {}
    event.returnValue = code;
  });
  // From a page, about files that main knows from its own checks.
  ipcMain.handle(C.FILE_ACCESS_ASK, (event) =>
    event.senderFrame === event.sender.mainFrame ? security.askForFiles(event.sender) : false,
  );
  ipcMain.on(C.NOTIFICATION_CLICKED, (event) => {
    const wc = event.sender;
    const host = wc.hostWebContents;
    const win = host && BrowserWindow.fromWebContents(host);
    if (!win || win.isDestroyed() || event.senderFrame !== wc.mainFrame) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    host.send(C.EXTENSIONS_ACTIVATE_TAB, { webContentsId: wc.id });
  });
  ipcMain.handle(
    C.MEDIA_DEVICES_GET,
    wrapApp(() => mediaDevices.get()),
  );
  ipcMain.handle(
    C.MEDIA_DEVICES_SET,
    wrapApp((_e, next) => mediaDevices.set(next)),
  );
  ipcMain.handle(
    C.PRIVACY_CONFIG,
    wrapApp((_e, next) => {
      if (next && typeof next === 'object') {
        const mapped = {
          enabled: next.enabled !== false,
          stripTracking: next.stripTracking !== false,
          secGpc: Boolean(next.secGpc),
          dnt: Boolean(next.dnt),
          referrerPolicy: next.referrerPolicy !== false,
          thirdPartyCookies: next.thirdPartyCookies || 'trackers',
          httpsOnly: next.httpsOnly || 'upgrade',
          chromeUa: next.chromeUa !== false,
          webRtc: next.webRtc || 'public_only',
          fingerprint: Boolean(next.fingerprint),
          localNetwork: ['ask', 'block', 'off'].includes(next.localNetwork)
            ? next.localNetwork
            : 'ask',
          siteExceptions: Array.isArray(next.siteExceptions) ? next.siteExceptions : undefined,
          clearOnQuit: Boolean(next.clearOnQuit),
          clearOnQuitKeep: Array.isArray(next.clearOnQuitKeep)
            ? next.clearOnQuitKeep.map(String)
            : undefined,
        };
        privacy.setConfig(mapped);
        if (typeof next.keepSessionCookies === 'boolean') {
          sessionCookies.setEnabled(next.keepSessionCookies && !mapped.clearOnQuit);
        }
        if (typeof next.doh === 'string') privacy.applyDoh(next.doh, next.dohCustom || '');
        if (typeof next.adblockUpdateLists === 'boolean') {
          void adblock.init({ updateLists: next.adblockUpdateLists });
        }
      }
      return { ...privacy.getConfig(), adblock: adblock.getStatus() };
    }),
  );

  ipcMain.handle(
    C.PRIVACY_EXCEPTION_ADD,
    wrapApp((_e, host) => privacy.addException(String(host || ''))),
  );
  ipcMain.handle(
    C.PRIVACY_EXCEPTION_REMOVE,
    wrapApp((_e, host) => privacy.removeException(String(host || ''))),
  );
  ipcMain.handle(
    C.PRIVACY_BLOCKED,
    wrapApp((event, id) => {
      const wc = guestWebContentsById(Number(id));
      if (!wc || wc.hostWebContents !== event.sender) return { count: 0, list: [] };
      const key = String(wc.id);
      return { count: adblock.getTabBlockedCount(key), list: adblock.getRecentBlocked(key) };
    }),
  );

  ipcMain.handle(
    C.FAVICON_CACHE_GET,
    wrapApp((_e, pageUrl) => faviconCache.getCached(String(pageUrl || ''))),
  );
  ipcMain.handle(
    C.FAVICON_CACHE_PUT,
    wrapApp(async (e, pageUrl, faviconUrl, opts) => {
      if (opts && opts.tor) return null;
      if (/\.onion\b/i.test(String(pageUrl || '')) || /\.onion\b/i.test(String(faviconUrl || ''))) {
        return null;
      }
      // Private / Tor windows never write the favicon cache (its files name the visited site).
      const meta = windowMode.getMetaForWebContents(e.sender);
      if (meta.mode === 'private' && windowMode.isPrivatePartition(meta.partition)) {
        return faviconCache.fetchWithoutStoring(
          session.fromPartition(meta.partition),
          String(pageUrl || ''),
          String(faviconUrl || ''),
        );
      }
      if (meta.mode !== 'normal') return null;
      const page = String(pageUrl || '');
      const own = Boolean(faviconUrl) && bookmarks.getAll().bookmarks.some((b) => b.url === page);
      return faviconCache.storeFromUrl(page, String(faviconUrl || ''), own);
    }),
  );

  homeBg.register(ipcMain, wrapApp);

  ipcMain.handle(
    C.SEARCH_SUGGEST,
    wrapApp(async (_e, query) => {
      const q = String(query || '').trim();
      if (q.length < 2 || q.length > 80) return [];
      try {
        const { net } = require('electron');
        const url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`;
        const res = await net.fetch(url);
        if (!res.ok) return [];
        const data = await res.json();
        if (!Array.isArray(data)) return [];
        return data
          .slice(0, 6)
          .map((row) =>
            Array.isArray(row) ? String(row[0] || '') : String(row?.phrase || row || ''),
          )
          .filter(Boolean);
      } catch {
        return [];
      }
    }),
  );

  ipcMain.handle(
    C.WEATHER_SUGGEST,
    wrapApp(async (_e, opts) => {
      const q = String(opts?.q || '')
        .trim()
        .slice(0, 80);
      if (q.length < 2) return { ok: true, places: [] };
      try {
        const { net } = require('electron');
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=pl&format=json`;
        const geoRes = await net.fetch(geoUrl);
        if (!geoRes.ok) return { ok: false, error: 'geo', places: [] };
        const geo = await geoRes.json();
        const places = Array.isArray(geo?.results)
          ? geo.results.map((p) => ({
              name: String(p.name || ''),
              country: String(p.country || ''),
              admin1: String(p.admin1 || ''),
              lat: Number(p.latitude),
              lon: Number(p.longitude),
              label: [p.name, p.admin1, p.country].filter(Boolean).join(', '),
            }))
          : [];
        return { ok: true, places };
      } catch (err) {
        return { ok: false, error: String(err?.message || err || 'fail'), places: [] };
      }
    }),
  );

  ipcMain.handle(
    C.WEATHER_FETCH,
    wrapApp(async (_e, opts) => {
      const location = String(opts?.location || '')
        .trim()
        .slice(0, 80);
      const latOpt = typeof opts?.lat === 'number' ? opts.lat : null;
      const lonOpt = typeof opts?.lon === 'number' ? opts.lon : null;
      if (location.length < 2 && (latOpt == null || lonOpt == null)) {
        return { ok: false, error: 'empty' };
      }
      try {
        const { net } = require('electron');
        let place = null;
        let lat = latOpt;
        let lon = lonOpt;
        if (lat == null || lon == null) {
          const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=pl&format=json`;
          const geoRes = await net.fetch(geoUrl);
          if (!geoRes.ok) return { ok: false, error: 'geo' };
          const geo = await geoRes.json();
          place = Array.isArray(geo?.results) ? geo.results[0] : null;
          if (!place) return { ok: false, error: 'not_found' };
          lat = place.latitude;
          lon = place.longitude;
        } else {
          place = { name: location, country: '', admin1: '', latitude: lat, longitude: lon };
        }
        const wxUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          `&current=temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m` +
          `&hourly=temperature_2m,weather_code&forecast_hours=12` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=5`;
        const wxRes = await net.fetch(wxUrl);
        if (!wxRes.ok) return { ok: false, error: 'forecast' };
        const wx = await wxRes.json();
        return {
          ok: true,
          place: {
            name: place.name,
            country: place.country || '',
            admin1: place.admin1 || '',
            lat,
            lon,
          },
          current: wx.current || null,
          hourly: wx.hourly || null,
          daily: wx.daily || null,
        };
      } catch (err) {
        return { ok: false, error: String(err?.message || err || 'fail') };
      }
    }),
  );

  ipcMain.handle(
    C.SET_UI_LOCALE,
    wrapApp((_e, next) => {
      const lang = locale.setAppLocale(next === 'pl' || next === 'en' ? next : 'auto');
      return { ok: true, locale: lang };
    }),
  );

  ipcMain.handle(
    C.PERF_BOOT,
    wrapApp((_e, next) => {
      if (next && typeof next === 'object') {
        const saved = perf.saveBoot(next);
        return { ...saved, needsRestart: true };
      }
      return { ...perf.loadBoot(), needsRestart: false };
    }),
  );

  ipcMain.handle(
    C.PERF_APPLY_SESSION,
    wrapApp(async (_e, opts) => {
      const sessions = [session.fromPartition('persist:main'), secondAccount.opened()].filter(Boolean);
      for (const ses of sessions) {
        await perf.applySessionPerf(ses, opts && typeof opts === 'object' ? opts : {});
      }
      if (opts && typeof opts.spellcheck === 'boolean') {
        spellcheck.setUserEnabled(opts.spellcheck);
      }
      for (const ses of sessions) spellcheck.applyToSession(ses, { tor: false });
      const mainWindow = getMainWindow();
      if (mainWindow && opts && typeof opts.backgroundThrottling === 'boolean') {
        try {
          mainWindow.webContents.setBackgroundThrottling(opts.backgroundThrottling);
        } catch {}
      }
      return { ok: true, spellcheck: spellcheck.getUserEnabled() };
    }),
  );

  ipcMain.handle(
    C.SPELLCHECK_CONFIG,
    wrapApp((_e, next) => {
      if (next && typeof next.enabled === 'boolean') {
        spellcheck.setUserEnabled(next.enabled);
      }
      for (const ses of [session.fromPartition('persist:main'), secondAccount.opened()]) {
        if (ses) spellcheck.applyToSession(ses, { tor: false });
      }
      return { ok: true, enabled: spellcheck.getUserEnabled(), langs: spellcheck.LANGS };
    }),
  );

  ipcMain.handle(
    C.SECOND_ACCOUNT_CLEAR,
    wrapApp(() => secondAccount.clear()),
  );
  ipcMain.handle(
    C.PERF_CLEAR_CACHE,
    wrapApp(async () => perf.clearBrowsingCache()),
  );
  ipcMain.handle(C.PERF_GRAPHICS, wrapApp(() => perf.graphics()));
  ipcMain.handle(
    C.PERF_MEMORY,
    wrapApp(async () => perf.getMemoryInfo()),
  );

  const linkPreviewGuests = require('../windows/link-preview-guests.cjs');
  ipcMain.handle(
    C.LINK_PREVIEW_REGISTER,
    wrapApp((_e, webContentsId) => linkPreviewGuests.register(webContentsId)),
  );
  ipcMain.handle(
    C.LINK_PREVIEW_UNREGISTER,
    wrapApp((_e, webContentsId) => linkPreviewGuests.unregister(webContentsId)),
  );

  ipcMain.handle(
    C.PERMISSIONS_LIST,
    wrapApp(() => security.listPermissions()),
  );
  ipcMain.handle(
    C.PERMISSIONS_REVOKE,
    wrapApp((_e, origin, permission) =>
      security.revokePermission(String(origin || ''), permission ? String(permission) : undefined),
    ),
  );
  ipcMain.handle(
    C.LOGIN_RESPOND,
    wrapApp((event, askId, answer) => siteLogin.respond(event.sender, askId, answer)),
  );
  ipcMain.handle(
    C.PERMISSIONS_RESPOND,
    wrapApp((_e, askId, allow, remember, origin, permission) =>
      security.respondPermission(
        String(askId || ''),
        Boolean(allow),
        Boolean(remember),
        String(origin || ''),
        String(permission || ''),
      ),
    ),
  );
}

module.exports = { register };
