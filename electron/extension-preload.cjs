'use strict';

// Runs in extension pages and service workers just before the preload of electron-chrome-extensions
// (e-c-e), which adds the missing `chrome.*` APIs. 1. Chromium has a built-in `browser` namespace
// beside `chrome`. e-c-e completes only `chrome`, so extensions that prefer `browser` (uBlock Origin,
// SponsorBlock, Violentmonkey…) found no browserAction, permissions, cookies… there and died on their
// first line.
(function extensionPreload() {
  const { contextBridge, ipcRenderer } = require('electron');
  if (process.type !== 'service-worker' && !location.href.startsWith('chrome-extension://')) return;

  function prepare() {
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
    const installListeners = new Set();
    let installDetails = null;
    const onInstalled = {
      addListener(fn) {
        installListeners.add(fn);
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
