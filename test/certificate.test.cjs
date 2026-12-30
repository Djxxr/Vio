'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-cert-'));
fs.writeFileSync(
  path.join(userData, 'djxxr-cert-exceptions.json'),
  JSON.stringify({ certificates: ['192.168.0.1 known'] }),
);
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? { app: { getPath: () => userData } } : load.call(this, id, ...rest);
};
const certificate = require('../electron/security/certificate.cjs');
certificate.init();

const page = Object.assign(new EventEmitter(), { id: 7, session: {}, isDestroyed: () => false });
certificate.attachCertificateHandler(page);

/** Asks about a certificate; an answer given before the event is over takes the whole program down. */
async function ask(fingerprint, mainFrame) {
  let answer = null;
  const event = { preventDefault: () => (event.prevented = true) };
  page.emit(
    'certificate-error',
    event,
    'https://192.168.0.1/',
    'net::ERR_CERT_AUTHORITY_INVALID',
    { fingerprint },
    (yes) => (answer = yes),
    mainFrame,
  );
  assert.equal(event.prevented, true);
  assert.equal(answer, null, 'answered during the event');
  await new Promise((resolve) => setImmediate(resolve));
  return answer;
}

(async () => {
  assert.equal(await ask('known', true), true, 'a remembered exception');
  assert.equal(await ask('other', false), false, 'a picture with a bad certificate');
  assert.equal(await ask('other', true), false, 'no window to ask in');
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('certificate.test.cjs OK');
})();
