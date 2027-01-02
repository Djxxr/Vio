'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? { net: {}, app: { getPath: () => '/tmp' } } : load.call(this, id, ...rest);
};
const { isCrxSignedFor, publicKeyDerToExtensionId } = require('../electron/extensions/chrome-extension-id.cjs');
const { extraPermissions } = require('../electron/extensions/extension-permissions.cjs');
const { serveLocalFile } = require('../electron/security/local-pages.cjs');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// ── Packages from the store must be signed by the owner of the id ──
const varint = (n) => {
  const out = [];
  while (n > 127) {
    out.push((n & 127) | 128);
    n >>>= 7;
  }
  return Buffer.from([...out, n]);
};
const field = (no, data) => Buffer.concat([varint((no << 3) | 2), varint(data.length), data]);
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
function crx({ publicKey, privateKey }, zip) {
  const signedHeader = field(1, Buffer.alloc(16, 7));
  const signature = crypto
    .createSign('sha256')
    .update('CRX3 SignedData\0')
    .update(u32(signedHeader.length))
    .update(signedHeader)
    .update(zip)
    .sign(privateKey);
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const header = Buffer.concat([
    field(2, Buffer.concat([field(1, der), field(2, signature)])),
    field(10000, signedHeader),
  ]);
  return {
    id: publicKeyDerToExtensionId(der),
    buf: Buffer.concat([Buffer.from('Cr24'), u32(3), u32(header.length), header, zip]),
  };
}
const owner = crx(crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), Buffer.from('zip body'));
const other = crx(crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), Buffer.from('zip body'));
assert.equal(isCrxSignedFor(owner.buf, owner.id), true);
assert.equal(isCrxSignedFor(owner.buf, other.id), false, 'signed by somebody else');
const changed = Buffer.from(owner.buf);
changed[changed.length - 1] ^= 1;
assert.equal(isCrxSignedFor(changed, owner.id), false, 'changed after signing');
assert.equal(isCrxSignedFor(Buffer.from('PK'), owner.id), false);

// ── Extensions ask before they get more ──
const manifest = { permissions: ['storage'], host_permissions: ['https://a.pl/*'] };
assert.deepEqual(extraPermissions(manifest, [], { permissions: ['storage'], origins: ['https://a.pl/*'] }), []);
assert.deepEqual(extraPermissions(manifest, [], { permissions: ['history'], origins: ['https://b.pl/*'] }), [
  'history',
  'https://b.pl/*',
]);
assert.deepEqual(extraPermissions(manifest, ['history'], { permissions: ['history'] }), []);
assert.deepEqual(extraPermissions({ host_permissions: ['<all_urls>'] }, [], { origins: ['https://b.pl/*'] }), []);
assert.doesNotMatch(read('electron/extensions/extensions.cjs'), /requestPermissions: async \([^)]*\) => true/);

// ── The window's own policy, and no way to write a file without the save dialog ──
const policy = /Content-Security-Policy"\s+content="([^"]+)"/.exec(read('index.html'))[1];
assert.match(policy, /script-src 'self';/);
assert.doesNotMatch(policy, /unsafe-eval|localhost|127\.0\.0\.1/);
for (const f of ['electron/ipc/register-tabs.cjs', 'electron/ipc/register-bookmarks.cjs'])
  assert.doesNotMatch(read(f), /forcePath/);
assert.doesNotMatch(read('electron/system/home-bg.cjs'), /bypassCSP: true/);
const fuses = JSON.parse(read('package.json')).build.electronFuses;
assert.equal(fuses.runAsNode, false);
assert.equal(fuses.enableNodeOptionsEnvironmentVariable, false);
assert.equal(fuses.enableNodeCliInspectArguments, false);
assert.equal(fuses.onlyLoadAppFromAsar, true);

// ── A page that keeps adding icons cannot freeze the whole browser ──
{
  const on = {};
  let stopped = 0;
  require('../electron/windows/page-state.cjs').attach({
    on: (name, fn) => (on[name] = fn),
    isCrashed: () => stopped > 0,
    forcefullyCrashRenderer: () => stopped++,
  });
  on['page-favicon-updated']({}, Array(40).fill('https://a.example/i.png'));
  assert.equal(stopped, 0);
  for (let i = 0; i < 3; i++) on['page-favicon-updated']({}, Array(500).fill('https://a.example/i.png'));
  assert.equal(stopped, 1);
}

// ── A window whose process died loads again with its tabs, but not for ever ──
{
  let gone;
  let loads = 0;
  let quits = false;
  const meta = {};
  require('../electron/windows/window-recovery.cjs').recover(
    { isDestroyed: () => false, webContents: { on: (_name, fn) => (gone = fn), reload: () => loads++ } },
    { meta: () => meta, lastTabs: () => 'tabs', quitting: () => quits },
  );
  gone({}, { reason: 'clean-exit' });
  quits = true;
  gone({}, { reason: 'crashed' });
  assert.equal(loads, 0);
  quits = false;
  for (let i = 0; i < 6; i++) gone({}, { reason: 'oom' });
  assert.equal(loads, 3);
  assert.equal(meta.recovered, 'tabs');
}

// ── A page from the disk cannot read other files ──
(async () => {
  const seen = [];
  const res = await serveLocalFile(new Request('http://x/a.html', { headers: { range: 'bytes=0-1' } }), (url, init) => {
    seen.push(init.headers.get('range'));
    return Promise.resolve(new Response('ok', { status: 206, headers: { 'content-type': 'text/html' } }));
  });
  const csp = res.headers.get('content-security-policy');
  assert.doesNotMatch(csp, /file:/);
  assert.match(csp, /connect-src data: blob:;/, 'a page from the disk cannot read files or sites');
  assert.doesNotMatch(csp, /script-src/, 'and its own scripts run');
  assert.doesNotMatch(read('electron/main.cjs'), /attachCsp\(webRequestHub/, 'the policy of the Vio window is not for pages');
  assert.equal(res.status, 206);
  assert.deepEqual(seen, ['bytes=0-1']);
  const gone = await serveLocalFile(new Request('http://x/b'), () => Promise.reject(new Error('no file')));
  assert.equal(gone.status, 404);
  console.log('hardening.test.cjs OK');
})();
