'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const vioCopy = require('../electron/data/vio-copy.cjs');

const id = 'cjpalhdlnbpafiamejdnhcphjbkeiagm';
const parts = {
  createdAt: 1_700_000_000_000,
  version: '0.4.0',
  settings: { settings: { theme: 'ocean' } },
  folders: [{ id: 'bar', title: 'Pasek' }],
  bookmarks: [
    { id: 'a', title: 'Żółw', url: 'https://a.example/', createdAt: 5, folderId: 'bar' },
    { id: 'b', title: 'x', url: 'javascript:alert(1)', createdAt: 5 },
  ],
  notes: [{ id: 'n', title: 't', body: 'treść', createdAt: 1, updatedAt: 2 }],
  history: [{ url: 'https://a.example/', title: 'A', lastVisit: 7, visitCount: 3 }],
  extensions: [
    { id, name: 'uBlock' },
    { id: '../../evil', name: 'x' },
  ],
  vault: '{"magic":"DXPW"}',
};
const code = (fn) =>
  fn.then(
    () => 'opened',
    (err) => err.code,
  );

(async () => {
  const file = await vioCopy.seal(parts, 'zażółć gęślą jaźń');
  const got = await vioCopy.open(file, 'zażółć gęślą jaźń'.normalize('NFD'));
  assert.equal(got.settings.settings.theme, 'ocean');
  assert.deepEqual(got.bookmarks, [parts.bookmarks[0]], 'only addresses that a tab may open');
  assert.equal(got.notes[0].body, 'treść');
  assert.equal(got.history[0].visitCount, 3);
  assert.deepEqual(got.extensions, [parts.extensions[0]], 'only ids of the store');
  assert.equal(got.vault, parts.vault);

  assert.equal(await code(vioCopy.open(file, 'other')), 'password');
  for (const at of [12, 60, file.length - 200, file.length - 20, file.length - 1]) {
    const bad = Buffer.from(file);
    bad[at] ^= 1;
    assert.notEqual(await code(vioCopy.open(bad, 'zażółć gęślą jaźń')), 'opened', `byte ${at}`);
  }
  for (const size of [0, 5, 100, file.length - 1])
    assert.notEqual(
      await code(vioCopy.open(file.subarray(0, size), 'zażółć gęślą jaźń')),
      'opened',
    );

  // Every copy has a key and a start of its own.
  assert.notDeepEqual(await vioCopy.seal(parts, 'x'), await vioCopy.seal(parts, 'x'));

  const head = (change) => {
    const end = file.indexOf(10, 8);
    const info = JSON.parse(file.subarray(8, end).toString());
    change(info);
    return Buffer.concat([Buffer.from(`VIOCOPY\n${JSON.stringify(info)}`), file.subarray(end)]);
  };
  assert.equal(
    await code(
      vioCopy.open(
        head((x) => (x.v = 2)),
        'x',
      ),
    ),
    'newer',
  );
  for (const change of [
    (x) => (x.kdf.N = 2),
    (x) => (x.kdf.N = 2 ** 30),
    (x) => (x.kdf.r = 1),
    (x) => (x.kdf.salt = ''),
    (x) => (x.iv = 'AA=='),
    (x) => (x.kdf = null),
  ])
    assert.equal(await code(vioCopy.open(head(change), 'x')), 'format');

  // A small file that would unpack to gigabytes.
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kdf = { name: 'scrypt', salt: salt.toString('base64'), N: 131072, r: 8, p: 1 };
  const top = Buffer.from(`VIOCOPY\n${JSON.stringify({ v: 1, kdf, iv: iv.toString('base64') })}\n`);
  const key = crypto.scryptSync('x', salt, 32, { N: 131072, r: 8, p: 1, maxmem: 2 ** 28 });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(top);
  const bomb = zlib.gzipSync(Buffer.alloc(410 * 1024 * 1024));
  const evil = Buffer.concat([top, cipher.update(bomb), cipher.final(), cipher.getAuthTag()]);
  assert.equal(await code(vioCopy.open(evil, 'x')), 'format');

  for (const odd of [{}, { bookmarks: 'x', notes: {}, history: [null, 1], settings: [] }]) {
    const c = vioCopy.clean(odd);
    assert.deepEqual([c.bookmarks, c.notes, c.history, c.settings], [[], [], [], null]);
  }
  console.log('vio-copy.test.cjs OK');
})();
