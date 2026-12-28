'use strict';

/** Random passwords and passphrases. All randomness comes from crypto.randomInt (no modulo bias). */
const { randomInt } = require('node:crypto');

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*-_=+?.',
};
/** Easy to mix up when read from a screen or a sheet of paper. */
const AMBIGUOUS = /[Il1O0o]/g;

const LIMITS = { minLength: 8, maxLength: 128, minWords: 4, maxWords: 12 };

let words = null;
/** EFF large wordlist: 7776 words, 12.9 bits each. */
function wordlist() {
  if (!words) words = require('./eff-large-wordlist.json').words.split(' ');
  return words;
}

const clamp = (value, min, max, fallback) => {
  const n = Math.floor(Number(value));
  return Math.min(max, Math.max(min, Number.isFinite(n) && n > 0 ? n : fallback));
};
const pick = (list) => list[randomInt(0, list.length)];

function characterPassword(opts) {
  let kinds = Object.keys(SETS).filter((k) => opts[k] !== false);
  if (!kinds.length) kinds = ['lower', 'upper', 'digits'];
  const sets = kinds.map((k) => (opts.ambiguous ? SETS[k] : SETS[k].replace(AMBIGUOUS, '')));
  const alphabet = sets.join('');
  // A site's maxlength may be shorter than our own minimum.
  const cap = clamp(opts.maxLength, sets.length, LIMITS.maxLength, LIMITS.maxLength);
  const length = Math.min(cap, clamp(opts.length, LIMITS.minLength, LIMITS.maxLength, 20));
  // Drawn again until every chosen kind is present: sites demand it, and the result stays uniform.
  for (;;) {
    let out = '';
    for (let i = 0; i < length; i++) out += alphabet[randomInt(0, alphabet.length)];
    if (sets.every((set) => [...out].some((c) => set.includes(c)))) {
      return { password: out, bits: Math.floor(length * Math.log2(alphabet.length)) };
    }
  }
}

function passphrase(opts) {
  const count = clamp(opts.words, LIMITS.minWords, LIMITS.maxWords, 6);
  const list = wordlist();
  const separator = typeof opts.separator === 'string' ? opts.separator.slice(0, 3) : '-';
  const parts = Array.from({ length: count }, () => {
    const w = pick(list);
    return opts.capitalize ? w[0].toUpperCase() + w.slice(1) : w;
  });
  let bits = count * Math.log2(list.length);
  if (opts.number) {
    const at = randomInt(0, count);
    parts[at] += String(randomInt(0, 10));
    bits += Math.log2(10 * count);
  }
  return { password: parts.join(separator), bits: Math.floor(bits) };
}

/** 0–5, same scale as the strength meter. */
function scoreForBits(bits) {
  if (bits < 28) return 0;
  if (bits < 36) return 1;
  if (bits < 50) return 2;
  if (bits < 60) return 3;
  if (bits < 75) return 4;
  return 5;
}

function generate(opts = {}) {
  const isPhrase = opts.passphrase === true;
  const out = isPhrase ? passphrase(opts) : characterPassword(opts);
  return {
    ...out,
    score: scoreForBits(out.bits),
    length: out.password.length,
    kind: isPhrase ? 'passphrase' : 'password',
  };
}

module.exports = { generate, scoreForBits, LIMITS, wordlist };
