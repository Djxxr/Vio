'use strict';

const { getDomain } = require('tldts-experimental');

const OPTS = { allowPrivateDomains: true };

/** Remembers the last answers: every request asks about the same few addresses many times over. */
function remember(fn, max) {
  const known = new Map();
  return (key) => {
    const hit = known.get(key);
    if (hit !== undefined) return hit;
    const answer = fn(key);
    if (key.length > 2000) return answer;
    if (known.size >= max) known.clear();
    known.set(key, answer);
    return answer;
  };
}

const parsedHost = remember((s) => {
  try {
    return new URL(s.includes('://') ? s : `https://${s}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}, 256);

function hostOf(urlOrHost) {
  return parsedHost(String(urlOrHost || '').trim());
}

const domainOf = remember((host) => getDomain(host, OPTS) || host, 2000);

// Site of a URL or host: `www.sklep.com.pl` -> `sklep.com.pl`. IPs and localhost stay as they are.
function siteOf(urlOrHost) {
  const host = hostOf(urlOrHost).replace(/\.$/, '');
  if (!host) return '';
  return domainOf(host);
}

// `com.pl`, `github.io`…: not a site, so it must never be an exception.
function isPublicSuffix(host) {
  const h = hostOf(host);
  return h.includes('.') && !/^[\d.]+$/.test(h) && !getDomain(h, OPTS);
}

// Address of the page (top frame) a request belongs to; works without a referrer.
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
    } catch {}
  }
  return '';
}

module.exports = { remember, hostOf, siteOf, isPublicSuffix, pageUrlOf };
