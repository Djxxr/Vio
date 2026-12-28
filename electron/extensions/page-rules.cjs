'use strict';

const { mayReach, hasPermission } = require('./site-access.cjs');

// Electron gives extensions neither the redirects of declarativeNetRequest nor chrome.webRequest while
// Vio has its own protections there. Script managers need both to notice that a script is being opened,
// so they get them for the page itself, and only for that.

function ruleFits(rule, url) {
  const c = rule.condition || {};
  const { hostname } = new URL(url);
  const inside = (domains) => domains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
  if (c.requestMethods && !c.requestMethods.includes('get')) return false;
  if (c.requestDomains && !inside(c.requestDomains)) return false;
  if (c.excludedRequestDomains && inside(c.excludedRequestDomains)) return false;
  if (!c.regexFilter) return false;
  return new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive ? '' : 'i').test(url);
}

/** Where the rule sends this address; null when it does not apply. */
function redirectOf(rule, url, extensionId) {
  const to = rule.action?.type === 'redirect' && rule.action.redirect;
  if (!to || !rule.condition?.resourceTypes?.includes('main_frame')) return null;
  try {
    if (!ruleFits(rule, url)) return null;
    let target = to.url;
    if (to.extensionPath) target = `chrome-extension://${extensionId}${to.extensionPath}`;
    if (to.regexSubstitution) {
      const flags = rule.condition.isUrlFilterCaseSensitive ? '' : 'i';
      const found = new RegExp(rule.condition.regexFilter, flags).exec(url);
      target = to.regexSubstitution.replace(/\\(\d)/g, (_m, n) => found[Number(n)] ?? '');
    }
    const own = `chrome-extension://${extensionId}/`;
    return target && target !== url && (/^https?:/i.test(target) || target.startsWith(own))
      ? target
      : null;
  } catch {
    return null;
  }
}

function createPageRules({ ses, router, handle, openPage }) {
  const rules = new Map();
  let requests = 0;

  handle('vio.pageRules', ({ extension }, list) => {
    if (Array.isArray(list) && list.length) rules.set(extension.id, list.slice(0, 5000));
    else rules.delete(extension.id);
  });

  const extensionOf = (id) => ses.extensions.getExtension(id);
  function redirect(url) {
    for (const [id, list] of rules) {
      const extension = extensionOf(id);
      if (!extension || !mayReach(extension, url)) continue;
      for (const rule of [...list].sort((a, b) => (b.priority || 1) - (a.priority || 1))) {
        const target = redirectOf(rule, url, id);
        if (target) return target;
      }
    }
    return null;
  }

  function tell(name, tab, url, more) {
    const eventName = `vio.webRequest.${name}`;
    const ids = new Set((router.listeners.get(eventName) || []).map((l) => l.extensionId));
    for (const id of ids) {
      const extension = extensionOf(id);
      if (!hasPermission(extension, 'webRequest') || !mayReach(extension, url)) continue;
      router.sendEvent(id, eventName, {
        requestId: String(requests),
        url,
        method: 'GET',
        type: 'main_frame',
        frameId: 0,
        parentFrameId: -1,
        frameType: 'outermost_frame',
        documentLifecycle: 'active',
        tabId: tab.id,
        timeStamp: Date.now(),
        ...more,
      });
    }
  }

  function watch(tab) {
    tab.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument || !/^https?:/i.test(url)) return;
      const target = redirect(url);
      if (target) {
        setImmediate(() => {
          if (tab.isDestroyed()) return;
          tab.stop();
          if (target.startsWith('chrome-extension:')) openPage(target);
          else void tab.loadURL(target).catch(() => {});
        });
        return;
      }
      requests += 1;
      tell('onBeforeRequest', tab, url);
      tell('onSendHeaders', tab, url);
    });
  }

  return { watch, forget: (id) => rules.delete(id) };
}

module.exports = { createPageRules, redirectOf };
