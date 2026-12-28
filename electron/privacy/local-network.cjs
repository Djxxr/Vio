'use strict';

const { hostOf } = require('../lib/site.cjs');

function privateIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) ||
    (a === 192 && b === 168)
  );
}

function privateIpv6(host) {
  if (host === '::1' || host === '::') return true;
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) {
    const n = parseInt(mapped[1], 16) * 65536 + parseInt(mapped[2], 16);
    return privateIpv4([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
  }
  return /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host);
}

/** This computer, or something in the home network: a router, a printer, a disk. */
function isLocalAddress(url) {
  const host = hostOf(url).replace(/\.$/, '');
  if (!host) return false;
  if (host.startsWith('[')) return privateIpv6(host.slice(1, -1));
  if (/^[\d.]+$/.test(host)) return privateIpv4(host);
  return !host.includes('.') || /\.(localhost|local|lan|home|internal|home\.arpa)$/.test(host);
}

/** The page behind a request; one sent by a service worker has no page and is told by its Origin. */
function askingPage(details, pageUrl) {
  if (pageUrl) return pageUrl;
  const headers = details.requestHeaders || {};
  const origin = headers.Origin || headers.origin || '';
  return /^https?:/i.test(origin) ? origin : '';
}

/** A page from the internet is reaching for the computer or the home network. */
function reachesLocal(details, pageUrl) {
  if (details.resourceType === 'mainFrame' || !isLocalAddress(details.url)) return '';
  const page = askingPage(details, pageUrl);
  return page && !isLocalAddress(page) ? page : '';
}

module.exports = { isLocalAddress, reachesLocal };
