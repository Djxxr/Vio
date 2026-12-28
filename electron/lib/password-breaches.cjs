'use strict';

/**
 * Leaked passwords, checked against Have I Been Pwned. Only the first 5 characters of the SHA-1
 * hash leave the computer; the service answers with every hash that starts with them (padded with
 * fakes), and the comparison happens here.
 */
const { createHash } = require('node:crypto');

const API = 'https://api.pwnedpasswords.com/range/';
const PARALLEL = 4;

function sha1(password) {
  return createHash('sha1').update(String(password), 'utf8').digest('hex').toUpperCase();
}

/** "SUFFIX:count" lines → Map; padding entries have count 0. */
function parseRange(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9A-F]{35}):(\d+)$/i.exec(line.trim());
    if (m && Number(m[2]) > 0) out.set(m[1].toUpperCase(), Number(m[2]));
  }
  return out;
}

/**
 * @param {string[]} passwords
 * @param {(url: string, init: object) => Promise<Response>} fetchFn
 * @returns {Promise<Map<string, number>>} leaked password → how many times it was seen
 */
async function findLeaked(passwords, fetchFn) {
  /** @type {Map<string, { password: string, suffix: string }[]>} */
  const byPrefix = new Map();
  for (const password of new Set(passwords.filter(Boolean))) {
    const hash = sha1(password);
    const prefix = hash.slice(0, 5);
    if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
    byPrefix.get(prefix).push({ password, suffix: hash.slice(5) });
  }
  const leaked = new Map();
  const queue = [...byPrefix];
  const work = async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [prefix, items] = next;
      const res = await fetchFn(API + prefix, {
        headers: { 'Add-Padding': 'true' },
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const range = parseRange(await res.text());
      for (const { password, suffix } of items) {
        if (range.has(suffix)) leaked.set(password, range.get(suffix));
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  return leaked;
}

module.exports = { findLeaked, parseRange, sha1 };
