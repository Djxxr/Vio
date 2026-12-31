'use strict';

const { net } = require('electron');
const { isLocalAddress } = require('../privacy/local-network.cjs');

/**
 * Reads an address that a page may have chosen. The request leaves from Vio itself, past the question about
 * the home network, so an address there is only for pages that are there too, also after a redirect.
 */
function download(ses, address, pageUrl, { maxBytes, timeoutMs, headers = {} }) {
  const allowed = (url) =>
    /^https?:/i.test(url) && (isLocalAddress(pageUrl) || !isLocalAddress(url));
  if (!allowed(address)) return Promise.resolve(null);
  return new Promise((resolve) => {
    let url = address;
    const chunks = [];
    let size = 0;
    const req = net.request({ url: address, redirect: 'manual', ...(ses ? { session: ses } : {}) });
    for (const [name, value] of Object.entries(headers)) req.setHeader(name, value);
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    const stop = (result) => {
      finish(result);
      req.abort();
    };
    let type = '';
    const done = (whole) => ({ body: Buffer.concat(chunks), url, whole, type });
    const timer = setTimeout(() => stop(null), timeoutMs);
    req.on('redirect', (_status, _method, next) => {
      if (!allowed(next)) {
        stop(null);
        return;
      }
      url = next;
      req.followRedirect();
    });
    req.on('error', () => finish(null));
    req.on('response', (res) => {
      type = String([res.headers?.['content-type']].flat()[0] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (res.statusCode >= 400) {
        stop(null);
        return;
      }
      res.on('error', () => finish(null));
      res.on('end', () => finish(done(true)));
      res.on('data', (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size > maxBytes) stop(done(false));
      });
    });
    req.end();
  });
}

module.exports = { download };
