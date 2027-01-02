/* global ImageData, OffscreenCanvas, FileReader, btoa */
'use strict';

// Runs in extension pages and service workers just before the preload of electron-chrome-extensions
// (e-c-e), and completes its work as soon as it is done:
// 1. Chromium has a built-in `browser` namespace beside `chrome`. e-c-e completes only `chrome`, so
//    extensions that prefer `browser` found no browserAction, permissions, cookies… and died on their
//    first line.
// 2. The chrome.* functions that neither Electron nor e-c-e has (main side: chrome-apis.cjs).
(function extensionPreload() {
  const { contextBridge, ipcRenderer } = require('electron');
  if (process.type === 'service-worker') {
    // Workers of web pages come here too, and nothing of this is for them. e-c-e would leave them an
    // `electron` object that cannot be deleted: the main side refuses its calls, but a page could tell Vio
    // by it. The name is taken until e-c-e has given up; page-worker-preload.cjs frees it.
    const isPage = contextBridge.executeInMainWorld({
      func: () => {
        if (globalThis.location.href.startsWith('chrome-extension://')) return false;
        Object.defineProperty(globalThis, 'electron', { value: null, configurable: true });
        return true;
      },
    });
    if (isPage) return;
  } else if (!location.href.startsWith('chrome-extension://')) return;
  // e-c-e writes every call and its answer to the console, and the process keeps them. This is the
  // console of the preloads only: the extension has its own.
  if (process.contextIsolated !== false) console.log = () => {};

  function prepare(bridge) {
    const CHANGED = [
      'action',
      'bookmarks',
      'browserAction',
      'commands',
      'contextMenus',
      'cookies',
      'debugger',
      'declarativeContent',
      'downloads',
      'extension',
      'fontSettings',
      'history',
      'i18n',
      'identity',
      'notifications',
      'omnibox',
      'permissions',
      'privacy',
      'runtime',
      'search',
      'sessions',
      'sidePanel',
      'storage',
      'tabCapture',
      'tabGroups',
      'tabs',
      'topSites',
      'userScripts',
      'webNavigation',
      'webRequest',
      'windows',
    ];

    // An extension may use these only after the user agreed, and it looks for the name to know. With the name
    // there and every call refused, it stopped in the middle of its work.
    const OPTIONAL = [
      'bookmarks',
      'contextMenus',
      'cookies',
      'declarativeContent',
      'downloads',
      'fontSettings',
      'history',
      'management',
      'notifications',
      'privacy',
      'search',
      'sessions',
      'tabCapture',
      'tabGroups',
      'topSites',
      'webNavigation',
      'webRequest',
    ];

    // Before e-c-e puts the local storage in its place.
    const nativeSync = globalThis.chrome?.storage?.sync;

    const makeEvent = () => {
      const listeners = new Set();
      return {
        listeners,
        api: {
          addListener: (fn) => void listeners.add(fn),
          removeListener: (fn) => void listeners.delete(fn),
          hasListener: (fn) => listeners.has(fn),
          hasListeners: () => listeners.size > 0,
        },
      };
    };
    const emit = (listeners, ...args) => {
      for (const fn of [...listeners]) {
        try {
          fn(...args);
        } catch (err) {
          console.error(err);
        }
      }
    };

    const installed = makeEvent();
    const started = makeEvent();
    let installDetails = null;
    installed.api.addListener = (fn) => {
      installed.listeners.add(fn);
      if (installDetails) queueMicrotask(() => fn(installDetails));
    };

    function complete(chrome) {
      const id = chrome.runtime.id;
      const manifest = chrome.runtime.getManifest();
      const may = [...(manifest.permissions || []), ...(manifest.optional_permissions || [])];
      const define = (target, name, value) =>
        Object.defineProperty(target, name, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });

      const plainError = (err) =>
        new Error(
          String(err?.message || err).replace(
            /^Error invoking remote method '[^']*': (\w*Error: )?/,
            '',
          ),
        );
      const call = (name, args) =>
        bridge.call(id, name, args).catch((err) => {
          throw plainError(err);
        });
      const method =
        (name, change) =>
        (...args) => {
          const done = typeof args.at(-1) === 'function' ? args.pop() : null;
          const answer = Promise.resolve(change ? change(...args) : args).then((a) =>
            call(name, a),
          );
          if (!done) return answer;
          answer.then(
            (value) => done(value),
            (err) => {
              define(chrome.runtime, 'lastError', { message: err.message });
              try {
                done();
              } finally {
                delete chrome.runtime.lastError;
              }
            },
          );
        };

      // One IPC listener per event: e-c-e could not remove the ones it added, so a removed listener kept
      // running, and hasListener() threw.
      const events = new Map();
      const eventNamed = (name) => {
        if (!events.has(name)) {
          const e = makeEvent();
          let asked = false;
          e.api.addListener = (fn) => {
            e.listeners.add(fn);
            if (asked) return;
            asked = true;
            bridge.listen(id, name, (...args) => emit(e.listeners, ...args));
          };
          events.set(name, e);
        }
        return events.get(name).api;
      };
      const unused = () => makeEvent().api;
      const libraryEvent = Object.getPrototypeOf(chrome.tabs?.onCreated || {});
      if (libraryEvent && libraryEvent !== Object.prototype) {
        libraryEvent.addListener = function (fn) {
          eventNamed(this.name).addListener(fn);
        };
        libraryEvent.removeListener = function (fn) {
          eventNamed(this.name).removeListener(fn);
        };
        libraryEvent.hasListener = function (fn) {
          return eventNamed(this.name).hasListener(fn);
        };
        libraryEvent.hasListeners = function () {
          return eventNamed(this.name).hasListeners();
        };
      }

      define(chrome.runtime, 'onInstalled', installed.api);
      define(chrome.runtime, 'onStartup', started.api);
      const fill = (name, members) => {
        if (!chrome[name]) define(chrome, name, {});
        for (const [key, value] of Object.entries(members)) {
          if (chrome[name][key] === undefined) define(chrome[name], key, value);
        }
      };
      const replace = (name, members) => {
        if (!chrome[name]) define(chrome, name, {});
        for (const [key, value] of Object.entries(members)) define(chrome[name], key, value);
      };
      const nothing = async () => {};

      fill('runtime', {
        setUninstallURL: nothing,
        requestUpdateCheck: async () => ({ status: 'no_update', version: '' }),
      });
      fill('extension', { getBackgroundPage: () => null });

      // Parts of Chrome that Vio does not have. Without the names an extension stops on the line that
      // mentions them, and nothing of it works.
      const names = (list) =>
        Object.fromEntries(list.map((n) => [n.replace(/[A-Z]/g, '_$&').toUpperCase(), n]));
      if (may.includes('contextMenus'))
        fill('contextMenus', {
          ACTION_MENU_TOP_LEVEL_LIMIT: 6,
          ItemType: names(['normal', 'checkbox', 'radio', 'separator']),
          ContextType: {
            ...names(
              'all page frame selection link editable image video audio launcher'.split(' '),
            ),
            ...{ BROWSER_ACTION: 'browser_action', PAGE_ACTION: 'page_action', ACTION: 'action' },
          },
        });
      if (may.includes('notifications'))
        fill('notifications', {
          TemplateType: names(['basic', 'image', 'list', 'progress']),
          PermissionLevel: names(['granted', 'denied']),
        });
      if (may.includes('identity'))
        fill('identity', { getProfileUserInfo: async () => ({ email: '', id: '' }) });
      if (manifest.omnibox)
        fill('omnibox', {
          setDefaultSuggestion: nothing,
          onInputStarted: unused(),
          onInputChanged: unused(),
          onInputEntered: unused(),
          onInputCancelled: unused(),
          onDeleteSuggestion: unused(),
        });
      if (may.includes('declarativeContent')) {
        const shape = () =>
          class {
            constructor(values) {
              Object.assign(this, values);
            }
          };
        fill('declarativeContent', {
          PageStateMatcher: shape(),
          ShowAction: shape(),
          ShowPageAction: shape(),
          SetIcon: shape(),
          RequestContentScript: shape(),
          onPageChanged: {
            ...unused(),
            addRules: (rules, done) => done?.(rules),
            removeRules: (ids, done) => (typeof ids === 'function' ? ids : done)?.(),
            getRules: (ids, done) => (typeof ids === 'function' ? ids : done)?.([]),
          },
        });
      }

      // e-c-e gives the local storage as "managed": what the extension saved itself looked like orders
      // of a company administrator.
      const noPolicy = {
        get: (keys, done) => {
          const cb = typeof keys === 'function' ? keys : done;
          const found = keys && typeof keys === 'object' && !Array.isArray(keys) ? { ...keys } : {};
          if (cb) queueMicrotask(() => cb(found));
          else return Promise.resolve(found);
        },
        getBytesInUse: async () => 0,
        set: () => Promise.reject(new Error('This is a read-only store.')),
        remove: () => Promise.reject(new Error('This is a read-only store.')),
        clear: () => Promise.reject(new Error('This is a read-only store.')),
        onChanged: unused(),
      };
      if (chrome.storage) replace('storage', { managed: noPolicy });

      // e-c-e gives the local storage as "sync" as well, and the scripts in pages have the real one: what
      // was set on the options page never reached them. Settings from that time are carried over once.
      if (chrome.storage && nativeSync?.get) {
        const carryOver = async () => {
          if ((await call('vio.oldSync', [])) !== 'move') return;
          try {
            const [old, now] = [await chrome.storage.local.get(null), await nativeSync.get(null)];
            const moved = {};
            const bytes = (data) => new TextEncoder().encode(JSON.stringify(data)).length;
            let room = 90_000 - bytes(now);
            // Settings are small, and what is big is mostly a cache.
            const sized = Object.entries(old)
              .map((entry) => [bytes(entry), ...entry])
              .sort((a, b) => a[0] - b[0]);
            for (const [size, key, value] of sized.slice(0, 400)) {
              if (size > 8000 || size > room) break;
              room -= size;
              moved[key] = value;
            }
            await nativeSync.set(moved);
          } finally {
            await call('vio.oldSyncMoved', []);
          }
        };
        let ready = false;
        const waiting = carryOver()
          .catch(() => {})
          .then(() => (ready = true));
        const sync = {};
        for (const key in nativeSync) {
          const native = nativeSync[key];
          if (typeof native !== 'function') sync[key] = native;
          else
            sync[key] = (...args) =>
              ready
                ? native.apply(nativeSync, args)
                : waiting.then(() => native.apply(nativeSync, args));
        }
        replace('storage', { sync });
      }

      // A tab that is gone is an error, and not a tab without an address.
      if (chrome.tabs?.get) replace('tabs', { get: method('tabs.get') });
      fill('tabs', {
        TAB_ID_NONE: -1,
        captureVisibleTab: method('tabs.captureVisibleTab', (win, options) =>
          win && typeof win === 'object' ? [undefined, win] : [win ?? undefined, options],
        ),
        detectLanguage: method('tabs.detectLanguage'),
        discard: method('tabs.discard'),
        duplicate: method('tabs.duplicate'),
        highlight: method('tabs.highlight'),
        move: method('tabs.move'),
        group: method('tabs.group'),
        ungroup: method('tabs.ungroup'),
        onHighlighted: unused(),
        onMoved: unused(),
        onAttached: unused(),
        onDetached: unused(),
      });

      // "activeTab" lets a clicked extension into the page, which Electron cannot do. So the user is
      // asked when it really tries, and a yes starts the extension again with that access.
      const entering = chrome.scripting ? ['scripting', chrome.scripting] : ['tabs', chrome.tabs];
      if (may.includes('activeTab')) {
        for (const name of ['executeScript', 'insertCSS']) {
          const native = entering[1]?.[name];
          if (!native) continue;
          define(entering[1], name, (...args) => {
            const done = typeof args.at(-1) === 'function' ? args.pop() : null;
            const answer = Promise.resolve(native.apply(entering[1], args)).catch(async (err) => {
              if (!/cannot access/i.test(String(err?.message))) throw err;
              const tabId =
                args[0]?.target?.tabId ?? (typeof args[0] === 'number' ? args[0] : null);
              if (await call('vio.askSite', [tabId]).catch(() => false))
                return new Promise(() => {});
              throw err;
            });
            if (!done) return answer;
            answer.then(done, () => done());
          });
        }
      }
      // An extension that can drive pages reaches them this way too, so the guard of Vio looks here as well.
      if ((manifest.permissions || []).includes('debugger')) {
        const guarded = (api, name, action, tabIdOf) => {
          const native = api?.[name];
          if (!native) return;
          define(api, name, (...args) => {
            const done = typeof args.at(-1) === 'function' ? args.pop() : null;
            const answer = call('vio.guard', [tabIdOf(args) ?? null, action]).then(() =>
              native.apply(api, args),
            );
            if (!done) return answer;
            answer.then(done, () => done());
          });
        };
        const first = (args) => (typeof args[0] === 'number' ? args[0] : null);
        guarded(chrome.scripting, 'executeScript', 'read', (args) => args[0]?.target?.tabId);
        guarded(chrome.tabs, 'executeScript', 'read', first);
        guarded(chrome.tabs, 'sendMessage', 'message', first);
      }
      if (may.includes('tabCapture')) {
        fill('tabCapture', {
          getMediaStreamId: method('tabCapture.getMediaStreamId'),
          getCapturedTabs: async () => [],
          onStatusChanged: unused(),
        });
      }

      const button = chrome.action || chrome.browserAction;
      if (button?.setIcon) {
        // A service worker has no document, and e-c-e drew the icon only with one.
        const toUrl = async (image) => {
          if (!(image instanceof ImageData)) return image;
          const canvas = new OffscreenCanvas(image.width, image.height);
          canvas.getContext('2d').putImageData(image, 0, 0);
          const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
          return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
        };
        define(
          button,
          'setIcon',
          method('browserAction.setIcon', async (details = {}) => {
            const { imageData } = details;
            if (!imageData) return [details];
            if (imageData instanceof ImageData)
              return [{ ...details, imageData: await toUrl(imageData) }];
            const sizes = await Promise.all(
              Object.entries(imageData).map(async ([size, image]) => [size, await toUrl(image)]),
            );
            return [{ ...details, imageData: Object.fromEntries(sizes) }];
          }),
        );
        for (const [name, value] of Object.entries({
          setBadgeTextColor: nothing,
          getBadgeTextColor: async () => [255, 255, 255, 255],
          onUserSettingsChanged: unused(),
        })) {
          if (button[name] === undefined) define(button, name, value);
        }
        // The one of Electron says no to everything.
        define(button, 'isEnabled', async () => true);
      }

      replace('commands', { onCommand: eventNamed('commands.onCommand') });
      if (chrome.contextMenus) replace('contextMenus', { update: method('contextMenus.update') });

      // What request-watch.cjs and page-rules.cjs pass on. The one of Electron stays silent in Vio, and it
      // throws for "blocking", which is not for these extensions.
      if (may.includes('webRequest') && chrome.webRequest) {
        const toRegExp = (pattern) => {
          if (pattern === '<all_urls>') return /^(https?|wss?|file):/;
          const plain = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
          return new RegExp(
            `^${plain.replace(/^\.\*:/, '(https?|wss?):').replace('://.*\\.', '://(.*\\.)?')}$`,
          );
        };
        for (const name of [
          'onBeforeRequest',
          'onBeforeSendHeaders',
          'onSendHeaders',
          'onHeadersReceived',
          'onBeforeRedirect',
          'onResponseStarted',
          'onCompleted',
          'onErrorOccurred',
        ]) {
          const passed = new Map();
          define(chrome.webRequest, name, {
            addListener(fn, filter, extra) {
              if (passed.has(fn)) return;
              const urls = (filter?.urls || ['<all_urls>']).map(toRegExp);
              const types = filter?.types;
              const relay = (details) => {
                if (types && !types.includes(details.type)) return;
                if (filter?.tabId != null && filter.tabId !== details.tabId) return;
                if (urls.some((r) => r.test(details.url))) fn(details);
              };
              passed.set(fn, relay);
              eventNamed(`vio.webRequest.${name}`).addListener(relay);
              call('vio.watchRequests', [name, filter, extra]).catch(() => {});
            },
            removeListener(fn) {
              if (passed.has(fn))
                eventNamed(`vio.webRequest.${name}`).removeListener(passed.get(fn));
              passed.delete(fn);
            },
            hasListener: (fn) => passed.has(fn),
            hasListeners: () => passed.size > 0,
          });
        }
      }
      if (globalThis.registration && chrome.declarativeNetRequest) {
        const dnr = chrome.declarativeNetRequest;
        const tell = async () => {
          const all = [...(await dnr.getDynamicRules()), ...(await dnr.getSessionRules())];
          const redirects = all.filter(
            (r) =>
              r.action?.type === 'redirect' && r.condition?.resourceTypes?.includes('main_frame'),
          );
          await call('vio.pageRules', [redirects]);
        };
        for (const name of ['updateDynamicRules', 'updateSessionRules']) {
          const native = dnr[name];
          define(dnr, name, (options, done) => {
            const answer = Promise.resolve(native.call(dnr, options)).then((value) => {
              tell().catch(() => {});
              return value;
            });
            if (!done) return answer;
            answer.then(done, () => done());
          });
        }
        tell().catch(() => {});
      }

      if (may.includes('downloads')) {
        // Only this process can read a blob: address, so its content goes along.
        const readBlob = async (options) => {
          if (!options?.url?.startsWith('blob:')) return [options];
          const blob = await (await fetch(options.url)).blob();
          const url = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
          return [{ ...options, url }];
        };
        replace('downloads', {
          download: method('downloads.download', readBlob),
          search: method('downloads.search'),
          cancel: method('downloads.cancel'),
          erase: method('downloads.erase'),
          show: method('downloads.show'),
          onChanged: eventNamed('downloads.onChanged'),
          onCreated: eventNamed('downloads.onCreated'),
        });
      }
      if (may.includes('history')) {
        fill('history', {
          search: method('history.search'),
          getVisits: method('history.getVisits'),
          addUrl: method('history.addUrl'),
          deleteUrl: method('history.deleteUrl'),
          onVisited: unused(),
          onVisitRemoved: unused(),
        });
      }
      if (may.includes('topSites')) replace('topSites', { get: method('topSites.get') });
      if (may.includes('bookmarks')) {
        const members = {};
        for (const name of [
          'get',
          'getChildren',
          'getRecent',
          'getSubTree',
          'getTree',
          'search',
          'create',
          'update',
          'move',
          'remove',
          'removeTree',
        ]) {
          members[name] = method(`bookmarks.${name}`);
        }
        for (const name of ['onCreated', 'onRemoved', 'onChanged', 'onMoved'])
          members[name] = eventNamed(`bookmarks.${name}`);
        for (const name of ['onChildrenReordered', 'onImportBegan', 'onImportEnded'])
          members[name] = unused();
        fill('bookmarks', members);
      }
      if (may.includes('sessions')) {
        fill('sessions', {
          MAX_SESSION_RESULTS: 25,
          getRecentlyClosed: method('sessions.getRecentlyClosed'),
          getDevices: async () => [],
          restore: method('sessions.restore'),
          onChanged: unused(),
        });
      }
      if (may.includes('search')) fill('search', { query: method('search.query') });
      if (may.includes('fontSettings')) {
        fill('fontSettings', { getFontList: method('fontSettings.getFontList') });
      }
      if (may.includes('sidePanel') && chrome.runtime.getContexts) {
        // Chromium takes a panel of Vio for something else, and extensions look for their panels here.
        const native = chrome.runtime.getContexts.bind(chrome.runtime);
        define(chrome.runtime, 'getContexts', (filter, done) => {
          const { contextTypes, ...rest } = filter || {};
          const answer = Promise.all([native(rest), call('vio.panels', [])]).then(
            ([all, panels]) => {
              const rows = all.filter((c) => !panels.includes(c.documentUrl));
              for (const documentUrl of new Set(panels)) {
                const known = all.find((c) => c.documentUrl === documentUrl);
                if (!known && rest.documentUrls && !rest.documentUrls.includes(documentUrl))
                  continue;
                rows.push({
                  contextId: globalThis.crypto.randomUUID(),
                  documentOrigin: `chrome-extension://${id}`,
                  frameId: 0,
                  incognito: false,
                  windowId: -1,
                  ...known,
                  documentUrl,
                  contextType: 'SIDE_PANEL',
                  tabId: -1,
                });
              }
              return contextTypes ? rows.filter((c) => contextTypes.includes(c.contextType)) : rows;
            },
          );
          if (!done) return answer;
          answer.then(done, () => done());
        });
      }
      if (may.includes('sidePanel')) {
        // In Chrome a panel is not a tab, so its messages have no sender.tab. Extensions tell their
        // panel from a web page by that.
        const withoutPanel = (sender) => {
          const { tab } = sender || {};
          if (tab?.url?.startsWith(`chrome-extension://${id}/`) && bridge.isPanel(tab.id))
            delete sender.tab;
        };
        for (const [name, senderOf] of [
          ['onMessage', (_message, sender) => sender],
          ['onMessageExternal', (_message, sender) => sender],
          ['onConnect', (port) => port?.sender],
          ['onConnectExternal', (port) => port?.sender],
        ]) {
          const event = chrome.runtime[name];
          if (!event) continue;
          const own = new Map();
          const { addListener, removeListener, hasListener } = event;
          define(event, 'addListener', (fn, ...rest) => {
            if (!own.has(fn))
              own.set(fn, (...args) => {
                withoutPanel(senderOf(...args));
                return fn(...args);
              });
            addListener.call(event, own.get(fn), ...rest);
          });
          define(event, 'removeListener', (fn) => {
            removeListener.call(event, own.get(fn) || fn);
            own.delete(fn);
          });
          define(event, 'hasListener', (fn) => hasListener.call(event, own.get(fn) || fn));
        }
        fill('sidePanel', {
          open: method('sidePanel.open'),
          close: method('sidePanel.close'),
          setOptions: method('sidePanel.setOptions'),
          getOptions: method('sidePanel.getOptions'),
          setPanelBehavior: method('sidePanel.setPanelBehavior'),
          getPanelBehavior: method('sidePanel.getPanelBehavior'),
          onOpened: unused(),
          onClosed: unused(),
        });
      }
      if (may.includes('tabGroups')) {
        const names = [
          'grey',
          'blue',
          'red',
          'yellow',
          'green',
          'pink',
          'purple',
          'cyan',
          'orange',
        ];
        fill('tabGroups', {
          TAB_GROUP_ID_NONE: -1,
          Color: Object.fromEntries(names.map((c) => [c.toUpperCase(), c])),
          get: method('tabGroups.get'),
          query: method('tabGroups.query'),
          update: method('tabGroups.update'),
          onCreated: eventNamed('tabGroups.onCreated'),
          onUpdated: eventNamed('tabGroups.onUpdated'),
          onRemoved: eventNamed('tabGroups.onRemoved'),
          onMoved: unused(),
        });
      }
      if (may.includes('debugger')) {
        fill('debugger', {
          DetachReason: {
            CANCELED_BY_USER: 'canceled_by_user',
            TARGET_CLOSED: 'target_closed',
          },
          attach: method('debugger.attach'),
          detach: method('debugger.detach'),
          sendCommand: method('debugger.sendCommand'),
          getTargets: method('debugger.getTargets'),
          onEvent: eventNamed('debugger.onEvent'),
          onDetach: eventNamed('debugger.onDetach'),
        });
      }
      if (may.includes('identity')) {
        fill('identity', {
          getRedirectURL: (path = '') =>
            `https://${id}.chromiumapp.org/${String(path).replace(/^\//, '')}`,
          launchWebAuthFlow: method('identity.launchWebAuthFlow'),
        });
      }
      if (may.includes('userScripts')) {
        fill('userScripts', {
          ExecutionWorld: { MAIN: 'MAIN', USER_SCRIPT: 'USER_SCRIPT' },
          configureWorld: method('userScripts.configureWorld'),
          getWorldConfigurations: method('userScripts.getWorldConfigurations'),
          resetWorldConfiguration: method('userScripts.resetWorldConfiguration'),
          register: method('userScripts.register'),
          update: method('userScripts.update'),
          unregister: method('userScripts.unregister'),
          getScripts: method('userScripts.getScripts'),
          execute: method('userScripts.execute'),
        });
        define(chrome.runtime, 'onUserScriptMessage', messagesFromScripts());
        // A message to a tab reaches user scripts as well as content scripts; the first answer counts.
        const toContent = chrome.tabs.sendMessage.bind(chrome.tabs);
        define(chrome.tabs, 'sendMessage', (tabId, message, ...rest) => {
          const done = typeof rest.at(-1) === 'function' ? rest.pop() : null;
          const answer = new Promise((resolve, reject) => {
            const native = toContent(tabId, message, ...rest);
            native.then(
              (value) => value !== undefined && resolve(value),
              () => {},
            );
            call('vio.tellUserScripts', [tabId, message]).then(
              (found) => (found ? resolve(found.value) : native.then(resolve, reject)),
              () => native.then(resolve, reject),
            );
          });
          if (!done) return answer;
          answer.then(done, () => done());
        });
        define(chrome.runtime, 'onUserScriptConnect', portsFromScripts());
      }

      function messagesFromScripts() {
        const e = makeEvent();
        const add = e.api.addListener;
        let asked = false;
        e.api.addListener = (fn) => {
          add(fn);
          if (asked) return;
          asked = true;
          // Every open page of the extension hears it as well, and most of them have no answer.
          bridge.listen(id, 'vio.userScriptMessage', (requestId, message, sender) => {
            let answered = false;
            let waits = false;
            const reply = (value, known = true) => {
              if (answered) return;
              answered = true;
              call('vio.userScriptReply', [requestId, value, known]).catch((err) =>
                console.error(err),
              );
            };
            for (const listener of [...e.listeners]) {
              try {
                const result = listener(message, sender, (value) => reply(value));
                if (result === true) waits = true;
                else if (typeof result?.then === 'function') {
                  waits = true;
                  result.then(
                    (value) => reply(value),
                    () => reply(),
                  );
                }
              } catch (err) {
                console.error(err);
              }
            }
            if (!waits) reply(undefined, false);
          });
        };
        return e.api;
      }

      function portsFromScripts() {
        const e = makeEvent();
        const open = new Map();
        const add = e.api.addListener;
        let asked = false;
        e.api.addListener = (fn) => {
          add(fn);
          if (asked) return;
          asked = true;
          bridge.listen(id, 'vio.userScriptPort', (portId, kind, value, sender) => {
            if (kind === 'open') {
              const message = makeEvent();
              const disconnect = makeEvent();
              const port = {
                name: value,
                sender,
                onMessage: message.api,
                onDisconnect: disconnect.api,
                postMessage: (data) =>
                  void call('vio.userScriptPort', [portId, 'message', data]).catch(() => {}),
                disconnect: () => {
                  open.delete(portId);
                  void call('vio.userScriptPort', [portId, 'close']).catch(() => {});
                },
              };
              open.set(portId, { port, message, disconnect });
              emit(e.listeners, port);
              return;
            }
            const entry = open.get(portId);
            if (!entry) return;
            if (kind === 'message') emit(entry.message.listeners, value, entry.port);
            else {
              open.delete(portId);
              emit(entry.disconnect.listeners, entry.port);
            }
          });
        };
        return e.api;
      }
    }

    const finish = (chrome) => {
      try {
        // Offscreen pages have only the messages of chrome.runtime.
        if (chrome.runtime?.id && chrome.runtime.getManifest) complete(chrome);
      } catch (err) {
        console.error(err);
      }
      const manifest = chrome.runtime?.getManifest?.() || {};
      const mv2 = manifest.manifest_version === 2;
      const browser = mv2 ? Object.create(null) : globalThis.browser || {};
      if (mv2) Object.defineProperty(browser, 'runtime', { value: undefined });
      const given = new Set(manifest.permissions || []);
      const hidden = OPTIONAL.filter(
        (name) =>
          name in chrome && manifest.optional_permissions?.includes(name) && !given.has(name),
      );
      if (hidden.length) {
        const give = (list) => (list || []).forEach((p) => given.add(p));
        chrome.permissions?.onAdded?.addListener((more) => give(more?.permissions));
        const ask = chrome.permissions?.request;
        if (ask)
          Object.defineProperty(chrome.permissions, 'request', {
            value: (asked, done) => {
              const answer = Promise.resolve(ask(asked)).then((yes) => {
                if (yes) give(asked?.permissions);
                return yes;
              });
              if (!done) return answer;
              answer.then(done, () => done(false));
            },
            configurable: true,
          });
      }
      for (const name of hidden) {
        const api = chrome[name];
        const open = { get: () => (given.has(name) ? api : undefined), configurable: true };
        Object.defineProperty(chrome, name, open);
        Object.defineProperty(browser, name, open);
      }
      for (const name of Object.keys(chrome)) {
        if (hidden.includes(name)) continue;
        if (CHANGED.includes(name)) {
          const locked = {
            value: chrome[name],
            enumerable: true,
            writable: false,
            configurable: false,
          };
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
      const { startup, ...event } = details;
      if (startup) emit(started.listeners);
      if (!event.reason) return;
      installDetails = event;
      emit(installed.listeners, event);
    };
  }

  const panels = new Map();
  const bridge = {
    isPanel: (tabId) => {
      if (!panels.has(tabId))
        panels.set(tabId, ipcRenderer.sendSync('vio:is-panel', tabId) === true);
      return panels.get(tabId);
    },
    call: (id, name, args) => ipcRenderer.invoke('crx-msg', id, name, ...args),
    listen: (id, name, fn) => {
      ipcRenderer.on(`crx-${name}`, (_event, ...args) => fn(...args));
      ipcRenderer.send('crx-add-listener', id, name);
    },
  };
  const raiseInstalled =
    process.contextIsolated === false
      ? prepare(bridge)
      : contextBridge.executeInMainWorld({ func: prepare, args: [bridge] });
  ipcRenderer
    .invoke('vio:extension-install-event')
    .then((details) => details && raiseInstalled(details))
    .catch(() => {});
})();
