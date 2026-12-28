const { app, BrowserWindow, ipcMain, shell, session, dialog, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

// Keep profile at moja-przegladarka even when productName is Vio (before any userData use).
app.setPath('userData', path.join(app.getPath('appData'), 'moja-przegladarka'));
// Dev-only throwaway profile for measurements (fresh-install timings without touching
// the real profile). Never honoured in packaged builds.
if (!app.isPackaged && process.env.VIO_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.VIO_USER_DATA_DIR));
}

// One process per profile. A second launch (taskbar, "run after update") used to start a
// second browser on the same userData: it read session.json with dirtyExit:true from the
// running instance and showed a false "Vio closed unexpectedly" banner.
const allowMultiInstance = !app.isPackaged && process.env.VIO_ALLOW_MULTI_INSTANCE === '1';
if (!allowMultiInstance && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const homeBgEarly = require('./home-bg.cjs');
homeBgEarly.registerPrivilegedScheme();

const adblock = require('./adblock-plus.cjs');
const perf = require('./perf.cjs');
const passwords = require('./passwords.cjs');
const metrics = require('./metrics.cjs');
const security = require('./security.cjs');
const tor = require('./tor.cjs');
const torDaemon = require('./tor-daemon.cjs');
const privacy = require('./privacy.cjs');
const faviconCache = require('./favicon-cache.cjs');
const history = require('./history.cjs');
const notes = require('./notes.cjs');
const tabArchive = require('./tab-archive.cjs');
const appSession = require('./session.cjs');
const downloads = require('./downloads.cjs');
const homeBg = require('./home-bg.cjs');
const contextMenu = require('./context-menu.cjs');
const windowMode = require('./window-mode.cjs');
const certificate = require('./certificate.cjs');
const shortcutsGuest = require('./shortcuts-guest.cjs');
const pip = require('./pip.cjs');
const bookmarksImport = require('./bookmarks-import.cjs');
const bookmarks = require('./bookmarks.cjs');
const extensions = require('./extensions.cjs');
const uaChrome = require('./ua-chrome.cjs');
const mouseNav = require('./mouse-nav.cjs');
const spellcheck = require('./spellcheck.cjs');
const { webContents: electronWebContents } = require('electron');
const { getLogger } = require('./lib/logger.cjs');
const { createWireGuest } = require('./windows/wire-guest.cjs');
const { createCreateWindow } = require('./windows/create-window.cjs');
const webRequestHub = require('./lib/web-request-hub.cjs');

const log = getLogger('main');

process.on('uncaughtException', (err) => {
  log.error('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection', reason);
});

/** Boot switches MUST run before ready */
privacy.applyBootSwitches();
uaChrome.applyBootFallback();
const boot = perf.applyBootSwitches();
const { setAppLocale, t } = require('./lib/locale.cjs');
try {
  setAppLocale('auto');
} catch {
  /* */
}
// history/notes/downloads init runs after createWindow (setImmediate) so disk I/O
// does not compete with first paint. First IPC use still ensureLoaded()-s safely.

/** @type {ReturnType<typeof createWindow> | null} */
let mainWindow = null;
/** @type {Set<BrowserWindow>} */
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
    return Boolean(wc && !wc.isDestroyed() && typeof wc.getType === 'function' && wc.getType() === 'webview');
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
const wvPreloadPath = path.join(__dirname, 'webview-preload.cjs');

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

/** The app window the user is in, or the main one. */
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

async function askExternalProtocol(url) {
  const parent = activeAppWindow();
  if (!parent) return;
  const result = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: [t('common.cancel'), t('common.open')],
    defaultId: 0,
    cancelId: 0,
    title: t('dialogs.externalProtocolTitle'),
    message: t('dialogs.externalProtocol'),
    detail: String(url).slice(0, 400),
  });
  if (result.response === 1) {
    try {
      await shell.openExternal(url);
    } catch {
      /* */
    }
  }
}

const { wireGuestNavigation } = createWireGuest({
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

app.whenReady().then(async () => {
  // FIRST: purge legacy Partitions/private before any session.fromPartition
  try {
    windowMode.purgeLegacyPrivatePartitionSync();
  } catch (err) {
    console.warn('[window-mode] purge boot', err);
  }

  security.init();
  certificate.init();

  // Backup: patch fanout BEFORE any guest listeners; then wire navigation
  app.on('web-contents-created', (_e, contents) => {
    try {
      require('./webcontents-events.cjs').patchWebContents(contents);
    } catch (err) {
      console.warn('[webcontents-events] patch', err && err.message);
    }
    // Per-webContents bookkeeping (blocked list, net counters, preview ids) used to
    // outlive closed tabs for the whole session.
    const wcId = contents.id;
    contents.once('destroyed', () => {
      try {
        require('./lib/link-preview-guests.cjs').unregister(wcId);
        adblock.clearRecentBlocked(String(wcId));
        metrics.forgetWebContents(wcId);
      } catch (err) {
        console.warn('[main] webContents cleanup', err && err.message);
      }
    });
    try {
      if (typeof contents.getType === 'function' && contents.getType() === 'webview') {
        try {
          require('./lib/link-preview-guests.cjs').claimPending(contents.id);
        } catch {
          /* */
        }
        console.log('[ctx-menu] web-contents-created webview', contents.id);
        wireGuestNavigation(contents);
        adblock.protectEmbeds(contents);
      }
    } catch (err) {
      console.warn('[ctx-menu] web-contents-created', err);
    }
  });

  const ses = session.fromPartition('persist:main');
  uaChrome.applyToSession(ses);
  try {
    uaChrome.applyToSession(session.defaultSession);
  } catch {
    /* */
  }
  security.attachCsp(session.defaultSession, isDev);
  // persist:main webRequest listeners share one slot per event — chain them via the hub.
  security.attachCsp(webRequestHub.sessionFacade(ses, 'csp'), false);
  security.attachPermissionHandlers(ses);

  security.setPermissionAskHandler((req, host) => {
    const target = host && !host.isDestroyed() ? host : mainWindow?.webContents;
    target?.send('shell:permission-ask', req);
  });
  extensions.setChangedListener(() => {
    for (const win of appWindows) {
      if (!win.isDestroyed()) win.webContents.send('shell:extensions-changed');
    }
  });
  extensions.setInstallAskHandler((req) => {
    activeAppWindow()?.webContents.send('shell:extensions-install-ask', req);
  });

  // Show shell ASAP: createWindow, attach boot-gate (no engine yet), yield the
  // event loop so ready-to-show can fire, THEN deserialize engine.bin.
  // Boot-gate waits ≤1s once, then clears so guest traffic is never re-gated.
  metrics.init({
    onPush: (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('shell:metrics', payload);
      }
    },
  });
  metrics.attachNetwork(webRequestHub.sessionFacade(ses, 'metrics'));

  createWindow();

  // Gate + session hooks without blocking on engine.bin (blocker still null).
  adblock.attachToSession(ses);
  downloads.attachToSession(ses, { tor: false });
  privacy.attachToSession(webRequestHub.sessionFacade(ses, 'privacy'), {
    isTracker: adblock.isTracker,
  });
  spellcheck.applyToSession(ses, { tor: false });
  adblock.setBlockedListener((n) => {
    sendToAllWindows('shell:adblock-blocked', n);
  });

  try {
    require('./updater.cjs').scheduleStartupCheck();
  } catch (err) {
    console.warn('[updater] schedule', err && err.message);
  }

  // Yield so ready-to-show can run, then deserialize + heavy boot.
  setImmediate(() => {
    const cacheLoad = adblock.loadCachedEngineSync();
    console.log('[adblock+] cache load', cacheLoad);
    // Re-attach enables Ghostery now that blocker exists.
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
    // The Spotify widget and the Soul API were removed: drop their saved tokens and logs
    // from the profile.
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
      });
      // Load after chrome API so getAllExtensions + extension-loaded are wired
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
    void ensureEngine.then((r) => {
      console.log('[adblock+] ensureEngine', r, 'ms', Date.now() - heavyStart);
      if (adblock.isReady()) {
        // Avoid double-resident engines: only re-parse lists when meta is stale.
        // Warm engine.bin already covers first guest request; refresh later if needed.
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
      } catch {
        /* */
      }
    }).catch((err) => log.error('adblock ensureEngine failed', err));
    void perf
      .applySessionPerf(ses, { cacheMb: boot.cacheMb })
      .then(() => spellcheck.applyToSession(ses, { tor: false }))
      .catch((err) => log.warn('session perf setup failed', err));
  });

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

/** First http(s) URL passed on the command line (e.g. Vio set as the default browser). */
function urlFromArgv(argv) {
  for (const a of Array.isArray(argv) ? argv.slice(1) : []) {
    const s = String(a || '');
    if (/^https?:\/\//i.test(s)) return s;
  }
  return '';
}

app.on('second-instance', (_e, argv) => {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  if (!win) {
    if (app.isReady()) createWindow();
    return;
  }
  try {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } catch {
    /* */
  }
  const url = urlFromArgv(argv);
  if (url) {
    try {
      win.webContents.send('shell:open-url', { url, background: false });
    } catch {
      /* */
    }
  }
});

// Windows logoff / shutdown skips before-quit and will-quit (documented Electron
// behaviour), so the next launch saw dirtyExit:true and offered a crash restore.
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

app.on('before-quit', () => {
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

/** 'idle' → 'running' → 'done': "clear data on quit" is async, so the quit waits for it. */
let quitCleanup = 'idle';
const QUIT_CLEANUP_MAX_MS = 5000;

app.on('will-quit', (event) => {
  markSessionCleanExit('will-quit');
  if (quitCleanup === 'done' || !privacy.getConfig().clearOnQuit) return;
  event.preventDefault();
  if (quitCleanup === 'running') return;
  quitCleanup = 'running';
  const ses = session.fromPartition('persist:main');
  const clear = privacy
    .clearOnQuitIfNeeded(ses)
    .then(() => ses.cookies.flushStore())
    .catch((err) => log.warn('clear on quit failed', err));
  const limit = new Promise((resolve) => setTimeout(resolve, QUIT_CLEANUP_MAX_MS));
  void Promise.race([clear, limit]).then(() => {
    quitCleanup = 'done';
    app.quit();
  });
});

// Dev / taskkill: SIGTERM often skips a graceful window close path
for (const sig of ['SIGINT', 'SIGTERM']) {
  try {
    process.on(sig, () => {
      markSessionCleanExit(sig);
    });
  } catch {
    /* */
  }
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
  } catch {
    /* */
  }
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    /* */
  }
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
  bookmarksImport,
  bookmarks,
  passwords,
  extensions,
  adblock,
  metrics,
  pip,
  certificate,
  security,
  tor,
  torDaemon,
  privacy,
  faviconCache,
  homeBg,
  perf,
  spellcheck,
};

require('./ipc/register-tabs.cjs').register(ipcDeps);
require('./ipc/register-popups.cjs').register(ipcDeps);
require('./ipc/register-misc.cjs').register(ipcDeps);
require('./ipc/register-site.cjs').register(ipcDeps);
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
