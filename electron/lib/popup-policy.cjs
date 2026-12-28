/**
 * Pure popup / window.open policy helpers (no Electron).
 * electron/popups.cjs acts on decideWindowOpen(); the unit tests check the same function.
 */
'use strict';

/** Sign-in providers. Their popups may open late (after a network round trip). */
const OAUTH_PROVIDERS = [
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'github.com',
  'discord.com',
  'appleid.apple.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'okta.com',
  'auth0.com',
];
const SIGN_IN_HOST_RE = /^(accounts|login|signin|oauth|auth|sso)\./i;

/** The provider itself or its subdomain — never a lookalike such as ads-x.com or x.com.evil.net. */
function isOauthProvider(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OAUTH_PROVIDERS.some((p) => host === p || host.endsWith(`.${p}`));
  } catch {
    return false;
  }
}

function parseFeatureSize(features, key, fallback) {
  const m = String(features || '').match(new RegExp(`(?:^|[,;\\s])${key}=(\\d+)`, 'i'));
  if (!m) return fallback;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? Math.min(1600, Math.max(200, n)) : fallback;
}

function looksLikePopupFeatures(features) {
  const feat = String(features || '');
  return /(?:^|[,;\s])(width|height|popup)=/i.test(feat);
}

/** Shape of the window only (sign-in sized popup). Says nothing about trust. */
function looksLikeOauthUrl(url) {
  if (isOauthProvider(url)) return true;
  try {
    const u = new URL(url);
    if (SIGN_IN_HOST_RE.test(u.hostname)) return true;
    if (/\/(oauth|authorize|signin|login|sso)\b/i.test(u.pathname)) return true;
  } catch {
    /* */
  }
  return false;
}

/**
 * What to do with window.open / target=_blank.
 * @param {{
 *   url?: string,
 *   disposition?: string,
 *   features?: string,
 *   torMode?: boolean,
 *   navOk?: boolean | 'prompt',
 *   hasGesture?: boolean,
 *   originAllowed?: boolean,
 * }} opts
 * @returns {'open-tab'|'allow-popup'|'block'|'deny'}
 */
function decideWindowOpen(opts = {}) {
  const url = String(opts.url || '');
  const disposition = String(opts.disposition || 'default');
  const features = String(opts.features || '');
  const torMode = Boolean(opts.torMode);
  const navOk = opts.navOk === undefined ? true : opts.navOk;

  const blank = !url || url === 'about:blank';
  const popupFeatures = looksLikePopupFeatures(features);
  const oauth = blank || looksLikeOauthUrl(url);
  const tabDisposition =
    disposition === 'foreground-tab' ||
    disposition === 'background-tab' ||
    disposition === 'default';

  if (tabDisposition && !popupFeatures) {
    if (navOk === true && (/^https?:/i.test(url) || /^file:\/\//i.test(url))) return 'open-tab';
    return 'deny';
  }

  if (torMode) {
    if (navOk === true && (/^https?:/i.test(url) || blank)) return 'open-tab';
    return 'deny';
  }

  const wantsRealPopup = disposition === 'new-window' && (popupFeatures || oauth || blank);

  if (disposition === 'new-window' && !wantsRealPopup) {
    if (navOk === true && /^https?:/i.test(url)) return 'open-tab';
    return 'deny';
  }

  if (wantsRealPopup && (blank || (navOk === true && /^https?:/i.test(url)))) {
    // Like Chrome: no click or key press → no popup. An empty window is no exception, because
    // that is how ad scripts opened one and pointed it at an ad a moment later.
    const gestured =
      Boolean(opts.hasGesture) || Boolean(opts.originAllowed) || isOauthProvider(url);
    if (!gestured) return 'block';
    return 'allow-popup';
  }

  if (navOk === true && (/^https?:/i.test(url) || /^file:\/\//i.test(url))) return 'open-tab';
  return 'deny';
}

module.exports = {
  OAUTH_PROVIDERS,
  isOauthProvider,
  parseFeatureSize,
  looksLikePopupFeatures,
  looksLikeOauthUrl,
  decideWindowOpen,
};
