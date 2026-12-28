'use strict';

// Electron keeps one listener per webRequest event per session, a later
// `ses.webRequest.onHeadersReceived(...)` silently replaces the earlier one, and
// `onHeadersReceived(null)` removes whatever is there.

const hubs = new WeakMap();
const facades = new WeakMap();

function filterRegExp(filter) {
  const urls = filter && Array.isArray(filter.urls) ? filter.urls : null;
  if (!urls || !urls.length || urls.includes('<all_urls>')) return null;
  const parts = urls.map((p) =>
    String(p)
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*'),
  );
  return new RegExp(`^(?:${parts.join('|')})$`, 'i');
}

function hubFor(ses) {
  let h = hubs.get(ses);
  if (!h) {
    h = { headers: [], completed: [], wired: { headers: false, completed: false } };
    hubs.set(ses, h);
  }
  return h;
}

function upsert(list, key, filter, fn) {
  const i = list.findIndex((e) => e.key === key);
  const entry = { key, re: filterRegExp(filter), fn };
  if (i >= 0) list[i] = entry;
  else list.push(entry);
}

function remove(list, key) {
  const i = list.findIndex((e) => e.key === key);
  if (i >= 0) list.splice(i, 1);
}

function matches(entry, url) {
  return !entry.re || entry.re.test(String(url || ''));
}

function runHeaders(list, details, callback) {
  const snapshot = list.slice();
  const acc = {};
  const step = (i) => {
    if (i >= snapshot.length) {
      callback(acc);
      return;
    }
    const entry = snapshot[i];
    if (!matches(entry, details.url)) {
      step(i + 1);
      return;
    }
    let done = false;
    const next = (res) => {
      if (done) return;
      done = true;
      const r = res || {};
      if (r.cancel) {
        callback({ cancel: true });
        return;
      }
      if (r.responseHeaders) acc.responseHeaders = r.responseHeaders;
      if (r.statusLine) acc.statusLine = r.statusLine;
      step(i + 1);
    };
    try {
      entry.fn(
        {
          ...details,
          responseHeaders: acc.responseHeaders || details.responseHeaders,
          statusLine: acc.statusLine || details.statusLine,
        },
        next,
      );
    } catch (err) {
      console.warn('[web-request-hub] onHeadersReceived', entry.key, err && err.message);
      next({});
    }
  };
  step(0);
}

function ensureHeaders(ses) {
  const h = hubFor(ses);
  if (h.wired.headers) return;
  h.wired.headers = true;
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (!h.headers.length) {
      callback({});
      return;
    }
    runHeaders(h.headers, details, callback);
  });
}

function ensureCompleted(ses) {
  const h = hubFor(ses);
  if (h.wired.completed) return;
  h.wired.completed = true;
  ses.webRequest.onCompleted((details) => {
    for (const entry of h.completed.slice()) {
      if (!matches(entry, details.url)) continue;
      try {
        entry.fn(details);
      } catch (err) {
        console.warn('[web-request-hub] onCompleted', entry.key, err && err.message);
      }
    }
  });
}

function splitArgs(a, b) {
  if (typeof a === 'function' || a === null) return { filter: null, fn: a };
  return { filter: a, fn: b };
}

function onHeadersReceived(ses, key, a, b) {
  const { filter, fn } = splitArgs(a, b);
  const h = hubFor(ses);
  if (typeof fn !== 'function') {
    remove(h.headers, key);
    return;
  }
  upsert(h.headers, key, filter, fn);
  ensureHeaders(ses);
}

function onCompleted(ses, key, a, b) {
  const { filter, fn } = splitArgs(a, b);
  const h = hubFor(ses);
  if (typeof fn !== 'function') {
    remove(h.completed, key);
    return;
  }
  upsert(h.completed, key, filter, fn);
  ensureCompleted(ses);
}

function sessionFacade(ses, key) {
  let byKey = facades.get(ses);
  if (!byKey) {
    byKey = new Map();
    facades.set(ses, byKey);
  }
  const existing = byKey.get(key);
  if (existing) return existing;
  const real = ses.webRequest;
  const webRequest = new Proxy(real, {
    get(target, prop) {
      if (prop === 'onHeadersReceived') return (a, b) => onHeadersReceived(ses, key, a, b);
      if (prop === 'onCompleted') return (a, b) => onCompleted(ses, key, a, b);
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const facade = new Proxy(ses, {
    get(target, prop) {
      if (prop === 'webRequest') return webRequest;
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  byKey.set(key, facade);
  return facade;
}

module.exports = {
  sessionFacade,
  onHeadersReceived,
  onCompleted,
  filterRegExp,
  runHeaders,
};
