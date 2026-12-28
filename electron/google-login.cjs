'use strict';

const googleAuth = require('./lib/google-auth.cjs');

function isGoogleAccountsUrl(url) {
  return googleAuth.isGoogleAuthUrl(url);
}

function pauseSessionPreloads() {}

function resumeSessionPreloads() {}

function attachGoogleAccountsHardening(guestWc, opts = {}) {
  if (!guestWc || guestWc.isDestroyed() || guestWc.__djxxrGoogleHardened) return;
  guestWc.__djxxrGoogleHardened = true;
  if (opts.torMode) return;
}

function openGoogleLoginWindow() {
  console.warn('[google-login] openGoogleLoginWindow removed — login stays in-tab');
  return null;
}

function attachGoogleLoginIntercept(guestWc, opts) {
  attachGoogleAccountsHardening(guestWc, opts);
}

function googleAuthUa() {
  const uaChrome = require('./ua-chrome.cjs');
  return googleAuth.buildGoogleAuthUa(uaChrome.buildChromeUa());
}

module.exports = {
  isGoogleAccountsUrl,
  isGoogleAuthUrl: isGoogleAccountsUrl,
  pauseSessionPreloads,
  resumeSessionPreloads,
  attachGoogleAccountsHardening,
  buildGoogleAuthUa: googleAuthUa,
  openGoogleLoginWindow,
  attachGoogleLoginIntercept,
};
