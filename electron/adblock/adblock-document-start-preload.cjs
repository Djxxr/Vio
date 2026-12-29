'use strict';

const { ipcRenderer, webFrame, contextBridge } = require('electron');

/** Names on the page that came after it was read, sent on so that the rules for them can hide ads. The
 *  monitor of the adblock library reads everything under an element again when its class changes, which
 *  on a big page holds it up on every hover. Here a changed element is looked at alone, and long
 *  additions are read in parts. */
function watchPage() {
  const WAIT_MS = 30;
  const SLICE_MS = 5;
  const KNOWN_MAX = 20000;
  const IGNORED = /^(br|head|link|meta|script|style|s|html|body)$/i;
  const known = { classes: new Set(), ids: new Set(), hrefs: new Set() };
  let fresh = { classes: [], ids: [], hrefs: [] };
  let queue = [];
  let timer = 0;

  const note = (kind, name) => {
    if (!name || known[kind].has(name)) return;
    if (known[kind].size >= KNOWN_MAX) known[kind].clear();
    known[kind].add(name);
    fresh[kind].push(name);
  };
  const read = (el) => {
    if (IGNORED.test(el.nodeName)) return;
    note('ids', el.getAttribute('id'));
    for (const name of el.classList) note('classes', name);
    note('hrefs', el.getAttribute('href'));
  };
  const work = () => {
    timer = 0;
    const until = performance.now() + SLICE_MS;
    while (queue.length && performance.now() < until) {
      const item = queue[queue.length - 1];
      if (item.deep) {
        item.deep = false;
        if (item.el.isConnected) {
          item.under = item.el.querySelectorAll('[id],[class],[href]');
          item.at = 0;
        }
        read(item.el);
      }
      if (item.under && item.at < item.under.length) {
        const end = Math.min(item.under.length, item.at + 50);
        while (item.at < end) read(item.under[item.at++]);
      } else queue.pop();
    }
    if (queue.length) {
      timer = setTimeout(work, 0);
      return;
    }
    if (!fresh.classes.length && !fresh.ids.length && !fresh.hrefs.length) return;
    const found = fresh;
    fresh = { classes: [], ids: [], hrefs: [] };
    ipcRenderer
      .invoke('@ghostery/adblocker/inject-cosmetic-filters', window.location.href, found)
      .catch(() => {});
  };
  const start = () =>
    new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === 'attributes') read(change.target);
        else
          for (const el of change.addedNodes)
            if (el.nodeType === 1) queue.push({ el, deep: true, under: null, at: 0 });
      }
      if (!timer) timer = setTimeout(work, WAIT_MS);
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'id', 'href'],
      childList: true,
      subtree: true,
    });
  window.addEventListener('DOMContentLoaded', start, { once: true });
}

(function documentStart() {
  let href = '';
  try {
    href = String(window.location.href || '');
  } catch {
    return;
  }
  if (!/^https?:\/\//i.test(href)) return;
  let res = null;
  try {
    res = ipcRenderer.sendSync('shell:adblock-document-start', href);
  } catch {
    return;
  }
  if (!res || typeof res !== 'object') return;
  if (res.watch) watchPage();
  if (typeof res.styles === 'string' && res.styles) {
    try {
      webFrame.insertCSS(res.styles, { cssOrigin: 'user' });
    } catch {}
  }
  for (const code of Array.isArray(res.isolated) ? res.isolated : []) {
    try {
      new Function(code)();
    } catch (err) {
      console.warn('[adblock] scriptlet', err && err.message);
    }
  }
  const scripts = Array.isArray(res.scripts) ? res.scripts : [];
  for (const code of scripts) {
    if (typeof code !== 'string' || !code) continue;
    try {
      contextBridge.executeInMainWorld({ func: new Function(code) });
    } catch {
      try {
        void webFrame.executeJavaScript(code);
      } catch {}
    }
  }
})();
