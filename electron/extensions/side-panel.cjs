'use strict';

// chrome.sidePanel: a page of the extension in the side panel of the Vio window, next to the web page.

const options = new Map();
const openOnClick = new Set();
const guests = new WeakSet();
const live = new Set();
const EXPECT_MS = 3000;
let expected = [];

const pathOf = (extension, tabId) => {
  const own = options.get(extension.id);
  const tab = own?.tabs.get(tabId);
  const chosen = {
    path: extension.manifest.side_panel?.default_path,
    enabled: true,
    ...own?.all,
    ...tab,
  };
  return chosen.enabled === false ? '' : String(chosen.path || '').replace(/^\//, '');
};

function forget(id) {
  options.delete(id);
  openOnClick.delete(id);
}

/**
 * @param {{ handle: Function, store: object, show: (win: Electron.BrowserWindow, panel: object) => void }} deps
 */
function register({ handle, store, visibleTab, show }) {
  const permission = { permission: 'sidePanel' };
  handle('vio.panels', ({ extension }) =>
    [...live]
      .filter((wc) => !wc.isDestroyed())
      .map((wc) => wc.getURL())
      .filter((url) => url.startsWith(`chrome-extension://${extension.id}/`)),
  );
  const hide = (extension, tab) => {
    const win = tab && store.tabToWindow.get(tab);
    if (win && !win.isDestroyed()) show(win, { id: extension.id, tabId: tab.id, url: '' });
  };
  const open = (extension, { tabId, windowId } = {}) => {
    const tab = tabId ? store.getTabById(tabId) : visibleTab(windowId);
    const win = tab && store.tabToWindow.get(tab);
    const page = pathOf(extension, tab?.id);
    if (!win || win.isDestroyed()) throw new Error('No window to open the side panel in.');
    if (!page) throw new Error(`No active side panel for tabId: ${tab.id}`);
    show(win, {
      id: extension.id,
      name: extension.name,
      // A page set for this tab alone is shown only beside this tab.
      ...(options.get(extension.id)?.tabs.get(tab.id)?.path ? { tabId: tab.id } : {}),
      url: new URL(page, `chrome-extension://${extension.id}/`).href,
    });
  };
  handle('sidePanel.open', ({ extension }, where) => open(extension, where), permission);
  handle(
    'sidePanel.close',
    ({ extension }, { tabId, windowId } = {}) => {
      hide(extension, tabId ? store.getTabById(tabId) : visibleTab(windowId));
    },
    permission,
  );
  handle(
    'sidePanel.setOptions',
    ({ extension }, { tabId, ...next } = {}) => {
      if (!options.has(extension.id)) options.set(extension.id, { all: {}, tabs: new Map() });
      const own = options.get(extension.id);
      if (tabId) own.tabs.set(tabId, { ...own.tabs.get(tabId), ...next });
      else Object.assign(own.all, next);
      if (tabId && next.enabled === false) hide(extension, store.getTabById(tabId));
    },
    permission,
  );
  handle(
    'sidePanel.getOptions',
    ({ extension }, { tabId } = {}) => {
      const path = pathOf(extension, tabId);
      return { tabId, path, enabled: Boolean(path) };
    },
    permission,
  );
  handle(
    'sidePanel.setPanelBehavior',
    ({ extension }, { openPanelOnActionClick } = {}) => {
      if (openPanelOnActionClick) openOnClick.add(extension.id);
      else if (openPanelOnActionClick === false) openOnClick.delete(extension.id);
    },
    permission,
  );
  handle(
    'sidePanel.getPanelBehavior',
    ({ extension }) => ({ openPanelOnActionClick: openOnClick.has(extension.id) }),
    permission,
  );
  return { open, opensOnClick: (id) => openOnClick.has(id) };
}

/** The app window is about to attach a <webview> with a panel. */
const expectGuest = () => void expected.push(Date.now() + EXPECT_MS);

/** True when this new guest is a panel. Panels are not tabs: no web page protections, no history. */
function claimGuest(contents, openUrl) {
  expected = expected.filter((until) => until > Date.now());
  if (!expected.length) return false;
  expected.shift();
  guests.add(contents);
  live.add(contents);
  contents.once('destroyed', () => live.delete(contents));
  const own = (url) => url.startsWith('chrome-extension://') && URL.canParse(url);
  // Without the protections of a tab it must never show a web page, however it got one.
  contents.on('did-start-navigation', ({ url, isMainFrame }) => {
    if (isMainFrame && url !== 'about:blank' && !own(url)) contents.close();
  });
  contents.on('will-navigate', (event) => {
    const now = contents.getURL();
    if (own(event.url) && (!now || new URL(event.url).host === new URL(now).host)) return;
    event.preventDefault();
    if (/^https?:/i.test(event.url)) openUrl(event.url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    openUrl(url);
    return { action: 'deny' };
  });
  return true;
}

module.exports = {
  register,
  forget,
  expectGuest,
  claimGuest,
  isPanel: (contents) => guests.has(contents),
  isPanelId: (id) => [...live].some((wc) => !wc.isDestroyed() && wc.id === id),
};
