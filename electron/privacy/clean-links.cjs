'use strict';

// A page goes to an address that Vio wants to change: without tracking parts, or over https. The change is
// made on the way, as a redirect. Stopping the page and opening the new address in its place would lose the
// data of a sent form, and the visited site would take the visitor for someone who typed the address: with
// the sign-in cookies that it keeps from other sites.

const EXPECTED_MS = 10_000;
const plain = (url) => String(url).split('#')[0];

function createCleanLinks({ now = Date.now } = {}) {
  const expected = new Map();

  /** The tab `id` is about to leave for `from`. */
  function expect(id, from, to, onMove) {
    expected.set(id, { from: plain(from), to, onMove, until: now() + EXPECTED_MS });
  }

  /** Where the request should go instead, or ''. */
  function target(details) {
    const id = details.webContentsId;
    if (details.resourceType !== 'mainFrame' || !expected.has(id)) return '';
    const entry = expected.get(id);
    expected.delete(id);
    if (entry.until < now() || entry.from !== plain(details.url)) return '';
    const to = entry.to(String(details.method || 'GET').toUpperCase()) || '';
    if (to) entry.onMove?.(to);
    return to;
  }

  return { expect, target, forget: (id) => expected.delete(id) };
}

module.exports = { createCleanLinks, cleanLinks: createCleanLinks() };
