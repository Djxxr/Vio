'use strict';

const { matchesUrl } = require('./match-patterns.cjs');
const { mayReach, hasPermission } = require('./site-access.cjs');
const hub = require('../lib/web-request-hub.cjs');

// While Vio filters requests itself, Electron tells extensions of none. So they get chrome.webRequest from
// here: to watch, never to change. Nothing runs until an extension asks, and it hears only of the sites it
// may use. The start of a page comes from page-rules.cjs, before its request is there.

const TYPES = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  cspReport: 'csp_report',
  xhr: 'xmlhttprequest',
  webSocket: 'websocket',
};
const LISTS_MAX = 50;
// Chrome shows these only to those who ask for them by name.
const PRIVATE = /^(cookie|set-cookie|authorization|proxy-authorization|referer|origin)$/i;

const typeOf = (details) => TYPES[details.resourceType] || details.resourceType || 'other';

const listOf = (headers) =>
  Object.entries(headers || {}).flatMap(([name, value]) =>
    [value].flat().map((v) => ({ name, value: String(v) })),
  );

function placeOf(details) {
  try {
    const { frame } = details;
    if (!frame || frame.top === frame) return { frameId: 0, parentFrameId: -1 };
    const { parent } = frame;
    return {
      frameId: frame.frameTreeNodeId,
      parentFrameId: !parent || parent === frame.top ? 0 : parent.frameTreeNodeId,
      initiator: frame.origin,
    };
  } catch {
    return { frameId: 0, parentFrameId: -1 };
  }
}

function createRequestWatch({ ses, router, handle, isTab }) {
  // event → extension id → what it wants to hear of
  const wanted = new Map();
  const wired = new Set();

  const wants = (spec, details, type) =>
    (!spec.types || spec.types.includes(type)) &&
    (spec.tabId == null || spec.tabId === details.webContentsId) &&
    spec.urls.some((pattern) => matchesUrl(pattern, details.url));

  function tell(name, details, more = {}) {
    const lists = wanted.get(name);
    if (!lists?.size || !/^(https?|wss?):/.test(details.url)) return;
    // What Vio itself and other extensions load is nobody's business.
    if (!isTab(details.webContentsId)) return;
    const type = typeOf(details);
    for (const [id, specs] of lists) {
      const extension = ses.extensions.getExtension(id);
      if (!extension) {
        lists.delete(id);
        continue;
      }
      if (!hasPermission(extension, 'webRequest') || !mayReach(extension, details.url)) continue;
      const fits = specs.filter((spec) => wants(spec, details, type));
      if (!fits.length) continue;
      const { requestHeaders, responseHeaders, ...rest } = more;
      const all = fits.some((spec) => spec.extra.includes('extraHeaders'));
      const visible = (headers) => listOf(headers).filter((h) => all || !PRIVATE.test(h.name));
      if (requestHeaders && fits.some((spec) => spec.extra.includes('requestHeaders')))
        rest.requestHeaders = visible(requestHeaders);
      if (responseHeaders && fits.some((spec) => spec.extra.includes('responseHeaders')))
        rest.responseHeaders = visible(responseHeaders);
      router.sendEvent(id, `vio.webRequest.${name}`, {
        requestId: String(details.id),
        url: details.url,
        method: details.method,
        type,
        tabId: details.webContentsId,
        timeStamp: details.timestamp || Date.now(),
        ...placeOf(details),
        ...rest,
      });
    }
  }

  const answered = (d) => ({
    statusCode: d.statusCode,
    statusLine: d.statusLine,
    fromCache: Boolean(d.fromCache),
    responseHeaders: d.responseHeaders,
  });
  const sent = (d) => {
    const more = { requestHeaders: d.requestHeaders };
    tell('onBeforeSendHeaders', d, more);
    if (d.resourceType !== 'mainFrame') tell('onSendHeaders', d, more);
  };
  const wire = {
    onBeforeRequest: () =>
      hub.onBeforeRequest(ses, 'extension-watch', (d, go) => {
        if (d.resourceType !== 'mainFrame') tell('onBeforeRequest', d);
        go({});
      }),
    onSendHeaders: () => ses.webRequest.onSendHeaders(sent),
    onHeadersReceived: () =>
      hub.onHeadersReceived(ses, 'extension-watch', (d, go) => {
        tell('onHeadersReceived', d, answered(d));
        go({});
      }),
    onBeforeRedirect: () =>
      ses.webRequest.onBeforeRedirect((d) =>
        tell('onBeforeRedirect', d, { ...answered(d), redirectUrl: d.redirectURL }),
      ),
    onResponseStarted: () =>
      ses.webRequest.onResponseStarted((d) => tell('onResponseStarted', d, answered(d))),
    onCompleted: () =>
      hub.onCompleted(ses, 'extension-watch', (d) => tell('onCompleted', d, answered(d))),
    onErrorOccurred: () =>
      ses.webRequest.onErrorOccurred((d) =>
        tell('onErrorOccurred', d, { error: d.error, fromCache: Boolean(d.fromCache) }),
      ),
  };
  wire.onBeforeSendHeaders = wire.onSendHeaders;

  handle('vio.watchRequests', ({ extension }, name, filter, extra) => {
    if (!Object.hasOwn(wire, name) || !hasPermission(extension, 'webRequest')) return;
    const text = (list) => (Array.isArray(list) ? list.map(String).slice(0, 1000) : null);
    const spec = {
      urls: text(filter?.urls) || ['<all_urls>'],
      types: text(filter?.types),
      tabId: Number.isInteger(filter?.tabId) ? filter.tabId : null,
      extra: text(extra) || [],
    };
    if (!wanted.has(name)) wanted.set(name, new Map());
    const lists = wanted.get(name);
    const mine = lists.get(extension.id) || [];
    const key = JSON.stringify(spec);
    if (!mine.some((s) => JSON.stringify(s) === key))
      lists.set(extension.id, [...mine, spec].slice(-LISTS_MAX));
    const source = name === 'onBeforeSendHeaders' ? 'onSendHeaders' : name;
    if (wired.has(source)) return;
    wired.add(source);
    wire[source]();
  });
}

module.exports = { createRequestWatch };
