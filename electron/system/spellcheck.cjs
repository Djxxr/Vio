'use strict';

const LANGS = ['pl', 'en-US'];

let userEnabled = true;

function setUserEnabled(on) {
  userEnabled = Boolean(on);
  return userEnabled;
}

function getUserEnabled() {
  return userEnabled;
}

function applyToSession(ses, opts = {}) {
  if (!ses) return { ok: false };
  const tor = Boolean(opts.tor);
  try {
    if (tor || !userEnabled) {
      if (typeof ses.setSpellCheckerEnabled === 'function') ses.setSpellCheckerEnabled(false);
      return { ok: true, enabled: false, tor, reason: tor ? 'tor' : 'user-off' };
    }
    if (typeof ses.setSpellCheckerEnabled === 'function') ses.setSpellCheckerEnabled(true);
    if (typeof ses.setSpellCheckerLanguages === 'function') ses.setSpellCheckerLanguages(LANGS);
    return { ok: true, enabled: true, tor: false, langs: LANGS };
  } catch (err) {
    console.warn('[spellcheck] applyToSession', err);
    return { ok: false, error: String(err && err.message) };
  }
}

function applyToWebContents(wc, opts = {}) {
  if (!wc || wc.isDestroyed()) return { ok: false };
  const tor = Boolean(opts.tor);
  return applyToSession(wc.session, { tor });
}

module.exports = {
  LANGS,
  setUserEnabled,
  getUserEnabled,
  applyToSession,
  applyToWebContents,
};
