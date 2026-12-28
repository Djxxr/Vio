'use strict';

const PATTERN = /^(\*|https?|file|ftp|wss?|chrome-extension):\/\/([^/]*)(\/.*)$/;
const WEB = ['http', 'https', 'ws', 'wss'];

const isSite = (p) => p === '<all_urls>' || p.includes('://');

function parse(pattern) {
  if (pattern === '<all_urls>') return { schemes: [...WEB, 'file', 'ftp'], host: '*', path: '/*' };
  const m = PATTERN.exec(String(pattern));
  if (!m) return null;
  return { schemes: m[1] === '*' ? WEB : [m[1]], host: m[2].toLowerCase(), path: m[3] };
}

function hostFits(pattern, host) {
  if (pattern === '*' || pattern === host) return true;
  if (!pattern.startsWith('*.')) return false;
  const base = pattern.slice(2);
  return host === base || host === pattern || host.endsWith(`.${base}`);
}

function pathFits(pattern, value) {
  if (pattern === '/*' || pattern === value) return true;
  const source = pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${source.join('.*')}$`).test(value);
}

function matchesUrl(pattern, url) {
  const p = parse(pattern);
  if (!p || !URL.canParse(url)) return false;
  const u = new URL(url);
  return (
    p.schemes.includes(u.protocol.slice(0, -1)) &&
    (hostFits(p.host, u.hostname) || p.host === u.host) &&
    pathFits(p.path, u.pathname + u.search)
  );
}

/** Whether everything that `inner` matches is matched by `outer` as well. */
function covers(outer, inner) {
  const a = parse(outer);
  const b = parse(inner);
  if (!a || !b) return outer === inner;
  return (
    b.schemes.every((s) => a.schemes.includes(s)) &&
    hostFits(a.host, b.host) &&
    pathFits(a.path, b.path)
  );
}

/** A pattern for any site at all, like <all_urls>. */
const isBroad = (pattern) => parse(pattern)?.host === '*';

/** "example.com" or an address → "example.com"; null when it is not a web site. */
function siteOf(input) {
  const text = String(input || '')
    .trim()
    .toLowerCase();
  const url =
    /^[a-z][a-z0-9+.-]*:/.test(text) && !/^[^/]+:\d+/.test(text) ? text : `https://${text}`;
  if (!URL.canParse(url)) return null;
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || !u.hostname || /[*%]/.test(u.hostname)) return null;
  return u.hostname.replace(/^www\./, '');
}

/** The broad pattern, but only for these sites and their subdomains. */
function narrow(pattern, sites) {
  const scheme = pattern === '<all_urls>' ? '*' : pattern.slice(0, pattern.indexOf(':'));
  const path = parse(pattern).path;
  if (scheme === 'file') return [];
  return sites.map((s) => `${scheme}://${/^[\d.]+$|^\[/.test(s) ? s : `*.${s}`}${path}`);
}

module.exports = { isSite, isBroad, matchesUrl, covers, narrow, siteOf };
