'use strict';

// Elements of pages that the user hid. An ordinary window keeps them for next time, a private or Tor window
// only until it is closed.
const fs = require('node:fs');
const path = require('node:path');

const WORLD = 1010;
const MAX_SITES = 1000;
const MAX_ON_SITE = 100;

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};
/** One rule for one element: it can never end its rule and start another. */
const isSelector = (s) =>
  typeof s === 'string' && s.length > 0 && s.length <= 600 && !/[{}<;@]|\/\*|\*\//.test(s);
const clean = (item) =>
  item && isSelector(item.selector)
    ? {
        selector: item.selector,
        label: String(item.label || '').slice(0, 60),
        ...(item.unlock ? { unlock: true } : {}),
      }
    : null;

/**
 * @param {{ file: string, write: (file: string, text: string) => void, keeps: (ses: object) => boolean }} deps
 */
function createHiddenElements({ file, write, keeps }) {
  let saved = null;
  const passing = new WeakMap();
  const torSessions = new WeakSet();
  const isTor = (ses) => torSessions.has(ses);

  function load() {
    if (saved) return saved;
    saved = {};
    try {
      for (const [host, list] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
        const good = (Array.isArray(list) ? list : []).map(clean).filter(Boolean);
        if (good.length) saved[host] = good;
      }
    } catch {}
    return saved;
  }
  const save = () => write(file, JSON.stringify(saved));
  const own = (ses) => {
    if (keeps(ses)) return load();
    if (!passing.has(ses)) passing.set(ses, {});
    return passing.get(ses);
  };

  /** What is hidden on this page, the saved ones first. A Tor window must look like any other. */
  function list(ses, url) {
    const host = hostOf(url);
    if (!host) return [];
    const mine = own(ses)[host] || [];
    if (keeps(ses) || isTor(ses)) return mine;
    return [...(load()[host] || []), ...mine];
  }

  function add(ses, url, raw) {
    const host = hostOf(url);
    const item = clean(raw);
    if (!host || !item) return false;
    const all = own(ses);
    if (!all[host] && Object.keys(all).length >= MAX_SITES) return false;
    const before = (all[host] || []).filter((x) => x.selector !== item.selector);
    all[host] = [...before, item].slice(-MAX_ON_SITE);
    if (keeps(ses)) save();
    return true;
  }

  /** Without a selector: everything on the site. */
  function remove(ses, url, selector) {
    const host = hostOf(url);
    const places = keeps(ses) || isTor(ses) ? [own(ses)] : [own(ses), load()];
    for (const all of places) {
      if (!all[host]) continue;
      const left = selector ? all[host].filter((x) => x.selector !== selector) : [];
      if (left.length) all[host] = left;
      else delete all[host];
      if (all === saved) save();
    }
  }

  const cssOf = (items) =>
    items
      .map(({ selector }) => `${selector}{display:none!important}`)
      .concat(items.some((x) => x.unlock) ? 'html,body{overflow:auto!important}' : [])
      .join('\n');

  // Page -> the key of its style, to take it back.
  const styles = new WeakMap();
  async function apply(wc) {
    const css = cssOf(list(wc.session, wc.getURL()));
    const old = styles.get(wc);
    styles.delete(wc);
    if (css) styles.set(wc, await wc.insertCSS(css, { cssOrigin: 'user' }));
    if (old) await wc.removeInsertedCSS(old).catch(() => {});
  }

  /** On every page that has anything to hide, before it is drawn. */
  function watch(wc, { tor = false } = {}) {
    if (tor) torSessions.add(wc.session);
    wc.on('did-navigate', () => {
      styles.delete(wc);
      if (list(wc.session, wc.getURL()).length) void apply(wc).catch(() => {});
    });
  }

  let script = '';
  async function picker(wc, action, point) {
    if (!hostOf(wc.getURL())) return null;
    if (action === 'start')
      script ||= fs.readFileSync(path.join(__dirname, 'picker-script.js'), 'utf8');
    const zoom = wc.getZoomFactor() || 1;
    const at = action === 'start' ? `${Number(point?.x) / zoom},${Number(point?.y) / zoom}` : '';
    const code = `${action === 'start' ? script : ''};globalThis.vioHide?.${action}(${at})`;
    return wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
  }

  return {
    list,
    add,
    remove,
    apply,
    watch,
    cssOf,
    steer: (wc, action, point) =>
      ['start', 'bigger', 'smaller', 'stop'].includes(action) ? picker(wc, action, point) : null,
    /** Hides the chosen element. Returns its name, for an undo. */
    async hide(wc) {
      const item = await picker(wc, 'take');
      if (!item || !add(wc.session, wc.getURL(), item)) return null;
      await apply(wc);
      return item.selector;
    },
  };
}

module.exports = { createHiddenElements, hostOf };
