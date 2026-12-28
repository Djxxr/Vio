'use strict';

const { isSite, covers } = require('./match-patterns.cjs');
const { reachOf } = require('./site-access.cjs');

/** What a chrome.permissions.request wants beyond the manifest and earlier consent of the user. */
function extraPermissions(manifest, granted, request) {
  const have = [
    ...(manifest?.permissions || []),
    ...(manifest?.host_permissions || []),
    ...(Array.isArray(granted) ? granted : []),
  ];
  return [...(request?.permissions || []), ...(request?.origins || [])]
    .map(String)
    .filter(
      (p, i, all) =>
        all.indexOf(p) === i &&
        !have.some((h) => h === p || (isSite(p) && isSite(h) && covers(h, p))),
    );
}

// Permissions Chrome installs without a word, because they reach nothing of the user.
const HARMLESS = new Set([
  'activeTab',
  'alarms',
  'commands',
  'contextMenus',
  'cookies',
  'declarativeContent',
  'declarativeNetRequest',
  'declarativeNetRequestFeedback',
  'declarativeNetRequestWithHostAccess',
  'favicon',
  'fontSettings',
  'gcm',
  'identity',
  'idle',
  'menus',
  'offscreen',
  'power',
  'scripting',
  'search',
  'sidePanel',
  'storage',
  'system.cpu',
  'system.display',
  'system.memory',
  'theme',
  'unlimitedStorage',
  'webRequest',
  'webRequestAuthProvider',
  'webRequestBlocking',
]);

/** What a new version reaches that the installed one, with the consents of the user, does not. */
function newInUpdate(before, after, granted) {
  const have = reachOf(before, granted);
  return reachOf(after).filter(
    (p) =>
      !HARMLESS.has(p) && !have.some((h) => h === p || (isSite(p) && isSite(h) && covers(h, p))),
  );
}

module.exports = { extraPermissions, newInUpdate, HARMLESS };
