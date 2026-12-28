'use strict';

/**
 * Which site does a host belong to? Uses the Public Suffix List, so `sklep.com.pl` and
 * `inny.com.pl` are two sites (cutting the last two labels made both `com.pl`).
 */
const { getDomain } = require('tldts-experimental');

const OPTS = { allowPrivateDomains: true };

function hostOf(urlOrHost) {
  const s = String(urlOrHost || '').trim();
  try {
    return new URL(s.includes('://') ? s : `https://${s}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Site of a URL or host: `www.sklep.com.pl` → `sklep.com.pl`. IPs and localhost stay as they are. */
function siteOf(urlOrHost) {
  const host = hostOf(urlOrHost).replace(/\.$/, '');
  if (!host) return '';
  return getDomain(host, OPTS) || host;
}

/** `com.pl`, `github.io`…: not a site, so it must never be an exception. */
function isPublicSuffix(host) {
  const h = hostOf(host);
  return h.includes('.') && !/^[\d.]+$/.test(h) && !getDomain(h, OPTS);
}

/** Address of the page (top frame) a request belongs to; works without a referrer. */
function pageUrlOf(details) {
  const tries = [
    () => details.frame?.top?.url,
    () => details.webContents?.getURL(),
    () => details.referrer,
  ];
  for (const get of tries) {
    try {
      const url = get();
      if (/^https?:/i.test(String(url || ''))) return String(url);
    } catch {
      /* frame or tab already gone */
    }
  }
  return '';
}

module.exports = { hostOf, siteOf, isPublicSuffix, pageUrlOf };
