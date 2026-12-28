'use strict';

/**
 * Runs in extension pages and service workers just before the preload of
 * electron-chrome-extensions (e-c-e), which adds the missing `chrome.*` APIs.
 *
 * 1. Chromium has a built-in `browser` namespace beside `chrome`. e-c-e completes only
 *    `chrome`, so extensions that prefer `browser` (uBlock Origin, SponsorBlock,
 *    Violentmonkey…) found no browserAction, permissions, cookies… there and died on
 *    their first line. Here `browser` gets the same objects.
 * 2. e-c-e freezes `chrome`; polyfills that add to it (SponsorBlock) threw and stopped the
 *    whole service worker. The APIs from e-c-e are locked one by one instead: they must
 *    stay locked, because Chromium installs its own bindings again whenever another
 *    extension starts and would replace them.
 *
 * 3. chrome.runtime.onInstalled never fires in Electron: main knows about installs and
 *    updates and the event is raised from here.
 *
 * Only extension contexts: a web page never gets past the first check.
 */
(function extensionPreload() {
  const { contextBridge, ipcRenderer } = require('electron');
  if (process.type !== 'service-worker' && !location.href.startsWith('chrome-extension://')) return;

  function prepare() {
    // Everything e-c-e defines (apiDefinitions in its preload).
    const APIS = [
      'action',
      'browserAction',
      'commands',
      'contextMenus',
      'cookies',
      'downloads',
      'extension',
      'i18n',
      'notifications',
      'permissions',
      'privacy',
      'runtime',
      'storage',
      'tabs',
      'topSites',
      'webNavigation',
      'webRequest',
      'windows',
    ];
    /** @type {Set<Function>} */
    const installListeners = new Set();
    let installDetails = null;
    const onInstalled = {
      addListener(fn) {
        installListeners.add(fn);
        // Added late (after an await in the extension): still tell it.
        if (installDetails) queueMicrotask(() => fn(installDetails));
      },
      removeListener: (fn) => void installListeners.delete(fn),
      hasListener: (fn) => installListeners.has(fn),
      hasListeners: () => installListeners.size > 0,
    };
    const finish = (chrome) => {
      if (chrome.runtime) {
        Object.defineProperty(chrome.runtime, 'onInstalled', { value: onInstalled, enumerable: true });
      }
      const mv2 = chrome.runtime?.getManifest?.().manifest_version === 2;
      // Manifest V2 extensions were written when Chrome had no `browser`: their polyfills
      // wrap `chrome` (which has no promises there) unless they find a `browser.runtime`.
      // It cannot simply be deleted: Chromium would put a bare one back.
      const browser = mv2 ? Object.create(null) : globalThis.browser || {};
      if (mv2) Object.defineProperty(browser, 'runtime', { value: undefined });
      for (const name of Object.keys(chrome)) {
        if (APIS.includes(name)) {
          const locked = { value: chrome[name], enumerable: true, writable: false, configurable: false };
          Object.defineProperty(chrome, name, locked);
          if (!(name in browser) || !mv2) Object.defineProperty(browser, name, locked);
        } else if (!(name in browser)) {
          Object.defineProperty(browser, name, {
            get: () => chrome[name],
            enumerable: true,
            configurable: true,
          });
        }
      }
      Object.defineProperty(globalThis, 'browser', {
        value: browser,
        writable: true,
        configurable: true,
      });
    };
    const freeze = Object.freeze;
    Object.freeze = function (target) {
      if (target !== globalThis.chrome) return freeze(target);
      Object.freeze = freeze;
      finish(target);
      return target;
    };
    return (details) => {
      installDetails = details;
      for (const fn of installListeners) {
        try {
          fn(details);
        } catch (err) {
          console.error(err);
        }
      }
    };
  }

  const raiseInstalled =
    process.contextIsolated === false
      ? prepare()
      : contextBridge.executeInMainWorld({ func: prepare });
  ipcRenderer
    .invoke('vio:extension-install-event')
    .then((details) => details && raiseInstalled(details))
    .catch(() => {});
})();
