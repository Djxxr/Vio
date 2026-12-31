'use strict';

const { session } = require('electron');
const secondAccount = require('../lib/second-account.cjs');
const { mayWriteToDisk } = require('../lib/ephemeral-session.cjs');
const extensions = require('../extensions/extensions.cjs');
const { isPanel } = require('../extensions/side-panel.cjs');
const { cleanLinks } = require('../privacy/clean-links.cjs');
const pageFirst = require('./page-first-keys.cjs');
const popupKeys = require('./popup-keys.cjs');
const { openers } = require('../privacy/opened-by-page.cjs');

function createWireGuest(deps) {
  const {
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
    getMainWindow,
    certificate,
    history,
    mouseNav,
    shortcutsGuest,
    hiddenElements,
  } = deps;

  function hostFor(guestWc) {
    const win = contextMenu.hostWindowForGuest(guestWc);
    const owner = win && win.__djxxrPopupHost ? win.__djxxrPopupHost : win;
    return owner && !owner.isDestroyed() ? owner : getMainWindow();
  }

  function wireGuestTypingSound(guestWc) {
    guestWc.on('before-input-event', (_event, input) => {
      if (!input || input.type !== 'keyDown') return;
      if (input.isAutoRepeat || input.control || input.meta || input.alt) return;
      const key = typeof input.key === 'string' ? input.key : '';
      const code = typeof input.code === 'string' ? input.code : '';
      const typing =
        key.length === 1 ||
        key === 'Backspace' ||
        key === 'Enter' ||
        key === ' ' ||
        code === 'Space' ||
        code === 'Backspace' ||
        code === 'Enter' ||
        code === 'NumpadEnter' ||
        code.startsWith('Key') ||
        code.startsWith('Digit');
      if (!typing) return;
      try {
        hostFor(guestWc)?.webContents.send('shell:guest-key', { key, code });
      } catch {}
    });
  }

  function wireGuestChromeShortcuts(guestWc) {
    const popup = guestWc.getType() === 'window';
    pageFirst.attach(guestWc, (payload) => {
      if (popup && popupKeys.run(guestWc, payload)) return;
      hostFor(guestWc)?.webContents.send('shell:shortcut', payload);
    });
    if (popup) {
      guestWc.on('zoom-changed', (_event, direction) =>
        popupKeys.zoom(guestWc, direction === 'in' ? popupKeys.STEP : -popupKeys.STEP),
      );
    }
    guestWc.on('before-input-event', (event, input) => {
      // Ctrl/Meta release only (no other keys): lets the Ctrl+Tab switcher commit while a page has
      // focus.
      if (input.type === 'keyUp') {
        if (input.key === 'Control' || input.key === 'Meta') {
          try {
            hostFor(guestWc)?.webContents.send('shell:shortcut', { key: input.key, type: 'keyUp' });
          } catch {}
        }
        return;
      }
      if (input.type !== 'keyDown') return;
      const payload = shortcutsGuest.normalizeInput(input);
      const host = hostFor(guestWc);

      if (payload.key === 'Escape') {
        let trap = false;
        try {
          trap = Boolean(host?.__djxxrShortcutTrap);
        } catch {}
        let loading = false;
        try {
          loading = typeof guestWc.isLoading === 'function' && guestWc.isLoading();
        } catch {}
        if (!loading && !trap) return;
        event.preventDefault();
        if (loading) {
          try {
            guestWc.stop();
          } catch {}
        }
        host?.webContents.send('shell:shortcut', payload);
        return;
      }

      if (pageFirst.isPageFirst(payload)) return;
      if (popup && popupKeys.run(guestWc, payload)) {
        event.preventDefault();
        return;
      }
      if (!shortcutsGuest.isGuestChromeShortcut(input)) {
        const normal = guestWc.session === session.fromPartition('persist:main');
        if (normal && extensions.runShortcut(input)) event.preventDefault();
        return;
      }
      event.preventDefault();
      host?.webContents.send('shell:shortcut', payload);
    });
  }

  function wireGuestNavigation(guestWc) {
    if (!guestWc || guestWc.isDestroyed?.() || isPanel(guestWc)) return;
    if (guestWc.__djxxrGuestWired) return;
    guestWc.__djxxrGuestWired = true;
    const blockedKey = String(guestWc.id);
    guestWc.on('did-start-navigation', (details) => {
      if (details?.isMainFrame && !details.isSameDocument) adblock.resetTabBlockedCount(blockedKey);
    });
    // The list of what was blocked would stay behind every closed tab.
    guestWc.once('destroyed', () => adblock.resetTabBlockedCount(blockedKey));
    const torMode = tor.isTorWebContents(guestWc);
    if (guestWc.getType() === 'webview') hiddenElements.watch(guestWc, { tor: torMode });
    if (!torMode) require('./light-pages.cjs').attach(guestWc);
    const privateMode = !torMode && !mayWriteToDisk(guestWc);
    if (!torMode) {
      void uaChrome.applyToWebContents(guestWc, { tor: false });
      let isWebview = false;
      try {
        isWebview = typeof guestWc.getType === 'function' && guestWc.getType() === 'webview';
      } catch {
        isWebview = false;
      }
      if (isWebview) {
        try {
          const googleLogin = require('../privacy/google-login.cjs');
          googleLogin.attachGoogleAccountsHardening(guestWc, { torMode: false });
        } catch (err) {
          console.warn('[google-login] attach', err);
        }
      }
    }
    security.attachNavigationGuards(guestWc, {
      askExternal: torMode ? null : askExternalProtocol,
      torMode,
      getHostWindow: () => {
        try {
          return contextMenu.hostWindowForGuest(guestWc) || getMainWindow();
        } catch {
          return getMainWindow();
        }
      },
      onOpenUrl: (url, extra = {}) => {
        const host = hostFor(guestWc);
        if (!torMode && extra.opener) {
          openers.note({ url, opener: extra.opener, referrer: extra.referrer, post: extra.post });
        }
        host?.webContents.send('shell:open-url', {
          url,
          tor: torMode,
          private: privateMode || windowMode.getWindowMeta(host).mode === 'private',
          background: Boolean(extra.background),
          window: Boolean(extra.window) && !torMode && !secondAccount.isSecond(guestWc.session),
          second: secondAccount.isSecond(guestWc.session),
        });
      },
      onPopupBlocked: (info) => {
        const host = hostFor(guestWc);
        host?.webContents.send('shell:popup-blocked', info || {});
      },
      onPopupWindow: (childWin) => {
        try {
          wireGuestNavigation(childWin.webContents);
        } catch (err) {
          console.warn('[popup] wire guest', err);
          try {
            certificate.attachCertificateHandler(childWin.webContents, {
              getMainWindow: () => hostFor(childWin.webContents),
              torMode: false,
            });
          } catch (e2) {
            console.warn('[popup] cert attach', e2);
          }
        }
      },
    });
    certificate.attachCertificateHandler(guestWc, {
      getMainWindow: () => hostFor(guestWc),
      torMode,
    });
    if (torMode) {
      tor.hardenGuestWebContents(guestWc);
      spellcheck.applyToWebContents(guestWc, { tor: true });
    } else {
      privacy.hardenGuest(guestWc);
      spellcheck.applyToWebContents(guestWc, { tor: false });
      guestWc.__djxxrHttpsUpgrade = null;

      const linkPreviewGuests = require('./link-preview-guests.cjs');
      const recordGuestVisit = (url, title, soft) => {
        try {
          // Private windows never write history.
          if (!mayWriteToDisk(guestWc)) return;
          // Shift+hover preview webviews must not pollute browsing history
          if (linkPreviewGuests.has(guestWc.id)) return;
          history.recordVisit({
            url: String(url || ''),
            title: String(title || '').slice(0, 499),
            soft: Boolean(soft),
            typed: false,
            tor: false,
          });
        } catch (err) {
          console.error('[history] recordVisit', err);
        }
      };

      const guestId = guestWc.id;
      guestWc.once('destroyed', () => cleanLinks.forget(guestId));
      guestWc.on('will-navigate', (_event, url) => {
        cleanLinks.forget(guestId);
        if (privacy.isException(url)) return;
        const mode = privacy.getConfig().httpsOnly;
        const secure =
          /^http:\/\//i.test(url) &&
          !/^http:\/\/(localhost|127\.|\[::1\])/i.test(url) &&
          (mode === 'upgrade' || mode === 'block');
        const upgraded = (address) =>
          secure ? address.replace(/^http:\/\//i, 'https://') : address;
        const next = upgraded(privacy.stripTrackingParams(url));
        if (next === url) return;
        cleanLinks.expect(
          guestId,
          url,
          // The address a form is sent to stays as it is: a site may need every part of it.
          (method) => (method === 'GET' ? next : mode === 'block' && secure ? upgraded(url) : ''),
          () => {
            if (secure) guestWc.__djxxrHttpsUpgrade = privacy.stripTrackingParams(url);
          },
        );
      });
      guestWc.on('did-fail-load', (_e, errorCode, _desc, validatedURL, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return;
        const httpOriginal = guestWc.__djxxrHttpsUpgrade;
        if (!httpOriginal || !validatedURL || !/^https:/i.test(validatedURL)) return;
        guestWc.__djxxrHttpsUpgrade = null;
        const st = privacy.getConfig();
        if (st.httpsOnly === 'upgrade') {
          guestWc.loadURL(httpOriginal).catch(() => {});
          return;
        }
        if (st.httpsOnly === 'block') {
          hostFor(guestWc)?.webContents.send('shell:https-warn', {
            httpUrl: httpOriginal,
            httpsUrl: validatedURL,
            errorCode,
          });
        }
      });
      guestWc.on('did-navigate', (_e, url) => {
        privacy.hardenGuest(guestWc);
        if (/^https:/i.test(url || '')) guestWc.__djxxrHttpsUpgrade = null;
        recordGuestVisit(url, guestWc.getTitle() || '', false);
      });
      guestWc.on('did-finish-load', () => {
        privacy.hardenGuest(guestWc);
        try {
          recordGuestVisit(guestWc.getURL(), guestWc.getTitle() || '', true);
        } catch {}
      });
      guestWc.on('page-title-updated', (_e, title) => {
        try {
          recordGuestVisit(guestWc.getURL(), title, true);
        } catch {}
      });
    }

    contextMenu.attachContextMenu(guestWc, {
      getMainWindow: () => {
        try {
          return contextMenu.hostWindowForGuest(guestWc) || getMainWindow();
        } catch {
          return getMainWindow();
        }
      },
      isTor: (wc) => tor.isTorWebContents(wc),
      isPrivate: (wc) => !tor.isTorWebContents(wc) && !mayWriteToDisk(wc),
      openUrl: (url, opts = {}) => {
        const win = hostFor(guestWc);
        win?.webContents.send('shell:open-url', {
          url,
          tor: Boolean(opts.tor),
          private: Boolean(opts.private),
          background: Boolean(opts.background),
          beside: Boolean(opts.beside),
          second: !opts.tor && secondAccount.isSecond(guestWc.session),
        });
      },
      askRenderer: (action, payload = {}) => {
        const win = hostFor(guestWc);
        win?.webContents.send('shell:context-action', { action, ...payload });
      },
      canInspect: () => Boolean(global.__djxxrAllowInspect),
    });

    wireGuestChromeShortcuts(guestWc);
    wireGuestTypingSound(guestWc);
    try {
      const host =
        BrowserWindow.fromWebContents(guestWc) ||
        (typeof guestWc.getOwnerBrowserWindow === 'function'
          ? guestWc.getOwnerBrowserWindow()
          : null);
      mouseNav.attachSideButtons(guestWc, {
        host: host && !host.isDestroyed() ? host : undefined,
        label: `guest:${guestWc.id}`,
      });
    } catch (err) {
      mouseNav.log('attach guest fail', err && err.message);
    }
  }

  return { wireGuestNavigation };
}

module.exports = { createWireGuest };
