'use strict';

// A page opens another one in a new tab. For the engine the tab starts from nothing, as if the visitor had
// typed the address, so the site would get cookies that it keeps from other sites, and a sent form would
// lose its data. The first request of the tab is told here who really sent it.

const { hostOf, siteOf } = require('../lib/site.cjs');

const EXPECTED_MS = 15_000;
const MAX = 40;

/** One address however Vio changed it on the way to the tab. */
function sameAddress(url) {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase()}${u.pathname}`;
  } catch {
    return '';
  }
}

function createOpeners({ now = Date.now } = {}) {
  let waiting = [];
  const running = new Map();

  /** `post`: the data of a form, as Electron gives it to setWindowOpenHandler. */
  function note({ url, opener, referrer, post }) {
    if (!/^https?:/i.test(String(opener)) || !/^https?:/i.test(String(url))) return;
    // Files stay out: their paths come from the page.
    const data =
      post?.data?.length && post.data.every((part) => part.type === 'rawData') ? post : null;
    waiting = waiting.filter((e) => e.until >= now()).slice(-MAX + 1);
    waiting.push({
      key: sameAddress(url),
      opener,
      referrer,
      post: data,
      until: now() + EXPECTED_MS,
    });
  }

  function find(details) {
    if (details.resourceType !== 'mainFrame' || !waiting.length) return -1;
    const key = sameAddress(details.url);
    return waiting.findIndex((e) => e.key === key && e.until >= now());
  }

  /** The form that this tab was opened for; its request must be sent again with the data. */
  function takePost(details) {
    const i = find(details);
    const entry = waiting[i];
    if (!entry?.post) return null;
    const type = entry.post.contentType || 'application/x-www-form-urlencoded';
    const boundary = entry.post.boundary ? `; boundary=${entry.post.boundary}` : '';
    const load = {
      postData: entry.post.data,
      extraHeaders: `Content-Type: ${type}${boundary}`,
      ...(entry.referrer ? { httpReferrer: entry.referrer } : {}),
    };
    entry.post = null;
    return load;
  }

  /** Who sent this request, also after it was moved to another address. */
  function senderOf(details) {
    if (details.resourceType !== 'mainFrame') return null;
    const i = find(details);
    if (i >= 0) {
      const [entry] = waiting.splice(i, 1);
      if (running.size >= MAX) running.delete(running.keys().next().value);
      running.set(details.id, entry);
    }
    return running.get(details.id) || null;
  }

  return { note, takePost, senderOf };
}

/** Names of the cookies that must not go along with a request from another site. */
function cookiesKeptHome(cookies, method) {
  const form = String(method).toUpperCase() !== 'GET';
  return new Set(
    cookies
      .filter((c) => c.sameSite === 'strict' || (form && c.sameSite !== 'no_restriction'))
      .map((c) => c.name),
  );
}

function withoutCookies(header, names) {
  return String(header)
    .split(/;\s*/)
    .filter((pair) => pair && !names.has(pair.split('=')[0]))
    .join('; ');
}

/** Request headers as the engine would have made them for a click in the page. */
async function headersFrom(sender, details, ses) {
  const headers = { ...details.requestHeaders };
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'cookie');
  const sameSite = siteOf(sender.opener) === siteOf(details.url);
  if (key && !sameSite) {
    const left = withoutCookies(
      headers[key],
      cookiesKeptHome(await ses.cookies.get({ url: details.url }), details.method),
    );
    if (left) headers[key] = left;
    else delete headers[key];
  }
  for (const k of Object.keys(headers)) if (k.toLowerCase() === 'sec-fetch-site') delete headers[k];
  const sameOrigin = new URL(sender.opener).origin === new URL(details.url).origin;
  headers['Sec-Fetch-Site'] = sameOrigin ? 'same-origin' : sameSite ? 'same-site' : 'cross-site';
  if (sender.referrer && hostOf(sender.referrer)) headers.Referer = sender.referrer;
  return headers;
}

module.exports = {
  createOpeners,
  openers: createOpeners(),
  cookiesKeptHome,
  withoutCookies,
  headersFrom,
};
