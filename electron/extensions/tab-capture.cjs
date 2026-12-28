'use strict';

// chrome.tabCapture: an extension that the user clicked may take the sound or picture of that tab.
// Chromium asks for it a moment later, in the name of the tab.

const VALID_MS = 10_000;
const allowed = new Map();

const keyOf = (tab, origin) => `${tab.id} ${origin}`;

const allow = (tab, extensionId) =>
  allowed.set(keyOf(tab, `chrome-extension://${extensionId}`), Date.now() + VALID_MS);

/** True once for every allow(). */
function take(tab, securityOrigin) {
  const key = keyOf(tab, String(securityOrigin || '').replace(/\/$/, ''));
  const until = allowed.get(key) || 0;
  allowed.delete(key);
  return Date.now() < until;
}

module.exports = { allow, take };
