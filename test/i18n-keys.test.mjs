import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pl = JSON.parse(readFileSync(join(root, 'src/i18n/locales/pl.json'), 'utf8'));
const en = JSON.parse(readFileSync(join(root, 'src/i18n/locales/en.json'), 'utf8'));

function flatten(dict, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(dict)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.push(path);
    else if (v && typeof v === 'object') out.push(...flatten(v, path));
  }
  return out.sort();
}

const plKeys = flatten(pl);
const enKeys = flatten(en);
const plSet = new Set(plKeys);
const enSet = new Set(enKeys);

const missingInEn = plKeys.filter((k) => !enSet.has(k));
const missingInPl = enKeys.filter((k) => !plSet.has(k));

assert.deepEqual(missingInEn, [], `EN missing keys: ${missingInEn.join(', ')}`);
assert.deepEqual(missingInPl, [], `PL missing keys: ${missingInPl.join(', ')}`);
assert.ok(plKeys.length > 50, 'expected a non-trivial catalog');

// Every key the code asks for must exist: t('a.b') as written, t(`a.b${x}`) by its beginning.
const sources = ['src', 'electron'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true })
    .filter((f) => /\.(tsx?|cjs)$/.test(f))
    .map((f) => readFileSync(join(root, dir, f), 'utf8')),
);
const missing = new Set();
for (const src of sources) {
  for (const [, key] of src.matchAll(/\b(?:t|tr)\(\s*'([\w]+(?:\.\w+)+)'/g))
    if (!enSet.has(key)) missing.add(key);
  for (const [, start] of src.matchAll(/\b(?:t|tr)\(\s*`([\w.]+)\$\{/g))
    if (!enKeys.some((k) => k.startsWith(start))) missing.add(`${start}*`);
}
assert.deepEqual([...missing], [], 'keys used in the code but missing from the locale files');
for (let i = 0; i <= 5; i++) assert.ok(enSet.has(`main.pw.strength${i}`), `main.pw.strength${i}`);

console.log(`i18n-keys.test.mjs: ok (${plKeys.length} keys)`);
