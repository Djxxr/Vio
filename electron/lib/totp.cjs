'use strict';

/** One-time codes (RFC 6238): plain base32 keys and otpauth:// links, with SHA-1/256/512. */
const { createHmac } = require('node:crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ALGORITHMS = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' };

function base32(secret) {
  const s = String(secret || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/=+$/, '');
  if (!s || /[^A-Z2-7]/.test(s)) return null;
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const c of s) {
    value = (value << 5) | ALPHABET.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
      value &= (1 << bits) - 1;
    }
  }
  return bytes.length ? Buffer.from(bytes) : null;
}

/** @returns {{ key: Buffer, secret: string, algorithm: string, digits: number, period: number } | null} */
function parse(input) {
  const raw = String(input || '').trim();
  let secret = raw;
  let algorithm = 'SHA1';
  let digits = 6;
  let period = 30;
  if (/^otpauth:/i.test(raw)) {
    try {
      const u = new URL(raw);
      if (u.host.toLowerCase() !== 'totp') return null;
      secret = u.searchParams.get('secret') || '';
      algorithm = (u.searchParams.get('algorithm') || 'SHA1').toUpperCase().replace('-', '');
      digits = Number(u.searchParams.get('digits') || 6);
      period = Number(u.searchParams.get('period') || 30);
    } catch {
      return null;
    }
  }
  const key = base32(secret);
  if (!key || !ALGORITHMS[algorithm]) return null;
  if (![6, 7, 8].includes(digits) || !(period >= 10 && period <= 300)) return null;
  return {
    key,
    secret: secret.toUpperCase().replace(/[\s=-]/g, ''),
    algorithm,
    digits,
    period,
  };
}

/** What gets stored: the bare key, or a short otpauth link when the settings are not the usual ones. */
function normalize(input) {
  const p = parse(input);
  if (!p) return null;
  if (p.algorithm === 'SHA1' && p.digits === 6 && p.period === 30) return p.secret;
  return `otpauth://totp/?secret=${p.secret}&algorithm=${p.algorithm}&digits=${p.digits}&period=${p.period}`;
}

/** @returns {{ code: string, remaining: number, period: number } | null} */
function code(input, now = Date.now()) {
  const p = parse(input);
  if (!p) return null;
  const seconds = Math.floor(now / 1000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(seconds / p.period)));
  const hmac = createHmac(ALGORITHMS[p.algorithm], p.key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return {
    code: String(value % 10 ** p.digits).padStart(p.digits, '0'),
    remaining: p.period - (seconds % p.period),
    period: p.period,
  };
}

module.exports = { parse, normalize, code };
