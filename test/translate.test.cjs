'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-translate-'));
let answer;
const asked = [];
const net = {
  fetch: async (url, options) => {
    asked.push({ url, options });
    return answer();
  },
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  if (id === 'electron') return { app: { getPath: () => userData }, net };
  if (id === './models.json') {
    const part = (text) => ({
      path: `models/${text}`,
      size: Buffer.byteLength(text),
      sha256: crypto.createHash('sha256').update(text).digest('hex'),
    });
    const pair = (name) => ({ model: part(`${name}-model`), vocab: part(`${name}-vocab`) });
    return {
      baseUrl: 'https://models.example',
      models: { 'en-pl': pair('enpl'), 'de-en': pair('deen'), 'pl-en': pair('plen') },
    };
  }
  return load.call(this, id, ...rest);
};
const models = require('../electron/translate/models.cjs');
const files = () => {
  const dir = path.join(userData, 'translate');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

(async () => {
  assert.deepEqual(models.routeKeys('en', 'pl'), ['en-pl']);
  assert.deepEqual(models.routeKeys('de', 'pl'), ['de-en', 'en-pl'], 'through English');
  assert.equal(models.routeKeys('pl', 'pl'), null);
  assert.equal(models.routeKeys('xx', 'pl'), null);

  const keys = ['en-pl'];
  const get = (signal = new AbortController().signal) =>
    models.download(keys, { signal, onProgress() {} });

  // Something else than the language it asked for, shorter, equal in length, or without an end.
  for (const body of ['x', 'enpl-mode1', 'x'.repeat(1e6)]) {
    answer = () => new Response(body);
    await assert.rejects(get());
    assert.deepEqual(files(), [], 'nothing of it stays');
  }
  answer = () => new Response('', { status: 404 });
  await assert.rejects(get());

  answer = () => new Response(asked.at(-1).url.split('/').at(-1));
  await get();
  assert.equal(models.missingBytes(keys), 0);
  assert.deepEqual(
    models.list().map((x) => x.key),
    keys,
  );
  assert.ok(asked.every((x) => x.options.credentials === 'omit'));

  // Changed on the disk later: it goes, and has to be downloaded again.
  const file = path.join(userData, 'translate', files()[0]);
  fs.writeFileSync(file, 'x'.repeat(fs.statSync(file).size));
  models.dropDamaged(keys);
  assert.ok(models.missingBytes(keys) > 0);

  for (const key of ['../x', '__proto__', 'constructor', '']) models.remove(key);
  models.remove('en-pl');
  assert.deepEqual(files(), []);

  const real = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../electron/translate/models.json'), 'utf8'),
  );
  assert.match(real.baseUrl, /^https:\/\/storage\.googleapis\.com\/moz-fx-translations-data/);
  for (const parts of Object.values(real.models))
    for (const part of Object.values(parts)) {
      assert.match(part.sha256, /^[0-9a-f]{64}$/);
      assert.match(part.path, /^models\/[\w./-]+\.gz$/);
      assert.ok(part.size > 1000 && part.size < 100e6);
    }
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('translate.test.cjs OK');
})();
