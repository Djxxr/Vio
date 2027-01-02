'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dataFile } = require('../lib/data-file.cjs');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { app } = require('electron');
const { t: tr } = require('../lib/locale.cjs');
const honestPermissions = require('./permission-state.cjs');
const fileAccess = require('./file-access.cjs');
const { lastGesture } = require('./popups.cjs');

const ALLOWED_PARTITIONS = new Set(['persist:main', 'persist:second', 'persist:side']);
const TOR_PARTITION_RE = /^tor-[0-9a-f-]{8,}$/i;
// Ephemeral private windows: private-<uuid>, never persist:private
const PRIVATE_PARTITION_RE = /^private-[0-9a-f-]{8,}$/i;
// Not every "ms-" one: these run troubleshooters and installers with an address from the page.
const NAV_EXTERNAL_PROMPT =
  /^((mailto|tel|sms|callto|webcal|magnet|zoommtg|zoomus|slack|spotify|discord|steam|msteams|skype|tg|whatsapp|viber|sgnl|itms-apps|itmss|com\.epicgames\.launcher|roblox|roblox-player|uplay|origin2?|battlenet|ts3server|teamspeak|obsidian|notion|figma|x-github-client|rustdesk|anydesk|teamviewer\w*):|ms-(?!msdt|officecmd|cxh|appinstaller|search)[a-z-]+:)/i;

function isAllowedPartition(partition) {
  if (!partition) return true;
  if (ALLOWED_PARTITIONS.has(partition)) return true;
  if (partition.startsWith('persist:side')) return true;
  if (TOR_PARTITION_RE.test(partition)) return true;
  if (PRIVATE_PARTITION_RE.test(partition)) return true;
  return false;
}

const screenShare = require('./screen-share.cjs');

let permissionStore = new Map();
const storePath = () => dataFile(app.getPath('userData'), 'permissions.json');

let onPermissionAsk = null;
const pendingAsks = new Map();

function loadPermissions() {
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    permissionStore = new Map(Object.entries(raw || {}));
  } catch {
    permissionStore = new Map();
  }
}

function savePermissions() {
  const obj = Object.fromEntries(permissionStore);
  try {
    writeAtomicSync(storePath(), JSON.stringify(obj, null, 2), { mode: 0o600 });
  } catch (e) {
    console.warn('[security] save permissions', e);
  }
}

function setPermissionAskHandler(fn) {
  onPermissionAsk = fn;
}

// Answer from the prompt. Origin and permission come from the pending ask, not the caller.
function respondPermission(askId, allow, remember) {
  const p = pendingAsks.get(askId);
  if (!p) return { ok: false };
  if (remember) {
    for (const key of p.keys) setSitePermission(p.ses, p.origin, key, Boolean(allow));
    for (const other of [...pendingAsks.values()]) {
      if (
        other !== p &&
        other.ses === p.ses &&
        other.origin === p.origin &&
        other.keys.join() === p.keys.join()
      ) {
        other.settle(Boolean(allow));
      }
    }
  }
  p.settle(Boolean(allow));
  return { ok: true };
}

function listPermissions() {
  return Object.fromEntries(permissionStore);
}

function revokePermission(origin, permission) {
  const cur = permissionStore.get(origin);
  if (!cur) return { ok: true };
  if (permission) {
    delete cur[permission];
    if (!Object.keys(cur).length) permissionStore.delete(origin);
    else permissionStore.set(origin, cur);
  } else {
    permissionStore.delete(origin);
  }
  savePermissions();
  return { ok: true };
}

// Decisions for private (non-persistent) sessions live here, in memory only.
const ephemeralStores = new WeakMap();

function savedDecision(ses, origin, key) {
  const own = ses && !ses.isPersistent() ? ephemeralStores.get(ses)?.get(origin)?.[key] : undefined;
  return own || permissionStore.get(origin)?.[key];
}

function setSitePermission(ses, origin, key, allow) {
  const ephemeral = Boolean(ses) && !ses.isPersistent();
  let store = permissionStore;
  if (ephemeral) {
    store = ephemeralStores.get(ses) || new Map();
    ephemeralStores.set(ses, store);
  }
  const cur = store.get(origin) || {};
  cur[key] = allow ? 'allow' : 'deny';
  store.set(origin, cur);
  if (!ephemeral) savePermissions();
}

function getSitePermissions(ses, origin, keys) {
  return Object.fromEntries(keys.map((k) => [k, savedDecision(ses, origin, k)]));
}

/** Harmless ones that Chrome allows without a question: the small player, and a film keeping the screen on. */
function isSilentPermission(perm) {
  return /^(picture-in-picture|screen-wake-lock)$/i.test(String(perm || ''));
}

/** Things a page does only after a click, and Escape ends: Chrome does not ask about them either. */
function isScreenPermission(perm) {
  return /^(fullscreen|pointerLock)$/i.test(String(perm || ''));
}

/** Copying to the clipboard: Chrome allows it to the page in front of you. Reading from it is asked about. */
function isCopyPermission(perm) {
  return /^clipboard-sanitized-write$/i.test(String(perm || ''));
}

/**
 * An answer that was not remembered holds for as long as the page is open. Otherwise the page would ask at
 * every change of the microphone, and could not show a notification that was just allowed.
 */
const answersHere = new WeakMap();

function rememberHere(wc, origin, keys) {
  if (!wc || wc.isDestroyed()) return;
  let allowed = answersHere.get(wc);
  if (!allowed) {
    answersHere.set(wc, (allowed = new Set()));
    wc.on('did-start-navigation', (details) => {
      if (details?.isMainFrame && !details.isSameDocument) allowed.clear();
    });
  }
  for (const key of keys) allowed.add(`${key} ${origin}`);
}

function isWebAuthnPermission(perm) {
  return /^publickey-credentials-(get|create)$/i.test(String(perm || ''));
}

function mapPermission(perm) {
  const p = String(perm || '');
  // Exact / anchored matches, avoid substring traps (e.g. /media/ vs publickey-…)
  if (isWebAuthnPermission(p)) return 'webauthn';
  if (/^(media|microphone|audioCapture)$/i.test(p)) return 'microphone';
  if (/^(video|camera|videoCapture)$/i.test(p)) return 'camera';
  if (/^geolocation$/i.test(p)) return 'geolocation';
  if (/^notifications$/i.test(p)) return 'notifications';
  if (/^clipboard/i.test(p)) return 'clipboard';
  if (/^midi/i.test(p)) return 'midi';
  return p || 'unknown';
}

/** What an extension has to ask for like any page. */
function asksForDevices(perm) {
  return /^(media|microphone|camera|audioCapture|videoCapture|display-capture|geolocation)/i.test(
    String(perm || ''),
  );
}

/** Older engines report the screen as "media" without a type. */
function isScreenRequest(permission, details) {
  if (/^(display-capture|desktopCapture)$/i.test(permission)) return true;
  return permission === 'media' && Array.isArray(details?.mediaTypes) && !details.mediaTypes.length;
}

/** The origin of extension pages is "null" for Node's URL. */
function siteOrigin(url) {
  const u = new URL(url);
  return u.protocol === 'chrome-extension:' ? `chrome-extension://${u.host}` : u.origin;
}

/** An extension is named in the question, its id would tell nothing. */
function siteName(ses, origin) {
  const id = /^chrome-extension:\/\/([a-p]{32})/.exec(origin)?.[1];
  return (id && ses?.extensions?.getExtension?.(id)?.name) || origin;
}

function permissionKeys(permission, details) {
  if (permission === 'media' && Array.isArray(details?.mediaTypes)) {
    const keys = [];
    if (details.mediaTypes.includes('video')) keys.push('camera');
    if (details.mediaTypes.includes('audio')) keys.push('microphone');
    if (keys.length) return keys;
  }
  return [mapPermission(permission)];
}

/** Null when nobody answered. */
function askUser(ses, wc, origin, keys, files) {
  return new Promise((resolve) => {
    if (!onPermissionAsk) {
      resolve(false);
      return;
    }
    const askId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const host = wc?.hostWebContents || null;
    const onNavigate = (details) => {
      if (details?.isMainFrame && !details.isSameDocument) settle(null);
    };
    const onDestroyed = () => settle(null);
    const timer = setTimeout(() => settle(null), 60_000);
    function settle(allow) {
      if (!pendingAsks.delete(askId)) return;
      clearTimeout(timer);
      try {
        wc?.removeListener('did-start-navigation', onNavigate);
        wc?.removeListener('destroyed', onDestroyed);
      } catch {}
      onPermissionAsk({ askId, cancel: true }, host);
      resolve(allow);
    }
    pendingAsks.set(askId, { settle, origin, keys, ses });
    wc?.on('did-start-navigation', onNavigate);
    wc?.once('destroyed', onDestroyed);
    onPermissionAsk(
      { askId, origin: siteName(ses, origin), permission: keys.join('+'), files },
      host,
    );
  });
}

const webauthnWired = new WeakSet();

function attachWebAuthnAccountPicker(ses) {
  if (!ses || webauthnWired.has(ses)) return;
  webauthnWired.add(ses);
  // Without this listener Electron cancels multi-credential WebAuthn with NotAllowedError -> Google
  // shows /signin/challenge/pk/error
  ses.on('select-webauthn-account', (_event, details, callback) => {
    try {
      const accounts = Array.isArray(details?.accounts) ? details.accounts : [];
      if (!accounts.length) {
        callback();
        return;
      }
      if (accounts.length === 1) {
        callback(accounts[0].credentialId);
        return;
      }
      const { dialog, BrowserWindow } = require('electron');
      const shown = accounts.slice(0, 8);
      const parent = BrowserWindow.getFocusedWindow();
      const options = {
        type: 'question',
        buttons: [
          ...shown.map((a) => String(a.name || a.username || a.displayName || '?').slice(0, 80)),
          tr('common.cancel'),
        ],
        defaultId: 0,
        cancelId: shown.length,
        noLink: true,
        title: tr('main.passkeyTitle'),
        message: tr('main.passkeyMessage'),
        detail: String(details?.relyingPartyId || ''),
      };
      const ask = parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
      ask.then(
        ({ response }) => callback(shown[response]?.credentialId),
        () => callback(),
      );
    } catch (err) {
      console.warn('[security] select-webauthn-account', err && err.message);
      try {
        callback();
      } catch {}
    }
  });
}

const siteAsks = new WeakMap();

/**
 * One question per site: a scan sends a dozen requests at once and they all wait for the same answer,
 * which holds until Vio is closed even when it is not remembered.
 */
function askOncePerSite(ses, wc, origin, key) {
  const saved = savedDecision(ses, origin, key);
  if (saved) return saved === 'allow';
  if (!wc || wc.isDestroyed()) return false;
  let asked = siteAsks.get(ses);
  if (!asked) siteAsks.set(ses, (asked = new Map()));
  const id = `${key} ${origin}`;
  if (!asked.has(id)) asked.set(id, askUser(ses, wc, origin, [key]));
  return asked.get(id);
}
const askLocalNetwork = (ses, wc, origin) => askOncePerSite(ses, wc, origin, 'local-network');
/** A page that saves one file after another without a click. */
const askManyDownloads = (ses, wc, origin) => askOncePerSite(ses, wc, origin, 'downloads');

function fromOtherSite(details, pageOrigin) {
  try {
    return siteOrigin(details.requestingUrl) !== pageOrigin;
  } catch {
    return false;
  }
}

/** The names that pages use, for what the person refused for good. */
const PAGE_NAMES = {
  notifications: 'notifications',
  camera: 'camera',
  microphone: 'microphone',
  geolocation: 'geolocation',
  clipboard: 'clipboard-read',
  midi: 'midi',
};

function pageCode(ses, url) {
  const origin = siteOrigin(url);
  const refused = Object.keys(PAGE_NAMES)
    .filter((key) => savedDecision(ses, origin, key) === 'deny')
    .map((key) => PAGE_NAMES[key]);
  return `(${honestPermissions})(${JSON.stringify(refused)},notificationClicked)`;
}

const filesRefused = new WeakMap();

/** Files that the page got from the person: one question for all of them, with their names. */
async function askForFiles(wc) {
  const origin = siteOrigin(wc.getURL());
  if (!/^https:/i.test(origin)) return false;
  // After a refusal the page has to wait for another click.
  if (filesRefused.get(wc) === lastGesture(wc)) return false;
  const ok = await fileAccess.request(wc, origin, (names) =>
    askUser(
      wc.session,
      wc,
      origin,
      ['files'],
      names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : ''),
    ),
  );
  if (ok) {
    const leave = (details) => {
      if (!details?.isMainFrame || details.isSameDocument) return;
      wc.removeListener('did-start-navigation', leave);
      fileAccess.forget(wc, origin);
    };
    wc.on('did-start-navigation', leave);
  }
  if (ok === false) filesRefused.set(wc, lastGesture(wc));
  return ok === true;
}

function attachPermissionHandlers(ses) {
  attachWebAuthnAccountPicker(ses);
  screenShare.attachScreenShare(ses);
  require('../media/devices.cjs').attach(ses);
  if (typeof ses.registerPreloadScript === 'function') {
    ses.registerPreloadScript({
      type: 'frame',
      filePath: path.join(__dirname, 'page-preload.cjs'),
    });
  }

  ses.setPermissionRequestHandler(async (webContents, permission, callback, details) => {
    try {
      if (
        permission === 'display-capture' &&
        require('../extensions/tab-capture.cjs').take(webContents, details?.securityOrigin)
      ) {
        callback(true);
        return;
      }
      let origin = '';
      try {
        origin = siteOrigin(webContents.getURL());
      } catch {
        origin = details?.requestingUrl ? siteOrigin(details.requestingUrl) : '';
      }
      const extension = /^chrome-extension:/i.test(origin);
      if (extension && !asksForDevices(permission)) {
        callback(true);
        return;
      }
      if (
        (isScreenPermission(permission) || isCopyPermission(permission)) &&
        /^https?:/i.test(origin)
      ) {
        callback(true);
        return;
      }
      if (!extension && !/^https:/i.test(origin)) {
        callback(false);
        return;
      }
      if (isWebAuthnPermission(permission)) {
        callback(true);
        return;
      }
      if (isSilentPermission(permission)) {
        callback(true);
        return;
      }
      if (isScreenRequest(permission, details)) {
        callback(await screenShare.askForScreen(webContents, details, siteName(ses, origin)));
        return;
      }
      const keys = permissionKeys(permission, details);
      // A frame of another site gets devices only when the page lets it; for notifications nothing asks
      // the page, so the frame would speak in its name.
      if (keys.includes('notifications') && fromOtherSite(details, origin)) {
        callback(false);
        return;
      }
      const saved = keys.map((key) => savedDecision(ses, origin, key));
      const open = answersHere.get(webContents);
      if (
        keys.every((key, i) => saved[i] === 'allow' || (!saved[i] && open?.has(`${key} ${origin}`)))
      ) {
        callback(true);
        return;
      }
      if (saved.includes('deny')) {
        callback(false);
        return;
      }
      const promptable = new Set([
        'microphone',
        'camera',
        'geolocation',
        'notifications',
        'clipboard',
        'midi',
        'webauthn',
      ]);
      if (!keys.every((key) => promptable.has(key))) {
        callback(false);
        return;
      }
      // Whoever said no is not asked again and again by the same page.
      if (keys.every((key) => open?.has(`no ${key} ${origin}`))) {
        callback(false);
        return;
      }
      const allow = await askUser(ses, webContents, origin, keys);
      if (allow !== null) {
        rememberHere(webContents, origin, allow ? keys : keys.map((key) => `no ${key}`));
      }
      callback(allow === true);
    } catch {
      callback(false);
    }
  });

  ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
    try {
      const extension = /^chrome-extension:/i.test(requestingOrigin || '');
      if (extension && !asksForDevices(permission)) return true;
      const origin = extension ? siteOrigin(requestingOrigin) : new URL(requestingOrigin).origin;
      if (
        (isScreenPermission(permission) || isCopyPermission(permission)) &&
        /^https?:/i.test(origin)
      )
        return true;
      if (!extension && !/^https:/i.test(origin)) return false;
      // Must allow check, Chromium denies WebAuthn before Request if check is false
      if (isWebAuthnPermission(permission)) return true;
      if (isSilentPermission(permission)) return true;
      if (isScreenRequest(permission, details)) return false;
      if (permission === 'fileSystem') return fileAccess.check(ses, origin, details);
      const key = details?.mediaType === 'video' ? 'camera' : mapPermission(permission);
      const saved = savedDecision(ses, origin, key);
      if (saved === 'allow') return true;
      return Boolean(!saved && wc && answersHere.get(wc)?.has(`${key} ${origin}`));
    } catch {
      return false;
    }
  });
}

function cspForSession(isDev) {
  if (isDev) {
    return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://127.0.0.1:5173 http://localhost:5173",
      "style-src 'self' 'unsafe-inline' http://127.0.0.1:5173 http://localhost:5173",
      "font-src 'self' data: http://127.0.0.1:5173 http://localhost:5173",
      "img-src 'self' data: blob: https: http: file: vio-bg: crx:",
      "connect-src 'self' ws://127.0.0.1:5173 ws://localhost:5173 http://127.0.0.1:5173 http://localhost:5173",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ');
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https: file: vio-bg: crx:",
    "connect-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function attachCsp(ses, isDev) {
  const csp = cspForSession(isDev);
  ses.webRequest.onHeadersReceived((details, callback) => {
    const url = details.url || '';
    const isApp =
      url.startsWith('file://') ||
      url.startsWith('http://127.0.0.1:5173/') ||
      url.startsWith('http://localhost:5173/');
    if (!isApp) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const headers = { ...details.responseHeaders };
    headers['Content-Security-Policy'] = [csp];
    callback({ responseHeaders: headers });
  });
}

function attachWebviewGuard(ses, preloadPath) {
  void ses;
  return function bindWillAttach(wc) {
    wc.on('will-attach-webview', (event, webPreferences, params) => {
      try {
        const src = String(params.src || '');
        const okSrc =
          !src ||
          /^(view-source:)?https?:\/\//i.test(src) ||
          /^file:\/\//i.test(src) ||
          src === 'about:blank' ||
          src.startsWith('data:text/html');
        const partition = params.partition || '';
        // The side panel of an extension: a page of one that is on, never with the preload of web pages.
        if (src.startsWith('chrome-extension://')) {
          const extensions = require('../extensions/extensions.cjs');
          if (partition !== 'persist:main' || !extensions.isExtensionPage(src)) {
            event.preventDefault();
            return;
          }
          require('../extensions/side-panel.cjs').expectGuest();
          delete webPreferences.preload;
          delete webPreferences.preloadURL;
          Object.assign(webPreferences, {
            nodeIntegration: false,
            nodeIntegrationInSubFrames: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
          });
          return;
        }
        if (!okSrc && src && !src.startsWith('about:')) {
          event.preventDefault();
          return;
        }
        if (partition && !isAllowedPartition(partition)) {
          event.preventDefault();
          return;
        }
        if (String(params['data-djxxr-link-preview'] || '') === '1') {
          try {
            require('../windows/link-preview-guests.cjs').expectAttach();
          } catch {}
        }
        const second = require('../lib/second-account.cjs');
        if (partition === second.PARTITION) {
          const { mode } = require('../windows/window-mode.cjs').getMetaForWebContents(wc);
          if (mode !== 'normal') {
            event.preventDefault();
            return;
          }
          second.open();
        }
        require('../passwords/autofill.cjs').registerAutofill(partition);
        webPreferences.nodeIntegration = false;
        webPreferences.nodeIntegrationInSubFrames = false;
        webPreferences.contextIsolation = true;
        webPreferences.sandbox = true;
        webPreferences.webSecurity = true;
        webPreferences.allowRunningInsecureContent = false;
        webPreferences.preload = preloadPath;
        // From the tag it comes as text, which Electron ignores.
        webPreferences.minimumFontSize = Math.min(24, Number(webPreferences.minimumFontSize) || 0);
        delete webPreferences.preloadURL;
        // webview has its own UA, set before first navigation (session alone is not enough).
        try {
          const uaChrome = require('../privacy/ua-chrome.cjs');
          const wantCompact = /VioSideCompact/i.test(String(params.useragent || ''));
          params.useragent = wantCompact
            ? uaChrome.buildMobileChromeUa()
            : uaChrome.buildChromeUa();
        } catch {}
      } catch (err) {
        console.warn('[security] will-attach-webview', err);
        event.preventDefault();
      }
    });
  };
}

function isAllowedNavigation(url) {
  if (!url || typeof url !== 'string') return { ok: false, reason: 'empty' };
  if (url === 'about:blank' || url === 'about:home' || url === 'about:tor') return { ok: true };
  if (/^view-source:/i.test(url)) {
    const inner = url.replace(/^view-source:/i, '');
    return isAllowedNavigation(inner);
  }
  if (/^https?:\/\//i.test(url)) return { ok: true };
  if (/^file:\/\//i.test(url)) return { ok: true, reason: 'file' };
  if (NAV_EXTERNAL_PROMPT.test(url)) return { ok: 'prompt', reason: 'external-protocol' };
  if (/^(javascript:|data:|vbscript:)/i.test(url)) return { ok: false, reason: 'dangerous' };
  return { ok: false, reason: 'blocked-scheme' };
}

/** A web page never leads to a file on this computer, whatever its renderer claims. */
function isAllowedFrom(pageUrl, url) {
  if (/^(view-source:)?file:/i.test(String(url)) && /^https?:/i.test(String(pageUrl))) {
    return { ok: false, reason: 'file-from-web' };
  }
  return isAllowedNavigation(url);
}

function attachNavigationGuards(wc, opts = {}) {
  const askExternal = opts.askExternal;
  const torMode = Boolean(opts.torMode);
  const popups = require('./popups.cjs');

  popups.attachGestureTracker(wc);
  popups.attachDidCreateWindow(wc, opts.onPopupWindow);

  wc.on('will-navigate', (event, url) => {
    const r = isAllowedFrom(wc.getURL(), url);
    if (r.ok === true) return;
    event.preventDefault();
    // Tor: never open external protocols
    if (torMode) return;
    if (r.ok === 'prompt' && askExternal) {
      void askExternal(url, wc);
    }
  });

  wc.setWindowOpenHandler((details) => {
    const hostWindow =
      typeof opts.getHostWindow === 'function' ? opts.getHostWindow() : opts.hostWindow || null;
    return popups.handleWindowOpen(wc, {
      url: details.url,
      disposition: details.disposition,
      features: details.features,
      referrer: details.referrer?.url || '',
      post: details.postBody || null,
      torMode,
      isAllowedNav: (url) => isAllowedFrom(wc.getURL(), url),
      onOpenUrl: opts.onOpenUrl,
      onPopupBlocked: opts.onPopupBlocked,
      askExternal,
      hostWindow,
    });
  });
}

function init() {
  loadPermissions();
}

module.exports = {
  init,
  attachCsp,
  attachWebviewGuard,
  attachPermissionHandlers,
  pageCode,
  askForFiles,
  askLocalNetwork,
  askManyDownloads,
  isWebAuthnPermission,
  attachNavigationGuards,
  isAllowedNavigation,
  isAllowedFrom,
  isAllowedPartition,
  setPermissionAskHandler,
  respondPermission,
  listPermissions,
  revokePermission,
  getSitePermissions,
  setSitePermission,
  mapPermission,
  ALLOWED_PARTITIONS,
  TOR_PARTITION_RE,
  PRIVATE_PARTITION_RE,
};
