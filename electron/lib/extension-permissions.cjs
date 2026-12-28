'use strict';

const isSite = (p) => p === '<all_urls>' || p.includes('://');

/** What a chrome.permissions.request wants beyond the manifest and earlier consent of the user. */
function extraPermissions(manifest, granted, request) {
  const have = new Set([
    ...(manifest?.permissions || []),
    ...(manifest?.host_permissions || []),
    ...(Array.isArray(granted) ? granted : []),
  ]);
  const everySite = have.has('<all_urls>') || have.has('*://*/*');
  return [...(request?.permissions || []), ...(request?.origins || [])]
    .map(String)
    .filter((p, i, all) => all.indexOf(p) === i && !have.has(p) && !(everySite && isSite(p)));
}

module.exports = { extraPermissions };
