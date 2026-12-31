'use strict';

// chrome.debugger: an extension reads and drives a page through the DevTools protocol (Claude works this
// way). It reaches as far as the user allowed the extension, only in normal tabs, and Vio says so on
// the screen for as long as it lasts.

const { actionOf } = require('./page-guard.cjs');

const DOMAINS = new Set([
  'Accessibility',
  'Animation',
  'Audits',
  'CSS',
  'CacheStorage',
  'Console',
  'DOM',
  'DOMDebugger',
  'DOMSnapshot',
  'DOMStorage',
  'Debugger',
  'Emulation',
  'Fetch',
  'HeapProfiler',
  'IO',
  'Input',
  'Inspector',
  'LayerTree',
  'Log',
  'Media',
  'Network',
  'Overlay',
  'Page',
  'Performance',
  'Profiler',
  'Runtime',
]);
// Beyond the page: files of the computer, where downloads go, other targets, the cookies of all sites.
const FORBIDDEN = new Set([
  'DOM.setFileInputFiles',
  'DOM.getFileInfo',
  'Network.clearBrowserCache',
  'Network.clearBrowserCookies',
  'Network.getAllCookies',
  'Network.loadNetworkResource',
  'Page.setDownloadBehavior',
]);
const COOKIES = new Set([
  'Network.deleteCookies',
  'Network.getCookies',
  'Network.setCookie',
  'Network.setCookies',
]);

const webPage = (url) => /^https?:\/\//i.test(url) || /^about:blank\b/i.test(url) || !url;
/** Where an extension could press "Install" by itself. */
const isStore = (url) =>
  /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);

/** Why this command may not run, or an empty string. */
function refusal(method, params, { mayUseCookies }) {
  const domain = String(method).split('.')[0];
  if (method === 'Target.setAutoAttach') {
    // Only the frames and workers of this very page, on the same connection.
    return params?.flatten === true ? '' : 'Only flat sessions are supported.';
  }
  if (!DOMAINS.has(domain) || FORBIDDEN.has(method)) return `'${method}' is not allowed.`;
  if (COOKIES.has(method) && !mayUseCookies) return 'The "cookies" permission is required.';
  if (method === 'Page.navigate' && !webPage(String(params?.url || '')))
    return 'Cannot navigate to this url.';
  return '';
}

const held = new WeakSet();
/** Vio uses the same connection for a moment on every new tab, and must not close it under an extension. */
const isHeld = (wc) => held.has(wc);

/**
 * @param {object} deps
 * @param {(tab: Electron.WebContents, users: { id: string, name: string }[], paused: boolean) => void} deps.tell
 * @param {ReturnType<import('./page-guard.cjs').createPageGuard>} deps.guard
 * @param {(tab: Electron.WebContents) => void} deps.released  what Vio itself had set may be gone
 */
function register({
  handle,
  ses,
  store,
  mayReach,
  hasPermission,
  sendEvent,
  tell,
  released,
  guard,
}) {
  const permission = { permission: 'debugger' };
  // webContents -> extension id -> extension
  const users = new Map();
  // The guard may have to ask the user, and what comes after the question must stay after it.
  const turns = new WeakMap();
  const passInTurn = (extension, tab) => {
    const turn = (turns.get(tab) || Promise.resolve())
      .catch(() => {})
      .then(() => guard.pass(extension, tab));
    turns.set(tab, turn);
    return turn;
  };

  const usable = (tab) =>
    tab && !tab.isDestroyed() && tab.getType() === 'webview' && tab.session === ses;
  const reaches = (extension, tab) => {
    const url = tab.getURL();
    if (!webPage(url) || isStore(url)) return false;
    return /^https?:/i.test(url) ? mayReach(extension, url) : true;
  };
  const tabOf = (target) => {
    const tab = Number.isInteger(target?.tabId) ? store.getTabById(target.tabId) : null;
    if (!usable(tab)) throw new Error(`No tab with given id ${target?.tabId}.`);
    return tab;
  };
  const attachedTab = (extension, target) => {
    const tab = tabOf(target);
    if (!users.get(tab)?.has(extension.id))
      throw new Error(`Debugger is not attached to the tab with id: ${tab.id}.`);
    if (!reaches(extension, tab)) throw new Error('Cannot access contents of the page.');
    return tab;
  };
  const show = (tab) =>
    tell(
      tab,
      [...(users.get(tab)?.values() || [])].map(({ id, name }) => ({ id, name })),
      guard.isPaused(tab),
    );

  function listen(tab) {
    const dbg = tab.debugger;
    const onMessage = (_event, method, params, sessionId) => {
      for (const extension of users.get(tab)?.values() || []) {
        if (!reaches(extension, tab) || !guard.mayHear(extension, tab, method, params)) continue;
        // Raw headers: they hold the cookies that a page itself may not read.
        if (/^Network\..*ExtraInfo$/.test(method) && !hasPermission(extension, 'cookies')) continue;
        const source = { tabId: tab.id, ...(sessionId ? { sessionId } : {}) };
        sendEvent(extension.id, 'debugger.onEvent', source, method, params);
      }
    };
    const onDetach = () => end(tab, 'target_closed');
    dbg.on('message', onMessage);
    dbg.on('detach', onDetach);
    tab.once('destroyed', onDetach);
    tab.__vioStopDebug = () => {
      dbg.off('message', onMessage);
      dbg.off('detach', onDetach);
      tab.off('destroyed', onDetach);
    };
  }

  /** Everyone is off this tab. */
  function end(tab, reason) {
    const gone = [...(users.get(tab)?.keys() || [])];
    users.delete(tab);
    held.delete(tab);
    guard.setPaused(tab, false);
    tab.__vioStopDebug?.();
    delete tab.__vioStopDebug;
    for (const id of gone) sendEvent(id, 'debugger.onDetach', { tabId: tab.id }, reason);
    if (tab.isDestroyed()) return;
    try {
      // Closing the connection also takes back all that was switched on through it.
      if (tab.debugger.isAttached()) tab.debugger.detach();
    } catch (err) {
      console.warn('[ext] debugger', err && err.message);
    }
    show(tab);
    released(tab);
  }

  function leave(extensionId, tab, reason) {
    const mine = users.get(tab);
    if (!mine?.delete(extensionId)) return;
    if (reason) sendEvent(extensionId, 'debugger.onDetach', { tabId: tab.id }, reason);
    if (!mine.size) end(tab, reason);
    else show(tab);
  }

  handle(
    'debugger.attach',
    async ({ extension }, target) => {
      const tab = tabOf(target);
      if (!reaches(extension, tab)) throw new Error('Cannot access contents of the page.');
      await passInTurn(extension, tab);
      if (!reaches(extension, tabOf(target)))
        throw new Error('Cannot access contents of the page.');
      const mine = users.get(tab) || new Map();
      if (mine.has(extension.id))
        throw new Error(`Another debugger is already attached to the tab with id: ${tab.id}.`);
      held.add(tab);
      if (!tab.debugger.isAttached()) tab.debugger.attach('1.3');
      if (!mine.size) listen(tab);
      mine.set(extension.id, extension);
      users.set(tab, mine);
      show(tab);
    },
    permission,
  );
  handle(
    'debugger.detach',
    ({ extension }, target) => {
      const tab = tabOf(target);
      if (!users.get(tab)?.has(extension.id))
        throw new Error(`Debugger is not attached to the tab with id: ${tab.id}.`);
      leave(extension.id, tab);
    },
    permission,
  );
  handle(
    'debugger.sendCommand',
    async ({ extension }, target, method, params) => {
      const no = refusal(method, params, { mayUseCookies: hasPermission(extension, 'cookies') });
      if (no) throw new Error(no);
      await passInTurn(extension, attachedTab(extension, target));
      const tab = attachedTab(extension, target);
      guard.note(extension, tab, actionOf(method, params));
      const answer = tab.debugger.sendCommand(method, params || {}, target.sessionId || undefined);
      if (method !== 'Page.captureScreenshot') return answer;
      // The picture is taken from the next frame, and a still page behind another tab draws none.
      const redraw = setInterval(() => !tab.isDestroyed() && tab.invalidate(), 80);
      return answer.finally(() => clearInterval(redraw));
    },
    permission,
  );
  handle(
    'debugger.getTargets',
    ({ extension }) =>
      [...store.tabs]
        .filter((tab) => usable(tab) && reaches(extension, tab))
        .map((tab) => ({
          id: String(tab.id),
          tabId: tab.id,
          type: 'page',
          title: tab.getTitle(),
          url: tab.getURL(),
          attached: users.has(tab),
        })),
    permission,
  );

  return {
    /** The user holds the extension on this tab, or lets it go on. */
    pause: (tabId, on) => {
      const tab = store.getTabById(tabId);
      if (!users.has(tab)) return;
      guard.setPaused(tab, on);
      show(tab);
    },
    /** Scripts, messages and pictures of an extension that drives pages go through the same guard. */
    async passOther(extension, tab, action) {
      if (!usable(tab) || !/^https?:/i.test(tab.getURL())) return;
      if (action === 'message' && !users.get(tab)?.has(extension.id)) return;
      await passInTurn(extension, tab);
      guard.note(extension, tab, action === 'message' ? '' : action);
    },
    /** The user ended it for this tab. */
    stop: (tabId) => {
      const tab = store.getTabById(tabId);
      if (users.has(tab)) end(tab, 'canceled_by_user');
    },
    forget: (extensionId) => {
      for (const tab of [...users.keys()]) leave(extensionId, tab);
    },
  };
}

module.exports = { register, refusal, isStore, isHeld };
