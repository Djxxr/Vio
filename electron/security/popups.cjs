'use strict';

const path = require('node:path');
const { BrowserWindow, WebContentsView, ipcMain } = require('electron');
const {
  decideWindowOpen,
  parseFeatureSize,
  looksLikePopupFeatures,
  looksLikeOauthUrl,
} = require('./popup-policy.cjs');
const { siteOf } = require('../lib/site.cjs');

const GESTURE_MS = 5000;
// Some sites open two or three pages for one click; more is spam.
const TABS_PER_GESTURE = 3;
const TOOLBAR_H = 36;

const lastGestureAt = new WeakMap();
const openedSinceGesture = new WeakMap();

// Origin -> allow popups without gesture
const allowedPopupOrigins = new Set();

const popupsByHostWindow = new WeakMap();

const DARK_SCROLLBAR_CSS = `
html, body {
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, #f2f3f5 22%, transparent) transparent;
}
html::-webkit-scrollbar, body::-webkit-scrollbar { width: 8px; height: 8px; }
html::-webkit-scrollbar-button, body::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
html::-webkit-scrollbar-track, body::-webkit-scrollbar-track { background: transparent; }
html::-webkit-scrollbar-thumb, body::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, #f2f3f5 18%, transparent);
  border-radius: 999px;
}
html::-webkit-scrollbar-thumb:hover, body::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, #f2f3f5 30%, transparent);
}
html::-webkit-scrollbar-corner, body::-webkit-scrollbar-corner { background: transparent; }
`.trim();

let chromeIpcWired = false;

function noteGesture(wc) {
  if (!wc || wc.isDestroyed()) return;
  lastGestureAt.set(wc, Date.now());
  openedSinceGesture.set(wc, 0);
}

function hasRecentGesture(wc) {
  const t = lastGestureAt.get(wc) || 0;
  return Date.now() - t < GESTURE_MS && (openedSinceGesture.get(wc) || 0) < TABS_PER_GESTURE;
}

/** When the user last clicked or typed in the page, or 0. */
const lastGesture = (wc) => lastGestureAt.get(wc) || 0;

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function allowPopupsForOrigin(origin) {
  if (origin) allowedPopupOrigins.add(origin);
}

function disallowPopupsForOrigin(origin) {
  allowedPopupOrigins.delete(origin);
}

function isPopupAllowedForOrigin(origin) {
  return Boolean(origin && allowedPopupOrigins.has(origin));
}

function registrableDomain(hostname) {
  return siteOf(hostname);
}

function hostWindowForWebContents(wc) {
  if (!wc || wc.isDestroyed()) return null;
  try {
    const direct = BrowserWindow.fromWebContents(wc);
    if (direct && !direct.isDestroyed()) return direct;
  } catch {}
  try {
    if (wc.hostWebContents && !wc.hostWebContents.isDestroyed()) {
      const host = BrowserWindow.fromWebContents(wc.hostWebContents);
      if (host && !host.isDestroyed()) return host;
    }
  } catch {}
  try {
    if (typeof wc.getOwnerBrowserWindow === 'function') {
      const owner = wc.getOwnerBrowserWindow();
      if (owner && !owner.isDestroyed()) return owner;
    }
  } catch {}
  return null;
}

function trackPopupChild(openerWc, childWin) {
  const host = hostWindowForWebContents(openerWc);
  if (!host || !childWin || childWin.isDestroyed()) return;
  let set = popupsByHostWindow.get(host);
  if (!set) {
    set = new Set();
    popupsByHostWindow.set(host, set);
    host.once('closed', () => {
      const kids = popupsByHostWindow.get(host);
      if (!kids) return;
      for (const child of kids) {
        try {
          if (child && !child.isDestroyed()) child.close();
        } catch {}
      }
      kids.clear();
    });
  }
  set.add(childWin);
  childWin.__djxxrPopupHost = host.__djxxrPopupHost || host;
  childWin.once('closed', () => {
    try {
      set.delete(childWin);
    } catch {}
  });
}

function ensureChromeIpc() {
  if (chromeIpcWired) return;
  chromeIpcWired = true;
  ipcMain.on('djxxr-popup-chrome-ready', (event) => {
    try {
      const chromeWc = event.sender;
      const win = BrowserWindow.fromWebContents(chromeWc);
      const pageWc = win && !win.isDestroyed() ? win.__djxxrPopupPageWc : null;
      if (pageWc && !pageWc.isDestroyed()) {
        pushChromeUpdate(win, pageWc);
      }
    } catch (err) {
      console.warn('[popup] chrome-ready', err);
    }
  });
}

async function readCertSummary(pageWc) {
  try {
    const url = pageWc.getURL();
    if (!/^https:/i.test(url)) return null;
    const origin = new URL(url).origin;
    const dbg = pageWc.debugger;
    if (!dbg.isAttached()) {
      try {
        dbg.attach('1.3');
        pageWc.__djxxrDbgAttached = true;
      } catch {
        return null;
      }
    }
    try {
      await dbg.sendCommand('Network.enable');
    } catch {}
    try {
      const r = await dbg.sendCommand('Network.getCertificate', { origin });
      const table = r && (r.tableNames || r.certificates);
      const certs = Array.isArray(r?.certificates) ? r.certificates : null;
      if (certs && certs[0]) {
        const c = certs[0];
        return {
          subjectName: c.subjectName || c.subject?.CN || '',
          issuerName: c.issuerName || c.issuer?.CN || '',
          validExpiry: c.validExpiry || c.validTo || '',
        };
      }
      void table;
    } catch {}
    try {
      const st = await dbg.sendCommand('Security.getDisplayedSecureOriginCertificateChain');
      const chain = st?.certificates || st?.certificateChain;
      if (Array.isArray(chain) && chain[0]) {
        const c = chain[0];
        return {
          subjectName: c.subjectName || '',
          issuerName: c.issuerName || '',
          validExpiry: c.validExpiry || '',
        };
      }
    } catch {}
  } catch {}
  return null;
}

function chromePayloadFromUrl(url, cert) {
  let host = '';
  let secure = false;
  try {
    const u = new URL(url);
    host = u.host || u.hostname || '';
    secure = u.protocol === 'https:';
  } catch {
    host = '';
    secure = false;
  }
  return {
    url: String(url || ''),
    host,
    registrable: registrableDomain(host.split(':')[0]),
    secure,
    cert: cert || null,
  };
}

function pushChromeUpdate(win, pageWc) {
  if (!win || win.isDestroyed() || !pageWc || pageWc.isDestroyed()) return;
  const chromeView = win.__djxxrPopupChromeView;
  if (!chromeView || chromeView.webContents.isDestroyed()) return;
  const url = (() => {
    try {
      return pageWc.getURL();
    } catch {
      return '';
    }
  })();
  const payload = chromePayloadFromUrl(url, win.__djxxrPopupCert || null);
  try {
    const titleHost = payload.host || 'Vio';
    win.setTitle(titleHost);
  } catch {}
  try {
    const locale = require('../lib/locale.cjs');
    const strings = {};
    for (const k of [
      'barTitle',
      'panelAria',
      'connection',
      'secure',
      'https',
      'insecure',
      'issuedTo',
      'issuer',
      'validUntil',
      'certNoDetails',
      'noTls',
    ]) {
      strings[k] = locale.t(`main.popup.${k}`);
    }
    chromeView.webContents.send('djxxr-popup-chrome-update', {
      ...payload,
      strings,
      lang: locale.getAppLocale(),
    });
  } catch {}
  void readCertSummary(pageWc).then((cert) => {
    if (!cert || win.isDestroyed()) return;
    win.__djxxrPopupCert = cert;
    const next = chromePayloadFromUrl(url, cert);
    try {
      chromeView.webContents.send('djxxr-popup-chrome-update', next);
    } catch {}
  });
}

// Thin read-only URL bar above the guest page (WebContentsView).
function attachPopupUrlChrome(childWin) {
  if (!childWin || childWin.isDestroyed() || childWin.__djxxrPopupChrome) return;
  childWin.__djxxrPopupChrome = true;
  ensureChromeIpc();

  const pageWc = childWin.webContents;
  childWin.__djxxrPopupPageWc = pageWc;

  let chromeView;
  try {
    chromeView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'popup-chrome-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });
    chromeView.setBackgroundColor('#10131a');
    childWin.contentView.addChildView(chromeView);
    childWin.__djxxrPopupChromeView = chromeView;
    chromeView.webContents.loadFile(path.join(__dirname, 'popup-chrome.html'));
  } catch (err) {
    console.warn('[popup] chrome view', err);
    return;
  }

  const layout = () => {
    if (childWin.isDestroyed()) return;
    try {
      const [cw, ch] = childWin.getContentSize();
      const root = childWin.contentView;
      chromeView.setBounds({ x: 0, y: 0, width: cw, height: TOOLBAR_H });
      for (const v of root.children) {
        if (v !== chromeView) {
          v.setBounds({ x: 0, y: TOOLBAR_H, width: cw, height: Math.max(50, ch - TOOLBAR_H) });
        }
      }
    } catch (err) {
      console.warn('[popup] layout', err);
    }
  };

  layout();
  childWin.on('resize', layout);
  // First paint sometimes before children settle
  setTimeout(layout, 0);
  setTimeout(layout, 50);

  const refresh = () => pushChromeUpdate(childWin, pageWc);
  pageWc.on('did-navigate', refresh);
  pageWc.on('did-navigate-in-page', refresh);
  pageWc.on('did-redirect-navigation', refresh);
  pageWc.on('page-title-updated', refresh);
  pageWc.on('dom-ready', () => {
    refresh();
    try {
      void pageWc.insertCSS(DARK_SCROLLBAR_CSS);
    } catch {}
  });
  pageWc.on('did-finish-load', refresh);
  refresh();
}

// Track clicks / keys so we can approximate Chromium's user-activation for popups.
function attachGestureTracker(wc) {
  if (!wc || wc.isDestroyed() || wc.__djxxrPopupGesture) return;
  wc.__djxxrPopupGesture = true;
  // Only real input counts.
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown') noteGesture(wc);
  });
  wc.on('before-mouse-event', (_e, mouse) => {
    if (mouse?.type === 'mouseDown' || mouse?.type === 'mouseUp') noteGesture(wc);
  });
  wc.on('input-event', (_e, input) => {
    try {
      if (/^(mouseDown|rawKeyDown|gestureTap)$/.test(String(input?.type))) noteGesture(wc);
    } catch {}
  });
}

function handleWindowOpen(openerWc, ctx) {
  const url = String(ctx.url || '');
  const disposition = String(ctx.disposition || 'default');
  const features = String(ctx.features || '');
  const torMode = Boolean(ctx.torMode);
  const r = ctx.isAllowedNav(url);
  const background = disposition === 'background-tab';
  const openerUrl = (() => {
    try {
      return openerWc.getURL();
    } catch {
      return '';
    }
  })();
  const openerOrigin = originOf(openerUrl);

  const blank = !url || url === 'about:blank';
  // A web page may not open files from the user's disk; a local page may link to another one.
  const fromFile = /^file:/i.test(openerUrl);
  const navOk = /^file:/i.test(url) && !fromFile ? false : r.ok;
  const decision = decideWindowOpen({
    url,
    disposition,
    features,
    torMode,
    navOk,
    hasGesture: hasRecentGesture(openerWc),
    originAllowed: isPopupAllowedForOrigin(openerOrigin),
  });

  if (decision === 'open-tab' || decision === 'allow-popup') {
    openedSinceGesture.set(openerWc, (openedSinceGesture.get(openerWc) || 0) + 1);
  }
  if (decision === 'open-tab') {
    if (!blank && ctx.onOpenUrl) {
      ctx.onOpenUrl(url, {
        background,
        // Shift and a click. A window with a size, asked for by the page, never gets here.
        window: disposition === 'new-window' && !features && !ctx.post,
        opener: openerUrl,
        referrer: ctx.referrer,
        post: ctx.post,
      });
    }
    return { action: 'deny' };
  }
  if (decision === 'block') {
    console.log('[popup] blocked (no gesture)');
    if (ctx.onPopupBlocked) {
      ctx.onPopupBlocked({ url, origin: openerOrigin, webContentsId: openerWc.id });
    }
    return { action: 'deny' };
  }
  if (decision === 'allow-popup') {
    const oauth = blank || looksLikeOauthUrl(url);
    const width = parseFeatureSize(features, 'width', oauth || blank ? 520 : 900);
    const height = parseFeatureSize(features, 'height', oauth || blank ? 680 : 700);

    console.log('[popup] allow BrowserWindow', {
      url: url.slice(0, 120),
      width,
      height,
      openerId: openerWc.id,
      sessionSame: true,
      chrome: true,
    });

    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width,
        height: height + TOOLBAR_H,
        autoHideMenuBar: true,
        backgroundColor: '#08090c',
        title: 'Vio',
        webPreferences: {
          session: openerWc.session,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webviewTag: false,
          spellcheck: true,
          nativeWindowOpen: true,
        },
      },
    };
  }

  if (!torMode && r.ok === 'prompt' && ctx.askExternal) {
    void ctx.askExternal(url, openerWc);
  }
  return { action: 'deny' };
}

const BLANK_POPUP_CLOSE_MS = 15_000;

// about:blank popups are allowed without a gesture (OAuth openers navigate them a moment later).
function closeIfStillBlank(childWin) {
  const timer = setTimeout(async () => {
    try {
      if (!childWin || childWin.isDestroyed()) return;
      const wc = childWin.webContents;
      const url = String(wc.getURL() || '');
      if (url && url !== 'about:blank') return;
      if (wc.isLoading()) return;
      const len = await wc
        .executeJavaScript(
          '(() => { try { return document.body ? document.body.innerHTML.trim().length : 0; } catch (e) { return 1; } })()',
          false,
        )
        .catch(() => 1);
      if (!childWin.isDestroyed() && Number(len) === 0) {
        console.log('[popup] closing blank popup that never navigated', { childId: wc.id });
        childWin.close();
      }
    } catch (err) {
      console.warn('[popup] blank popup check', err && err.message);
    }
  }, BLANK_POPUP_CLOSE_MS);
  childWin.once('closed', () => clearTimeout(timer));
}

function attachDidCreateWindow(openerWc, onChild) {
  if (!openerWc || openerWc.isDestroyed() || openerWc.__djxxrDidCreateWin) return;
  openerWc.__djxxrDidCreateWin = true;
  openerWc.on('did-create-window', (childWin, details) => {
    console.log('[popup] did-create-window', {
      url: String(details?.url || '').slice(0, 120),
      frameName: details?.frameName,
      childId: childWin?.webContents?.id,
    });
    try {
      childWin.setMenuBarVisibility(false);
    } catch {}

    trackPopupChild(openerWc, childWin);
    attachPopupUrlChrome(childWin);
    const startUrl = String(details?.url || '');
    if (!startUrl || startUrl === 'about:blank') closeIfStillBlank(childWin);
    try {
      const uaChrome = require('../privacy/ua-chrome.cjs');
      void uaChrome.applyToWebContents(childWin.webContents, { tor: false });
    } catch (err) {
      console.warn('[popup] ua-chrome', err);
    }
    try {
      const googleLogin = require('../privacy/google-login.cjs');
      googleLogin.attachGoogleAccountsHardening(childWin.webContents, { torMode: false });
    } catch (err) {
      console.warn('[popup] google-login harden', err);
    }

    childWin.webContents.setWindowOpenHandler((d) =>
      handleWindowOpen(childWin.webContents, {
        url: d.url,
        disposition: d.disposition,
        features: d.features,
        torMode: false,
        isAllowedNav: (u) => {
          try {
            return require('./security.cjs').isAllowedNavigation(u);
          } catch {
            return { ok: false };
          }
        },
        onOpenUrl: (u) => {
          try {
            childWin.loadURL(u);
          } catch {}
        },
        hostWindow: childWin,
      }),
    );
    if (typeof onChild === 'function') onChild(childWin);
  });
}

module.exports = {
  noteGesture,
  hasRecentGesture,
  lastGesture,
  attachGestureTracker,
  handleWindowOpen,
  attachDidCreateWindow,
  attachPopupUrlChrome,
  trackPopupChild,
  allowPopupsForOrigin,
  disallowPopupsForOrigin,
  isPopupAllowedForOrigin,
  looksLikeOauthUrl,
  looksLikePopupFeatures,
  parseFeatureSize,
  registrableDomain,
  GESTURE_MS,
  TOOLBAR_H,
  DARK_SCROLLBAR_CSS,
};
