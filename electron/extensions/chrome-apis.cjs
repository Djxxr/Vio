'use strict';

const { randomUUID } = require('node:crypto');
const { webContents } = require('electron');
const tabCapture = require('./tab-capture.cjs');
const { covers } = require('./match-patterns.cjs');
const { allowedHosts, hasPermission, mayReach, permissionsOf } = require('./site-access.cjs');

const WINDOW_CURRENT = -2;

/**
 * The chrome.* functions that Electron and electron-chrome-extensions (e-c-e) do not have, and the
 * permission checks that e-c-e leaves out: every extension could read the cookies of every site and the
 * address of every tab, whatever it had asked for at its installation.
 *
 * @param {object} deps
 * @param {import('electron-chrome-extensions').ElectronChromeExtensions} deps.api
 * @param {(tab: Electron.WebContents, action: string, value?: unknown) => void} deps.tellWindow
 */
function addChromeApis(deps) {
  const { api, tellWindow, tabPlace, history, bookmarks, downloads, bookmarksChanged } = deps;
  const { guardPage } = deps;
  const { router, store } = api.ctx;
  const handle = (name, fn, { permission } = {}) =>
    router.handle(name, (event, ...args) => {
      if (permission && !hasPermission(event.extension, permission)) {
        throw new Error(`This extension has no "${permission}" permission.`);
      }
      return fn(event, ...args);
    });
  const details = (tab) => api.api.tabs.getTabDetails(tab);

  // Like in Chrome, "activeTab" lasts from the click on the extension until the tab leaves the site.
  const clicked = new Map();
  const originOf = (tab) => (URL.canParse(tab.getURL()) ? new URL(tab.getURL()).origin : '');
  const clickedHere = (extension, tab) =>
    hasPermission(extension, 'activeTab') &&
    clicked.get(extension.id)?.get(tab.id) === originOf(tab);
  const noteClick = (extensionId, tab) => {
    if (!tab || tab.isDestroyed()) return;
    if (!clicked.has(extensionId)) clicked.set(extensionId, new Map());
    clicked.get(extensionId).set(tab.id, originOf(tab));
  };

  const windowOf = (windowId) =>
    windowId > 0
      ? store.getWindowById(windowId)
      : store.getCurrentWindow() || [...store.windows][0];
  const visibleTab = (windowId) =>
    store.getActiveTabFromWindow(windowOf(windowId ?? WINDOW_CURRENT));
  const tabOf = (tabId) => {
    const tab = tabId == null ? visibleTab() : store.getTabById(tabId);
    if (!tab) throw new Error(`No tab with id: ${tabId}.`);
    return tab;
  };

  // --- what an extension may see ---

  const mayRead = (extension, tab) =>
    hasPermission(extension, 'tabs') ||
    mayReach(extension, tab.getURL()) ||
    tab.getURL().startsWith(`chrome-extension://${extension.id}/`) ||
    clickedHere(extension, tab);
  const shown = (extension, info) => {
    if (!info || typeof info.id !== 'number' || info.id < 0) return info;
    const tab = store.getTabById(info.id);
    if (!tab || mayRead(extension, tab)) return info;
    const { url: _u, title: _t, favIconUrl: _f, pendingUrl: _p, ...rest } = info;
    return rest;
  };
  const wrap = (name, change) => {
    const entry = router.handlers.get(name);
    if (!entry) return;
    const original = entry.callback;
    entry.callback = (event, ...args) =>
      change(event.extension, (...a) => original(event, ...a), ...args);
  };
  // The tab a page of the extension itself is in. Panels, popups and workers are in none.
  handle('tabs.getCurrent', ({ sender }) =>
    typeof sender?.getURL === 'function' && store.tabs.has(sender) ? details(sender) : undefined,
  );
  // The library keeps what it once wrote down: a tab in front in one window made the tabs in front of all
  // others look like hidden ones, and the place and the pin were never there.
  // When Vio shows a page of its own (the start page, the settings), the page behind it is not the one in
  // front. Extensions get a new tab in its place, like in Chrome. Without it they showed and changed the
  // page that nobody sees.
  const homes = new Map();
  const HOME_ID = 2_000_000_000;
  const homeTab = (win) => {
    const [width, height] = win.getSize();
    return {
      id: HOME_ID + win.id,
      windowId: win.id,
      index: [...store.tabs].filter((t) => store.tabToWindow.get(t) === win).length,
      url: 'chrome://newtab/',
      title: 'New Tab',
      status: 'complete',
      active: true,
      highlighted: true,
      selected: true,
      pinned: false,
      audible: false,
      discarded: false,
      autoDiscardable: true,
      frozen: false,
      incognito: false,
      groupId: -1,
      mutedInfo: { muted: false },
      width,
      height,
    };
  };
  const homeTabs = () =>
    [...homes.values()].filter((win) => !win.isDestroyed()).map((win) => homeTab(win));
  const currentId = () => {
    const ids = [...homes.values()].filter((w) => !w.isDestroyed());
    return ids.find((w) => w.isFocused())?.id ?? windowOf(WINDOW_CURRENT)?.id ?? ids.at(-1)?.id;
  };
  /** `tab`: the page in front of the window, null: a page of Vio. */
  const setFront = (win, tab) => {
    const told = (tabId) => router.broadcastEvent('tabs.onActivated', { tabId, windowId: win.id });
    if (!tab && !homes.has(win.id)) {
      homes.set(win.id, win);
      win.once('closed', () => homes.delete(win.id));
      told(HOME_ID + win.id);
    } else if (tab && homes.delete(win.id) && store.getActiveTabFromWindow(win) === tab) {
      told(tab.id);
    }
  };
  const fresh = (info) => {
    const tab = info?.id > 0 && store.getTabById(info.id);
    if (!tab) return info;
    const place = tabPlace(tab.id);
    const win = store.tabToWindow.get(tab);
    const active =
      Boolean(win) && !homes.has(win.id) && store.getActiveTabFromWindow(win)?.id === tab.id;
    return {
      ...info,
      index: place?.index ?? info.index,
      pinned: place?.pinned ?? false,
      active,
      highlighted: active,
      selected: active,
    };
  };
  const inOrder = (rows) => rows.map(fresh).sort((a, b) => a.index - b.index);
  // A window reports its new tab a moment after the tab is there, and can move it only then.
  const placed = async (tab) => {
    for (let i = 0; i < 60 && !tab.isDestroyed(); i++) {
      if (tabPlace(tab.id)) return true;
      await new Promise((done) => setTimeout(done, 50));
    }
    return false;
  };
  wrap('tabs.create', async (ext, run, asked = {}) => {
    // A new tab without an address is the start page. It has no page that the library could wait for.
    if (!asked.url || /^(chrome:\/\/newtab\/?|about:(blank|newtab))$/.test(asked.url)) {
      const win = deps.openStartPage(asked);
      return win ? { ...homeTab(win), active: asked.active !== false } : undefined;
    }
    const row = await run(asked);
    const tab = store.getTabById(row.id);
    const beside = [...store.tabs].filter((t) => store.tabToWindow.get(t)?.id === row.windowId);
    const index = Math.min(asked.index >= 0 ? asked.index : Infinity, beside.length - 1);
    if (tab && (asked.pinned || index < beside.length - 1)) {
      void placed(tab).then((there) => {
        if (there && asked.pinned) tellWindow(tab, 'pin', true);
        if (there && asked.index >= 0) tellWindow(tab, 'move', index);
      });
    }
    return shown(ext, {
      ...row,
      index,
      pinned: asked.pinned === true,
      active: asked.active !== false,
      pendingUrl: row.url ? undefined : asked.url,
    });
  });
  wrap('tabs.get', async (ext, run, tabId) => {
    const home = homeTabs().find((t) => t.id === tabId);
    if (home) return home;
    tabOf(tabId);
    return shown(ext, fresh(await run(tabId)));
  });
  wrap('tabs.getCurrent', async (ext, run) => shown(ext, fresh(await run())));
  wrap('tabs.update', async (ext, run, ...given) => {
    const args = given[0] == null ? given.slice(-1) : given;
    const { pinned, highlighted, ...asked } = args.at(-1) || {};
    if (highlighted) asked.active = true;
    // The tab in front goes somewhere, and it is not the page behind the start page.
    const home = homeTabs().find((t) =>
      typeof args[0] === 'number' ? t.id === args[0] : t.windowId === currentId(),
    );
    if (home && !asked.url) return home;
    if (home) {
      const open = router.handlers.get('tabs.create').callback;
      return open({ extension: ext }, { url: asked.url, windowId: home.windowId });
    }
    // Chrome answers at once, the library when the new page is there.
    const answer = run(...args.slice(0, -1), asked);
    const tab = tabOf(typeof args[0] === 'number' ? args[0] : null);
    const soon = new Promise((done) => setTimeout(done, 100, null));
    answer.catch(() => {});
    const row = (await Promise.race([answer, soon])) || { ...details(tab), pendingUrl: asked.url };
    if (!row || typeof pinned !== 'boolean') return shown(ext, fresh(row));
    tellWindow(store.getTabById(row.id), 'pin', pinned);
    return shown(ext, { ...fresh(row), pinned });
  });
  wrap('tabs.getAllInWindow', async (ext, run, ...args) =>
    inOrder(await run(...args)).map((t) => shown(ext, t)),
  );
  wrap('tabs.query', async (ext, run, info = {}) => {
    const { currentWindow, lastFocusedWindow, windowType, ...rest } = info;
    const own = ['active', 'highlighted', 'pinned', 'index'].filter((k) => rest[k] != null);
    const wanted = own.map((key) => [key, rest[key]]);
    for (const key of own) delete rest[key];
    const here = currentId();
    if (rest.windowId === WINDOW_CURRENT) rest.windowId = here;
    const plain = !rest.url && !rest.title && !rest.audible && !rest.muted;
    const extra = homeTabs().filter(
      (t) =>
        plain &&
        (rest.status ?? t.status) === t.status &&
        (rest.windowId ?? t.windowId) === t.windowId &&
        (rest.groupId ?? t.groupId) === t.groupId,
    );
    const rows = [...inOrder(await run(rest)), ...extra].filter(
      (t) =>
        wanted.every(([key, value]) => t[key] === value) &&
        [currentWindow, lastFocusedWindow].every(
          (asked) => asked == null || asked === (t.windowId === here),
        ) &&
        (windowType == null || windowType === 'normal'),
    );
    const seen = rows.map((t) => shown(ext, t));
    return info.url || info.title ? seen.filter((t) => 'url' in t) : seen;
  });
  const windowRow = (ext, row) => {
    const win = row && store.getWindowById(row.id);
    const now = win ? api.api.windows.createWindowDetails(win) : row;
    const tabs = inOrder(now?.tabs || []).map((t) => shown(ext, t));
    return now && { ...now, tabs: [...tabs, ...homeTabs().filter((t) => t.windowId === now.id)] };
  };
  for (const name of ['windows.get', 'windows.getCurrent', 'windows.getLastFocused']) {
    wrap(name, async (ext, run, ...args) =>
      windowRow(ext, (await run(...args)) || (await api.api.windows.getAll())[0]),
    );
  }
  wrap('windows.getAll', async (ext, run, ...args) =>
    (await run(...args)).map((row) => windowRow(ext, row)),
  );
  wrap('windows.update', async (ext, run, id, asked = {}) => {
    const row = await run(id, asked);
    const win = row && store.getWindowById(row.id);
    if (!win) return row;
    const sizes = { x: asked.left, y: asked.top, width: asked.width, height: asked.height };
    const given = Object.entries(sizes).filter(([, value]) => Number.isFinite(value));
    if (given.length) win.setBounds({ ...win.getBounds(), ...Object.fromEntries(given) });
    if (asked.state === 'fullscreen') win.setFullScreen(true);
    else if (asked.state) win.setFullScreen(false);
    if (asked.focused) win.focus();
    if (asked.drawAttention) win.flashFrame(true);
    return windowRow(ext, row);
  });
  wrap('windows.create', async (ext, run, asked = {}) => {
    const row = await run(asked);
    // Extensions go straight for the first tab of the window they got.
    for (let i = 0; asked?.url && i < 60; i++) {
      if (windowRow(ext, row)?.tabs.length) break;
      await new Promise((done) => setTimeout(done, 50));
    }
    return windowRow(ext, row);
  });

  // The library gave all notifications without a name the same one, and refused an icon with its whole
  // address, which is how most extensions give it.
  wrap('notifications.create', (ext, run, ...args) => {
    const id = typeof args[0] === 'string' && args[0] ? args[0] : randomUUID();
    const asked = args.find((a) => a && typeof a === 'object') || {};
    const own = `chrome-extension://${ext.id}/`;
    const icon = String(asked.iconUrl || '').replace(own, '');
    const ready = icon && !/^(https?|blob):/i.test(icon);
    return run(id, {
      ...asked,
      message: asked.message || ' ',
      iconUrl: ready ? icon : Object.values(ext.manifest.icons || {}).at(-1) || icon,
    });
  });
  wrap('notifications.clear', async (ext, run, id) => {
    const open = api.api.notifications.getAll({ extension: ext }).includes(id);
    await run(id);
    return open;
  });

  for (const name of ['get', 'getAll', 'set', 'remove', 'getAllCookieStores']) {
    wrap(`cookies.${name}`, async (ext, run, query = {}) => {
      if (!hasPermission(ext, 'cookies'))
        throw new Error('This extension has no "cookies" permission.');
      if (name === 'getAllCookieStores') return run();
      if (name !== 'getAll') {
        if (!mayReach(ext, String(query.url)))
          throw new Error(`No host permissions for cookies at url: "${query.url}".`);
        return run(query);
      }
      return (await run(query)).filter((c) => mayReach(ext, cookieUrl(c)));
    });
  }

  const everyone = router.broadcastEvent.bind(router);
  const each = (eventName, argsFor) => {
    const ids = new Set((router.listeners.get(eventName) || []).map((l) => l.extensionId));
    for (const id of ids) {
      const extension = api.ctx.session.extensions.getExtension(id);
      const args = extension && argsFor(extension);
      if (args) router.sendEvent(id, eventName, ...args);
    }
  };
  // Chrome tells of a loading page together with its new address. The library says "loading" while the tab
  // still has the old one, and nothing at all about the first page of a tab.
  const loading = new Map();
  const loadingWithUrl = (tabId, change) => {
    const known = loading.get(tabId);
    if (change.status === 'complete') loading.delete(tabId);
    if (change.status === 'loading' && !change.url) {
      loading.set(tabId, '');
      const { status: _s, ...rest } = change;
      return rest;
    }
    if (!change.url || known === undefined) return change;
    loading.set(tabId, change.url);
    if (known !== change.url) return { status: 'loading', ...change };
    const { url: _u, ...rest } = change;
    return rest;
  };
  const tellCommitted = ({ tabId, url, frameId }) => {
    const tab = frameId === 0 && store.getTabById(tabId);
    if (!tab) return;
    // The number on a button belongs to the page it was counted on.
    const buttons = api.api.browserAction;
    for (const button of buttons.actionMap.values()) {
      if (!button.tabs[tabId]) continue;
      delete button.tabs[tabId];
      buttons.onUpdate();
    }
    loading.set(tabId, '');
    router.broadcastEvent(
      'tabs.onUpdated',
      tabId,
      { url },
      { ...details(tab), url, status: 'loading' },
    );
  };
  router.broadcastEvent = (eventName, ...args) => {
    if (eventName === 'tabs.onCreated') {
      return each(eventName, (ext) => [shown(ext, fresh(args[0]))]);
    }
    if (eventName === 'tabs.onRemoved') {
      // A tab closed by an extension is told of twice, the second time as one of no window.
      if (args[1]?.windowId === -1) return;
      loading.delete(args[0]);
    }
    if (eventName === 'tabs.onUpdated') {
      const tabId = args[0];
      const change = loadingWithUrl(tabId, args[1]);
      if (!Object.keys(change).length) return;
      const info = { ...fresh(args[2]), ...change };
      args = [tabId, change, info];
      return each(eventName, (ext) => {
        const row = shown(ext, info);
        if ('url' in row) return args;
        const { url: _u, title: _t, favIconUrl: _f, ...rest } = change;
        return Object.keys(rest).length ? [tabId, rest, row] : null;
      });
    }
    if (eventName === 'cookies.onChanged') {
      const url = cookieUrl(args[0].cookie);
      return each(eventName, (ext) =>
        hasPermission(ext, 'cookies') && mayReach(ext, url) ? args : null,
      );
    }
    if (eventName.startsWith('webNavigation.')) {
      // The library tells of every first link followed in a tab as of a new tab that the page opened, and
      // an extension against pop-ups could close it.
      const { sourceTabId, tabId } = args[0];
      if (eventName.endsWith('.onCreatedNavigationTarget') && sourceTabId === tabId) return;
      each(eventName, (ext) => (hasPermission(ext, 'webNavigation') ? args : null));
      if (eventName.endsWith('.onCommitted')) tellCommitted(args[0]);
      return;
    }
    return everyone(eventName, ...args);
  };

  // The library leaves the frame of a clicked menu item at -1, where no script can be sent.
  const sendEvent = router.sendEvent.bind(router);
  router.sendEvent = (id, eventName, ...args) => {
    if (eventName === 'contextMenus.onClicked') {
      const [data, info] = args;
      noteClick(id, store.getTabById(info?.id));
      const main = store.getTabById(info?.id)?.mainFrame;
      const frame = main?.framesInSubtree.find((f) => f !== main && f.url === data.frameUrl);
      const item = api.api.contextMenus.menus.get(id)?.get(data.menuItemId);
      args = [
        {
          ...data,
          frameId: frame && data.frameUrl !== main.url ? frame.frameTreeNodeId : 0,
          frameUrl: frame ? data.frameUrl : undefined,
          parentMenuItemId: item?.parentId,
          mediaType: data.mediaType === 'none' ? undefined : data.mediaType,
        },
        fresh(info),
      ];
    }
    if (eventName === 'browserAction.onClicked') args = [fresh(args[0]), ...args.slice(1)];
    return sendEvent(id, eventName, ...args);
  };

  // An extension speaks only for itself.
  const receive = router.onExtensionMessage.bind(router);
  router.onExtensionMessage = async (event, extensionId, ...rest) => {
    const from = event.type === 'frame' ? event.senderFrame?.url : event.serviceWorker?.scope;
    if (extensionId && !String(from).startsWith(`chrome-extension://${extensionId}/`)) {
      throw new Error('Wrong extension');
    }
    return receive(event, extensionId, ...rest);
  };

  handle('permissions.contains', ({ extension }, asked = {}) => {
    const has = permissionsOf(extension);
    const hosts = allowedHosts(extension);
    return (
      (asked.permissions || []).every((p) => has.includes(p)) &&
      (asked.origins || []).every((o) => hosts.some((h) => covers(h, o)))
    );
  });
  handle('permissions.getAll', ({ extension }) => ({
    permissions: permissionsOf(extension),
    origins: allowedHosts(extension),
  }));
  handle('permissions.request', async ({ extension }, asked) => {
    const had = [...permissionsOf(extension), ...allowedHosts(extension)];
    const yes = await deps.requestPermissions(extension, asked || {});
    const fresh = (list) => (list || []).filter((p) => !had.includes(p));
    const added = { permissions: fresh(asked?.permissions), origins: fresh(asked?.origins) };
    if (yes && (added.permissions.length || added.origins.length))
      router.sendEvent(extension.id, 'permissions.onAdded', added);
    return yes;
  });
  handle('permissions.remove', ({ extension }, asked) =>
    deps.removePermissions(extension, asked || {}),
  );

  // --- tabs ---

  const needs = (permission) => ({ permission });

  handle('tabs.captureVisibleTab', async ({ extension }, windowId, options) => {
    const tab = homes.has(windowId > 0 ? windowId : currentId()) ? null : visibleTab(windowId);
    if (!tab || tab.getType() !== 'webview') throw new Error('No active web contents to capture');
    if (!mayReach(extension, tab.getURL()) && !clickedHere(extension, tab)) {
      throw new Error("Either the '<all_urls>' or 'activeTab' permission is required.");
    }
    if (hasPermission(extension, 'debugger')) await guardPage(extension, tab, 'look');
    const image = await tab.capturePage();
    if (image.isEmpty()) throw new Error('Failed to capture tab: view is invisible');
    if (options?.format === 'png') return image.toDataURL();
    const quality = Math.min(100, Math.max(0, Number(options?.quality ?? 92)));
    return `data:image/jpeg;base64,${image.toJPEG(quality).toString('base64')}`;
  });
  handle(
    'tabCapture.getMediaStreamId',
    ({ extension, sender }, { targetTabId, consumerTabId } = {}) => {
      const tab = tabOf(targetTabId);
      if (!clickedHere({ ...extension, manifest: { permissions: ['activeTab'] } }, tab)) {
        throw new Error('Extension has not been invoked for the current page.');
      }
      // The sound goes to one page only: the given tab, the caller, or the offscreen page of a worker.
      const consumer =
        consumerTabId != null
          ? tabOf(consumerTabId)
          : typeof sender?.getURL === 'function'
            ? sender
            : webContents
                .getAllWebContents()
                .find(
                  (wc) =>
                    wc.getType() === 'remote' &&
                    wc.getURL().startsWith(`chrome-extension://${extension.id}/`),
                );
      if (!consumer) throw new Error('Nothing to receive the stream.');
      tabCapture.allow(tab, extension.id);
      return tab.getMediaSourceId(consumer);
    },
    needs('tabCapture'),
  );
  handle('tabs.detectLanguage', async ({ extension }, tabId) => {
    const tab = tabOf(tabId);
    if (!mayRead(extension, tab) || tab.getType() !== 'webview') return 'und';
    const lang = await tab.executeJavaScriptInIsolatedWorld(WORLD, [
      { code: 'document.documentElement.lang' },
    ]);
    return String(lang || 'und')
      .toLowerCase()
      .split('-')[0];
  });
  handle('tabs.duplicate', async ({ extension }, tabId) => {
    const tab = tabOf(tabId);
    const copy = await store.createTab({
      url: tab.getURL(),
      windowId: store.tabToWindow.get(tab)?.id,
    });
    return shown(extension, details(copy));
  });
  handle('tabs.move', ({ extension }, ids, where) => {
    const tabs = [ids].flat().map(tabOf);
    tabs.forEach((tab, i) => {
      const index = Number(where?.index);
      tellWindow(tab, 'move', index < 0 ? -1 : index + i);
    });
    const rows = tabs.map((tab, i) => ({
      ...shown(extension, details(tab)),
      index: where?.index < 0 ? store.tabs.size - tabs.length + i : where.index + i,
    }));
    return Array.isArray(ids) ? rows : rows[0];
  });
  handle('tabs.highlight', async (event, info) => {
    const index = [info?.tabs].flat()[0];
    const tab = [...store.tabs].find((t) => !t.isDestroyed() && tabPlace(t.id)?.index === index);
    if (tab) store.setActiveTab(tab);
    return api.api.windows.getLastFocused(event);
  });
  handle('tabs.discard', ({ extension }, tabId) => shown(extension, details(tabOf(tabId))));

  // --- menus, buttons ---

  handle('contextMenus.update', ({ extension }, id, props) => {
    const item = api.api.contextMenus.menus.get(extension.id)?.get(id);
    if (!item) throw new Error(`Cannot find menu item with id ${id}`);
    const { onclick: _click, ...changes } = props || {};
    Object.assign(item, changes);
  });

  // --- the user's own data, each with its permission ---

  const visit = (v) => ({
    id: String(v.id),
    url: v.url,
    title: v.title || '',
    lastVisitTime: v.lastVisit,
    visitCount: v.visitCount,
    typedCount: v.typedCount || 0,
  });
  handle(
    'history.search',
    (_event, query = {}) => {
      const since = query.startTime ?? Date.now() - 24 * 60 * 60 * 1000;
      const until = query.endTime ?? Infinity;
      return history
        .list({ q: query.text, limit: 5000 })
        .items.filter((v) => v.lastVisit >= since && v.lastVisit <= until)
        .slice(0, query.maxResults ?? 100)
        .map(visit);
    },
    needs('history'),
  );
  handle(
    'history.getVisits',
    (_event, { url } = {}) =>
      history
        .list({ q: url, limit: 5000 })
        .items.filter((v) => v.url === url)
        .map((v) => ({
          id: String(v.id),
          visitId: '1',
          visitTime: v.lastVisit,
          transition: 'link',
          referringVisitId: '0',
        })),
    needs('history'),
  );
  handle(
    'history.addUrl',
    (_event, { url, title } = {}) => void history.recordVisit({ url, title }),
    needs('history'),
  );
  handle(
    'history.deleteUrl',
    (_event, { url } = {}) => void history.deleteByUrl(url),
    needs('history'),
  );
  handle(
    'topSites.get',
    () =>
      history
        .list({ limit: 5000 })
        .items.sort((a, b) => b.visitCount - a.visitCount)
        .slice(0, 10)
        .map((v) => ({ url: v.url, title: v.title || v.url })),
    needs('topSites'),
  );
  addBookmarks({ handle, bookmarks, bookmarksChanged });

  handle('sessions.getRecentlyClosed', () => [], needs('sessions'));
  handle('sessions.restore', () => void tellWindow(visibleTab(), 'reopen'), needs('sessions'));
  handle(
    'search.query',
    (_event, { text, disposition, tabId } = {}) => {
      if (!String(text || '').trim()) throw new Error('Empty text parameter.');
      const tab = tabId == null ? visibleTab() : tabOf(tabId);
      tellWindow(tab, 'search', { text: String(text), newTab: disposition === 'NEW_TAB' });
    },
    needs('search'),
  );
  handle('fontSettings.getFontList', () => [], needs('fontSettings'));

  // --- downloads ---

  const started = new Map();
  const numberOf = (id) => {
    for (const [n, known] of started) if (known === id) return n;
    const n = started.size + 1;
    started.set(n, id);
    return n;
  };
  const downloadRow = (r) => ({
    id: numberOf(r.id),
    url: r.url,
    finalUrl: r.url,
    filename: r.savePath,
    bytesReceived: r.receivedBytes,
    totalBytes: r.totalBytes || -1,
    fileSize: r.totalBytes || -1,
    mime: r.mime || '',
    startTime: new Date(r.startedAt).toISOString(),
    endTime: r.endedAt ? new Date(r.endedAt).toISOString() : undefined,
    state: chromeState(r.state),
    paused: r.state === 'paused',
    exists: !r.fileMissing,
    incognito: false,
    danger: 'safe',
  });
  // What went through Tor is nobody's business.
  const listed = () => downloads.list().filter((r) => !r.tor);
  const known = new Map();
  downloads.onUpdate(() => {
    for (const r of listed()) {
      const state = chromeState(r.state);
      const before = known.get(r.id);
      if (before === state) continue;
      known.set(r.id, state);
      const n = numberOf(r.id);
      const event = before === undefined && state === 'in_progress' ? 'onCreated' : 'onChanged';
      const value =
        event === 'onCreated'
          ? downloadRow(r)
          : { id: n, state: { previous: before, current: state } };
      each(`downloads.${event}`, (ext) => (hasPermission(ext, 'downloads') ? [value] : null));
    }
  });
  handle(
    'downloads.download',
    async (_event, options) => {
      const url = String(options?.url || '');
      if (!/^(https?|data):/i.test(url)) throw new Error('Invalid URL.');
      const id = await downloads.start(api.ctx.session, url, {
        filename: options.filename,
        askWhere: options.saveAs === true,
      });
      return numberOf(id);
    },
    needs('downloads'),
  );
  handle(
    'downloads.search',
    (_event, query = {}) =>
      listed()
        .map(downloadRow)
        .filter(
          (r) =>
            (query.id == null || r.id === query.id) && (!query.state || r.state === query.state),
        )
        .slice(0, query.limit || 1000),
    needs('downloads'),
  );
  handle(
    'downloads.cancel',
    (_event, id) => void downloads.cancel(started.get(id)),
    needs('downloads'),
  );
  handle(
    'downloads.show',
    (_event, id) => void downloads.showInFolder(started.get(id)),
    needs('downloads'),
  );
  handle(
    'downloads.erase',
    (_event, query = {}) => {
      const ids = query.id != null && started.has(query.id) ? [query.id] : [];
      for (const id of ids) downloads.remove(started.get(id));
      return ids;
    },
    needs('downloads'),
  );

  const after = (name, tell) =>
    wrap(name, async (ext, run, ...args) => {
      const answer = await run(...args);
      tell(ext);
      return answer;
    });

  return { handle, each, after, setFront, noteClick, clickedHere, visibleTab };
}

const WORLD = 4000;

const chromeState = (state) =>
  state === 'completed'
    ? 'complete'
    : /progress|paused/.test(state)
      ? 'in_progress'
      : 'interrupted';

const cookieUrl = (c) =>
  `${c.secure ? 'https' : 'http'}://${String(c.domain || '').replace(/^\./, '')}${c.path || '/'}`;

function addBookmarks({ handle, bookmarks, bookmarksChanged }) {
  const { BAR_ID, OTHER_ID } = bookmarks;
  const permission = { permission: 'bookmarks' };
  const parentOf = (x) => x.folderId ?? x.parentId ?? OTHER_ID;
  const isRoot = (f) => f.id === BAR_ID || f.id === OTHER_ID;
  const leaf = (b, index) => ({
    id: b.id,
    parentId: parentOf(b),
    index,
    title: b.title,
    url: b.url,
    dateAdded: b.createdAt,
  });
  const folder = (data, f, index, deep) => ({
    id: f.id,
    parentId: isRoot(f) ? '0' : parentOf(f),
    index,
    title: f.title,
    ...(deep ? { children: children(data, f.id, true) } : {}),
  });
  function children(data, id, deep) {
    if (id === '0') return data.folders.filter(isRoot).map((f, i) => folder(data, f, i, deep));
    const folders = data.folders.filter((f) => !isRoot(f) && parentOf(f) === id);
    const items = data.bookmarks.filter((b) => parentOf(b) === id);
    return [
      ...folders.map((f, i) => folder(data, f, i, deep)),
      ...items.map((b, i) => leaf(b, folders.length + i)),
    ];
  }
  const root = (data, deep) => ({
    id: '0',
    title: '',
    ...(deep ? { children: children(data, '0', true) } : {}),
  });
  const node = (data, id, deep) => {
    if (id === '0') return root(data, deep);
    const f = data.folders.find((x) => x.id === id);
    if (f) return folder(data, f, 0, deep);
    const b = data.bookmarks.find((x) => x.id === id);
    if (!b) throw new Error("Can't find bookmark for id.");
    return leaf(b, 0);
  };
  const save = (data) => {
    bookmarks.replaceAll(data);
    bookmarksChanged();
  };
  const copy = () => {
    const { bookmarks: b, folders } = bookmarks.getAll();
    return { bookmarks: [...b], folders: [...folders] };
  };
  const all = (data) => data.bookmarks.map((b) => leaf(b, 0));
  const methods = {
    getTree: () => [root(copy(), true)],
    getSubTree: (id) => [node(copy(), id, true)],
    getChildren: (id) => children(copy(), id, false),
    get: (ids) => [ids].flat().map((id) => node(copy(), id, false)),
    getRecent: (n) =>
      all(copy())
        .sort((a, b) => b.dateAdded - a.dateAdded)
        .slice(0, n),
    search: (query) => {
      const text = String(typeof query === 'string' ? query : query?.query || '').toLowerCase();
      return all(copy()).filter(
        (b) =>
          (!text || `${b.title} ${b.url}`.toLowerCase().includes(text)) &&
          (!query?.url || b.url === query.url) &&
          (!query?.title || b.title === query.title),
      );
    },
    create: ({ parentId, title = '', url } = {}) => {
      if (url && !/^(https?|file|ftp|about|chrome-extension):/i.test(url))
        throw new Error('Invalid URL.');
      const data = copy();
      const id = require('node:crypto').randomUUID();
      const parent = data.folders.some((f) => f.id === parentId) ? parentId : OTHER_ID;
      if (url) data.bookmarks.push({ id, title, url, folderId: parent, createdAt: Date.now() });
      else data.folders.push({ id, title, parentId: parent });
      save(data);
      return node(data, id, false);
    },
    update: (id, { title, url } = {}) => {
      const data = copy();
      const change = (x) =>
        x.id === id
          ? { ...x, ...(title != null ? { title } : {}), ...(url && x.url ? { url } : {}) }
          : x;
      node(data, id, false);
      data.bookmarks = data.bookmarks.map(change);
      data.folders = data.folders.map((f) => (isRoot(f) ? f : change(f)));
      save(data);
      return node(data, id, false);
    },
    remove: (id) => {
      const data = copy();
      if (
        data.folders.some((f) => f.id === id) &&
        (isRoot({ id }) || children(data, id, false).length)
      ) {
        throw new Error("Can't remove non-empty folder (use recursive to force).");
      }
      data.bookmarks = data.bookmarks.filter((b) => b.id !== id);
      data.folders = data.folders.filter((f) => f.id !== id);
      save(data);
    },
  };
  for (const [name, fn] of Object.entries(methods)) {
    handle(`bookmarks.${name}`, (_event, ...args) => fn(...args), permission);
  }
}

module.exports = { addChromeApis };
