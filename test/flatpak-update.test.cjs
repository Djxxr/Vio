'use strict';

/** Flatpak updates: which release counts as newer, and a damaged file is never kept. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { isNewer, pickUpdate, download } = require('../electron/system/flatpak-update.cjs');

const body = crypto.randomBytes(300_000);
const sha256 = crypto.createHash('sha256').update(body).digest('hex');
const release = (tag, extra = {}) => ({
  tag_name: tag,
  assets: [
    { name: 'Vio-Setup-0.3.0.exe' },
    {
      name: 'Vio-0.3.0-x86_64.flatpak',
      size: body.length,
      digest: `sha256:${sha256}`,
      browser_download_url: 'https://github.com/Djxxr/Vio/releases/download/v0.3.0/f.flatpak',
      ...extra,
    },
  ],
});

assert.ok(isNewer('0.10.0', '0.9.9') && !isNewer('0.2.0', '0.2.0') && !isNewer('0.1.9', '0.2.0'));
assert.equal(pickUpdate(release('v0.3.0'), '0.2.0').sha256, sha256);
assert.equal(pickUpdate(release('v0.2.0'), '0.2.0'), null);
assert.equal(pickUpdate(release('v0.3.0', { digest: null }), '0.2.0'), null);
assert.equal(pickUpdate(release('v0.3.0', { browser_download_url: 'https://x.example/f' }), '0.2.0'), null);
assert.equal(pickUpdate(release('v0.3.0', { name: '../f.flatpak' }), '0.2.0'), null);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-flatpak-'));
  const server = http.createServer((_q, r) => r.end(body)).listen(0);
  await new Promise((done) => server.once('listening', done));
  const update = {
    ...pickUpdate(release('v0.3.0'), '0.2.0'),
    url: `http://127.0.0.1:${server.address().port}/`,
  };
  let percent = 0;
  const file = await download(fetch, update, dir, (p) => (percent = p));
  assert.equal(percent, 100);
  assert.ok(fs.readFileSync(file).equals(body));
  fs.rmSync(file);
  await assert.rejects(download(fetch, { ...update, sha256: '0'.repeat(64) }, dir), /checksum/);
  assert.deepEqual(fs.readdirSync(dir), []);
  server.close();
  server.closeAllConnections();
  console.log('flatpak-update.test.cjs OK');
})();
