const { app, BrowserWindow, ipcMain, shell, session, dialog, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

// Before anything reads or writes the profile.
app.setPath('userData', require('./lib/profile-folder.cjs').profileFolder(app.getPath('appData')));
// Dev-only throwaway profile for measurements (fresh-install timings without touching the real
// profile).
if (!app.isPackaged && process.env.VIO_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.VIO_USER_DATA_DIR));
}

// The same name as in the Start menu shortcut. Without it Windows shows no notifications from Vio and may
// put the window beside the pinned icon.
if (process.platform === 'win32' && app.isPackaged)
  app.setAppUserModelId('local.djxxr.przegladarka');

const allowMultiInstance = !app.isPackaged && process.env.VIO_ALLOW_MULTI_INSTANCE === '1';
if (!allowMultiInstance && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const homeBgEarly = require('./system/home-bg.cjs');
homeBgEarly.registerPrivilegedScheme();

const adblock = require('./adblock/adblock-plus.cjs');
const perf = require('./system/perf.cjs');
const passwords = require('./passwords/passwords.cjs');
const metrics = require('./system/metrics.cjs');
const security = require('./security/security.cjs');
const tor = require('./tor/tor.cjs');
const { createForgetSites } = require('./data/forget-sites.cjs');
const { siteOf } = require('./lib/site.cjs');
const { createHiddenElements } = require('./hide/hidden-elements.cjs');
const { writeAtomicSync } = require('./lib/atomic-write.cjs');
const { createTorUsers } = require('./tor/tor-users.cjs');
const torDaemon = require('./tor/tor-daemon.cjs');
const privacy = require('./privacy/privacy.cjs');
const faviconCache = require('./data/favicon-cache.cjs');
const history = require('./data/history.cjs');
const notes = require('./data/notes.cjs');
const tabArchive = require('./data/tab-archive.cjs');
const appSession = require('./data/session.cjs');
const downloads = require('./data/downloads.cjs');
const homeBg = require('./system/home-bg.cjs');
const unsaved = require('./windows/unsaved.cjs');
const pageState = require('./windows/page-state.cjs');
const siteLogin = require('./security/site-login.cjs');
const clientCertificate = require('./security/client-certificate.cjs');
const { openExternalLink } = require('./security/external-links.cjs');
const { lastGesture } = require('./security/popups.cjs');
const contextMenu = require('./windows/context-menu.cjs');
const windowMode = require('./windows/window-mode.cjs');
const certificate = require('./security/certificate.cjs');
const shortcutsGuest = require('./windows/shortcuts-guest.cjs');
const pip = require('./windows/pip.cjs');
const bookmarks = require('./data/bookmarks.cjs');
const extensions = require('./extensions/extensions.cjs');
const uaChrome = require('./privacy/ua-chrome.cjs');
const mouseNav = require('./windows/mouse-nav.cjs');
const spellcheck = require('./system/spellcheck.cjs');
const { webContents: electronWebContents } = require('electron');
const { getLogger } = require('./lib/logger.cjs');
const { createWireGuest } = require('./windows/wire-guest.cjs');
const { createCreateWindow } = require('./windows/create-window.cjs');
const webRequestHub = require('./lib/web-request-hub.cjs');
const sessionCookies = require('./data/session-cookies.cjs');
const secondAccount = require('./lib/second-account.cjs');
const screenShare = require('./security/screen-share.cjs');
const { guardLocalPages } = require('./security/local-pages.cjs');
const { readLaunchArgs } = require('./system/launch-args.cjs');

const log = getLogger('main');

process.on('uncaughtException', (err) => {
  log.error('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection', reason);
});

// Boot switches must run before ready
privacy.applyBootSwitches();
uaChrome.applyBootFallback();
const boot = perf.applyBootSwitches();
const { setAppLocale, t } = require('./lib/locale.cjs');
try {
  setAppLocale('auto');
} catch {}
// history/notes/downloads init runs after createWindow (setImmediate) so disk I/O does not compete with
// first paint.

let mainWindow = null;
const appWindows = new Set();
let isAppQuitting = false;

function isAppWebContents(wc) {
  if (!wc) return false;
  for (const win of appWindows) {
    if (!win.isDestroyed() && win.webContents.id === wc.id) return true;
  }
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.id === wc.id);
}

function assertFromApp(event) {
  const wc = event?.sender;
  if (!isAppWebContents(wc)) {
    throw new Error('IPC rejected: sender is not an app window');
  }
}

function isGuestWebview(wc) {
  try {
    return Boolean(
      wc && !wc.isDestroyed() && typeof wc.getType === 'function' && wc.getType() === 'webview',
    );
  } catch {
    return false;
  }
}

function wrapAppOrGuest(fn) {
  return async (event, ...args) => {
    const wc = event?.sender;
    if (!isAppWebContents(wc) && !isGuestWebview(wc)) {
      throw new Error('IPC rejected: sender is not an app window');
    }
    return fn(event, ...args);
  };
}

const isDev = Boolean(process.env.VITE_DEV_SERVER);
const wvPreloadPath = path.join(__dirname, 'windows', 'webview-preload.cjs');

tor.setAdblockAttach((ses) => adblock.attachToSession(ses));
tor.setMainWindowGetter(() => mainWindow);
torDaemon.setProgressHandler((ev) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shell:tor-progress', ev);
  }
});

function wrapApp(fn) {
  return async (event, ...args) => {
    assertFromApp(event);
    return fn(event, ...args);
  };
}

function wrapPw(fn) {
  return async (event, ...args) => {
    try {
      assertFromApp(event);
      return await fn(...args);
    } catch (err) {
      return { ok: false, error: String(err?.message || err), code: err?.code };
    }
  };
}

function activeAppWindow() {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && appWindows.has(focused)) return focused;
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function sendToAllWindows(channel, payload) {
  for (const win of appWindows) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

const askExternalProtocol = (url, wc) =>
  openExternalLink(url, wc, { security, lastGesture, activeWindow: activeAppWindow });

const hiddenElements = createHiddenElements({
  file: path.join(app.getPath('userData'), 'hidden-elements.json'),
  write: writeAtomicSync,
  keeps: (ses) => ses.isPersistent(),
});

const forgetSites = createForgetSites({
  file: path.join(app.getPath('userData'), 'forget-sites.json'),
  write: writeAtomicSync,
  sessions: secondAccount.ordinarySessions,
  inUse: (site) =>
    electronWebContents
      .getAllWebContents()
      .some(
        (c) =>
          !c.isDestroyed() &&
          c.session.isPersistent() &&
          /^https?:/i.test(c.getURL()) &&
          siteOf(c.getURL()) === site,
      ),
  tell: (site, from) => {
    const ui = from == null ? null : electronWebContents.fromId(from);
    if (ui && !ui.isDestroyed()) ui.send('shell:forget-soon', site);
  },
});

const { wireGuestNavigation } = createWireGuest({
  hiddenElements,
  BrowserWindow,
  security,
  adblock,
  privacy,
  spellcheck,
  tor,
  windowMode,
  uaChrome,
  askExternalProtocol,
  contextMenu,
  getMainWindow: () => mainWindow,
  certificate,
  history,
  mouseNav,
  shortcutsGuest,
});

const torUsers = createTorUsers({ tor, windowMode });

const createWindow = createCreateWindow({
  BrowserWindow,
  path,
  session,
  electronDir: __dirname,
  isDev,
  boot,
  appSession,
  windowMode,
  extensions,
  mouseNav,
  metrics,
  security,
  tor,
  torUsers,
  contextMenu,
  askExternalProtocol,
  wireGuestNavigation,
  wvPreloadPath,
  getMainWindow: () => mainWindow,
  setMainWindow: (w) => {
    mainWindow = w;
  },
  appWindows,
  getIsAppQuitting: () => isAppQuitting,
});

function guestWebContentsById(id) {
  const wc = electronWebContents.fromId(Number(id));
  if (!wc || wc.isDestroyed() || isAppWebContents(wc)) return null;
  return wc;
}

app.on('session-created', (ses) => {
  if (ses !== session.defaultSession) guardLocalPages(ses);
});

let prepare = () => {};

app.whenReady().then(async () => {
  // The title of the boxes a page opens with alert(). Only on Windows: elsewhere the name also names the
  // key that opens the vault.
  if (process.platform === 'win32') app.setName('Vio');
  try {
    windowMode.purgeLegacyPrivatePartitionSync();
  } catch (err) {
    console.warn('[window-mode] purge boot', err);
  }

  security.init();
  certificate.init();
  require('./splash/splash.cjs').start();

  require('./windows/page-first-keys.cjs').install();
  siteLogin.attach(app, activeAppWindow);
  pageState.register();
  app.on('select-client-certificate', (event, wc, url, list, callback) => {
    void clientCertificate.choose(event, wc, url, list, callback, activeAppWindow);
  });
  app.on('web-contents-created', (_e, contents) => {
    try {
      require('./windows/webcontents-events.cjs').patchWebContents(contents);
    } catch (err) {
      console.warn('[webcontents-events] patch', err && err.message);
    }
    const wcId = contents.id;
    contents.once('destroyed', () => {
      try {
        require('./windows/link-preview-guests.cjs').unregister(wcId);
        adblock.clearRecentBlocked(String(wcId));
        metrics.forgetWebContents(wcId);
      } catch (err) {
        console.warn('[main] webContents cleanup', err && err.message);
      }
    });
    try {
      unsaved.attach(contents);
      siteLogin.watch(contents);
      if (typeof contents.getType === 'function' && contents.getType() === 'webview') {
        prepare(); // no page without the filters
        if (require('./extensions/side-panel.cjs').claimGuest(contents, extensions.openFromPanel))
          return;
        try {
          require('./windows/link-preview-guests.cjs').claimPending(contents.id);
        } catch {}
        console.log('[ctx-menu] web-contents-created webview', contents.id);
        wireGuestNavigation(contents);
        pageState.attach(contents);
        extensions.watchPage(contents);
        adblock.protectEmbeds(contents);
        privacy.protectFrames(contents);
        require('./media/devices.cjs').helpFrames(contents);
      }
    } catch (err) {
      console.warn('[ctx-menu] web-contents-created', err);
    }
  });

  const ses = session.fromPartition('persist:main');
  uaChrome.applyToSession(ses);
  try {
    uaChrome.applyToSession(session.defaultSession);
  } catch {}
  security.attachCsp(session.defaultSession, isDev);
  security.attachPermissionHandlers(ses);

  security.setPermissionAskHandler((req, host) => {
    const target = host && !host.isDestroyed() ? host : mainWindow?.webContents;
    target?.send('shell:permission-ask', req);
  });
  screenShare.setScreenAskHandler((msg, host) => {
    const target = host && !host.isDestroyed() ? host : mainWindow?.webContents;
    target?.send('shell:screen-ask', msg);
  });
  extensions.setChangedListener((added) => {
    for (const win of appWindows) {
      if (!win.isDestroyed()) win.webContents.send('shell:extensions-changed', added);
    }
  });
  extensions.setInstallAskHandler((req) => {
    activeAppWindow()?.webContents.send('shell:extensions-install-ask', req);
  });

  metrics.init({
    onPush: (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('shell:metrics', payload);
      }
    },
  });
  metrics.attachNetwork(webRequestHub.sessionFacade(ses, 'metrics'));

  // The tabs of the last session must find their sign-ins, but a slow keyring must not hold the window.
  await Promise.race([
    Promise.all([sessionCookies.restore(ses), secondAccount.restored()]).catch((err) =>
      log.warn('session cookies', err),
    ),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  await forgetSites.finish();
  perf.syncFilms(boot.skipAv1);
  extensions.serveIcons(); // before the first window
  createWindow();

  adblock.attachToSession(ses);
  downloads.attachToSession(ses, {
    tor: false,
    askMany: security.askManyDownloads,
    lastClick: require('./security/popups.cjs').lastGesture,
  });
  privacy.attachToSession(webRequestHub.sessionFacade(ses, 'privacy'), {
    isTracker: adblock.isTracker,
    askLocalNetwork: (wc, origin) => security.askLocalNetwork(ses, wc, origin),
    onBlocked: (d) => adblock.pushBlocked(String(d.webContentsId ?? 'global'), d.url),
  });
  spellcheck.applyToSession(ses, { tor: false });
  adblock.setBlockedListener((n) => {
    sendToAllWindows('shell:adblock-blocked', n);
  });

  try {
    require('./system/updater.cjs').scheduleStartupCheck();
  } catch (err) {
    console.warn('[updater] schedule', err && err.message);
  }

  if (process.platform === 'linux' && process.env.APPIMAGE && app.isPackaged) {
    try {
      const { t: tr } = require('./lib/locale.cjs');
      require('./system/appimage-menu.cjs').addToMenu({
        appImage: process.env.APPIMAGE,
        icon: path.join(__dirname, '..', 'build', 'vio-512.png'),
        comment: tr('main.appComment'),
      });
    } catch (err) {
      console.warn('[menu]', err && err.message);
    }
  }

  if (launch.window === 'private') createWindow({ secondary: true, boot: 'private' });

  if (process.platform === 'win32' && app.isPackaged) {
    const task = (args, title) => ({
      program: process.execPath,
      arguments: args,
      iconPath: process.execPath,
      iconIndex: 0,
      title,
      description: title,
    });
    app.setUserTasks([
      task('--new-window', t('main.taskNewWindow')),
      task('--private-window', t('main.taskPrivateWindow')),
    ]);
  }

  // Loading the filters, extensions and data takes a while, and the page of the window waits for this
  // process while it loads. Once loaded it is busy with itself, and asks for data only after that.
  prepare = () => {
    prepare = () => {};
    const cacheLoad = adblock.loadCachedEngineSync();
    console.log('[adblock+] cache load', cacheLoad);
    adblock.attachToSession(ses);
    adblock.scheduleListRefresh();
    try {
      history.init();
      notes.init();
      tabArchive.init();
      downloads.init();
    } catch (err) {
      console.warn('[boot] deferred data init', err && err.message);
    }
    for (const name of [
      'spotify-auth.json',
      'spotify-auth.json.tmp',
      'automation.json',
      path.join('logs', 'automation.log'),
      path.join('logs', 'automation.log.1'),
    ]) {
      try {
        fs.rmSync(path.join(app.getPath('userData'), name), { force: true });
      } catch (err) {
        console.warn('[boot] remove old feature data', err && err.message);
      }
    }
    try {
      torDaemon.removeAutostartShortcuts();
    } catch (e) {
      console.warn('[tor] autostart migrate', e);
    }
    const heavyStart = Date.now();
    try {
      extensions.initChromeApi({
        getMainWindow: () => mainWindow,
        isNormalWindow: (win) =>
          appWindows.has(win) && windowMode.getWindowMeta(win).mode === 'normal',
        onOpenUrl: (url, extra = {}) => {
          const win = extra.window && appWindows.has(extra.window) ? extra.window : mainWindow;
          if (win && !win.isDestroyed()) {
            win.webContents.send('shell:open-url', {
              url,
              background: Boolean(extra.background),
            });
          }
        },
        createWindow: (url) =>
          createWindow({ secondary: true, restoreTabs: url ? [{ url, title: '' }] : null }),
        data: {
          history,
          bookmarks,
          downloads,
          bookmarksChanged: () => {
            const { bookmarks: rows, folders } = bookmarks.getAll();
            sendToAllWindows('shell:bookmarks-changed', { bookmarks: rows, folders });
          },
        },
      });
      void extensions.init().catch((err) => console.warn('[ext] init', err && err.message));
    } catch (err) {
      console.warn('[ext] initChromeApi', err);
    }
    passwords.init({
      onLock: () => {
        sendToAllWindows('shell:passwords-locked');
      },
    });
    const ensureEngine = adblock.isReady()
      ? Promise.resolve({ ok: true, fromCache: true })
      : Promise.race([
          adblock.init({ updateLists: true }),
          new Promise((resolve) =>
            setTimeout(() => resolve({ ok: adblock.isReady(), timedOut: true }), 1000),
          ),
        ]);
    void ensureEngine
      .then((r) => {
        console.log('[adblock+] ensureEngine', r, 'ms', Date.now() - heavyStart);
        if (adblock.isReady()) {
          if (cacheLoad && cacheLoad.ok) {
            if (adblock.listsNeedRefresh()) {
              setTimeout(() => {
                void adblock
                  .init({ updateLists: true, force: true })
                  .then((rr) => console.log('[adblock+] deferred refresh', rr))
                  .catch((err) => log.warn('adblock deferred refresh failed', err));
              }, 60_000);
              console.log('[adblock+] scheduled list refresh in 60s (meta stale)');
            } else {
              console.log('[adblock+] skip list rebuild (engine.bin + lists fresh)');
            }
          }
        } else {
          // Fresh install / cache miss: build engine.bin fully in background (do not gate tabs).
          void adblock
            .init({ updateLists: true })
            .then((rr) => {
              console.log('[adblock+] async engine build', rr);
              adblock.attachToSession(ses);
            })
            .catch((err) => log.warn('adblock async engine build failed', err));
        }
        try {
          mainWindow?.webContents.send('shell:services-ready', {
            adblock: adblock.getStatus(),
            boot: adblock.getBootTiming(),
            at: Date.now(),
          });
        } catch {}
      })
      .catch((err) => log.error('adblock ensureEngine failed', err));
    void perf
      .applySessionPerf(ses, { cacheMb: boot.cacheMb })
      .then(() => spellcheck.applyToSession(ses, { tor: false }))
      .catch((err) => log.warn('session perf setup failed', err));
  };
  // Earlier versions kept there what was typed in the address bar.
  setTimeout(() => void session.defaultSession.clearCache().catch(() => {}), 8000).unref?.();
  mainWindow.webContents.once('dom-ready', () => prepare());
  setTimeout(() => prepare(), 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function markSessionCleanExit(reason) {
  try {
    appSession.markCleanExit();
  } catch (err) {
    console.warn('[session] clean exit', reason || '', err);
  }
}

// The link that started Vio, for example clicked in a mail program, and those clicked while it was still
// starting. The window asks for them before it is drawn, and once more when it listens for the next ones.
const launch = readLaunchArgs(process.argv);
let launchUrls = launch.url ? [launch.url] : [];
let windowListens = false;
function takeLaunchUrls(listens) {
  const urls = launchUrls;
  launchUrls = [];
  if (listens) windowListens = true;
  return urls;
}

app.on('second-instance', (_e, argv, cwd) => {
  const { url, window: kind } = readLaunchArgs(argv, cwd);
  if (kind && app.isReady()) {
    createWindow({
      secondary: true,
      boot: kind === 'private' ? 'private' : undefined,
      restoreTabs: url ? [{ url, title: '' }] : null,
    });
    return;
  }
  const alive = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  // A link from another program does not belong in a private or Tor window.
  const win = alive && windowMode.getWindowMeta(alive).mode === 'normal' ? alive : null;
  if (url && !windowListens && (win || !app.isReady())) {
    launchUrls.push(url);
    return;
  }
  if (!win) {
    if (!app.isReady()) return;
    if (url) createWindow({ secondary: true, restoreTabs: [{ url, title: '' }] });
    else createWindow();
    return;
  }
  try {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } catch {}
  if (url) {
    try {
      win.webContents.send('shell:open-url', { url, background: false });
    } catch {}
  }
});

// Windows logoff / shutdown skips before-quit and will-quit (documented Electron behaviour), so the
// next launch saw dirtyExit:true and offered a crash restore.
app.on('browser-window-created', (_e, win) => {
  win.on('session-end', () => markSessionCleanExit('session-end'));
});
app.whenReady().then(() => {
  try {
    require('electron').powerMonitor.on('shutdown', () => markSessionCleanExit('shutdown'));
  } catch (err) {
    console.warn('[session] powerMonitor shutdown hook', err && err.message);
  }
});

app.on('before-quit', (event) => {
  if (unsaved.quitNeedsAnswer()) {
    event.preventDefault();
    void unsaved.mayQuit().then((ok) => ok && app.quit());
    return;
  }
  isAppQuitting = true;
  try {
    notes.flushNow();
  } catch (err) {
    console.warn('[notes] flush on quit', err);
  }
  try {
    tabArchive.flushNow();
  } catch (err) {
    console.warn('[tab-archive] flush on quit', err);
  }
  for (const [name, flush] of [
    ['history', history.flushSync],
    ['bookmarks', bookmarks.flushNow],
    ['adblock', adblock.flushStats],
    ['session', appSession.keepSecondaryWindows],
  ]) {
    try {
      flush();
    } catch (err) {
      console.warn(`[${name}] flush on quit`, err && err.message);
    }
  }
  markSessionCleanExit('before-quit');
  void tor.stop();
  void torDaemon.stop();
});

// 'idle' -> 'running' -> 'done': "clear data on quit" is async, so the quit waits for it.
let quitCleanup = 'idle';
const QUIT_CLEANUP_MAX_MS = 5000;

app.on('will-quit', (event) => {
  markSessionCleanExit('will-quit');
  if (quitCleanup === 'done' || !privacy.getConfig().clearOnQuit) return;
  event.preventDefault();
  if (quitCleanup === 'running') return;
  quitCleanup = 'running';
  const visited = history.all().map((visit) => visit.url);
  const clear = Promise.all(
    secondAccount
      .ordinarySessions()
      .map((ses) => privacy.clearOnQuitIfNeeded(ses, visited).then(() => ses.cookies.flushStore())),
  ).catch((err) => log.warn('clear on quit failed', err));
  const limit = new Promise((resolve) => setTimeout(resolve, QUIT_CLEANUP_MAX_MS));
  void Promise.race([clear, limit]).then(() => {
    quitCleanup = 'done';
    app.quit();
  });
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  try {
    process.on(sig, () => {
      markSessionCleanExit(sig);
    });
  } catch {}
}

function sanitizeDownloadBase(title, fallback) {
  const raw = String(title || '').trim() || String(fallback || 'page');
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'page';
}

function suggestedSaveName(wc, ext) {
  let title = '';
  let url = '';
  try {
    title = wc.getTitle() || '';
    url = wc.getURL() || '';
  } catch {}
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./i, '');
  } catch {}
  const base = sanitizeDownloadBase(title, host || 'page');
  return `${base}.${ext}`;
}

const ipcDeps = {
  ipcMain,
  wrapApp,
  wrapAppOrGuest,
  wrapPw,
  app,
  shell,
  session,
  dialog,
  BrowserWindow,
  nativeTheme,
  electronWebContents,
  createWindow,
  getMainWindow: () => mainWindow,
  guestWebContentsById,
  appWindows,
  askExternalProtocol,
  suggestedSaveName,
  wireGuestNavigation,
  wvPreloadPath,
  windowMode,
  appSession,
  history,
  notes,
  tabArchive,
  downloads,
  bookmarks,
  passwords,
  extensions,
  adblock,
  metrics,
  pip,
  certificate,
  security,
  tor,
  torUsers,
  torDaemon,
  hiddenElements,
  forgetSites,
  privacy,
  faviconCache,
  homeBg,
  takeLaunchUrls,
  perf,
  spellcheck,
};

require('./ipc/register-tabs.cjs').register(ipcDeps);
require('./ipc/register-popups.cjs').register(ipcDeps);
require('./ipc/register-misc.cjs').register(ipcDeps);
require('./ipc/register-site.cjs').register(ipcDeps);
require('./ipc/register-translate.cjs').register(ipcDeps);
require('./ipc/register-reader.cjs').register(ipcDeps);
require('./ipc/register-hide.cjs').register(ipcDeps);
require('./ipc/register-forget.cjs').register(ipcDeps);
require('./ipc/register-copy.cjs').register(ipcDeps);
require('./ipc/register-downloads.cjs').register(ipcDeps);
require('./ipc/register-bookmarks.cjs').register(ipcDeps);
require('./ipc/register-notes.cjs').register(ipcDeps);
require('./ipc/register-tab-archive.cjs').register(ipcDeps);
require('./ipc/register-extensions.cjs').register(ipcDeps);
require('./ipc/register-history.cjs').register(ipcDeps);
require('./ipc/register-adblock.cjs').register(ipcDeps);
require('./ipc/register-passwords.cjs').register(ipcDeps);
require('./ipc/register-metrics.cjs').register(ipcDeps);
require('./ipc/register-dev-sync.cjs').register(ipcDeps);
require('./ipc/register-updater.cjs').register(ipcDeps);
