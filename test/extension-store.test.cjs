'use strict';

const assert = require('node:assert/strict');
const {
  storeIdOf,
  compareVersions,
  newerVersionFromUpdateXml,
  friendlyInstallError,
} = require('../electron/lib/extension-store.cjs');

const CWS = 'cmeakgjggjdlcpncigglobpjbkabhmjl';
const DEV = 'lfoeajgcchlidpicbabpmckkejpckcfb';

// The cws: source wins over an id derived from a developer key.
assert.equal(storeIdOf({ id: DEV, chromeId: DEV, source: `cws:${CWS}` }), CWS);
assert.equal(storeIdOf({ id: DEV, chromeId: DEV, source: 'crx' }), DEV);
assert.equal(storeIdOf({ id: 'ext-123', source: 'folder' }), null);

assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
assert.equal(compareVersions('2.0', '2.0.0.0'), 0);
assert.equal(compareVersions('4.9.1', '4.9.135'), -1);

const xml = (v, status = 'ok') =>
  `<?xml version="1.0"?><gupdate><app appid="x"><updatecheck codebase="https://x/y.crx" version="${v}" status="${status}"/></app></gupdate>`;
assert.equal(newerVersionFromUpdateXml(xml('4.9.136'), '4.9.135'), '4.9.136');
assert.equal(newerVersionFromUpdateXml(xml('4.9.135'), '4.9.135'), null);
assert.equal(newerVersionFromUpdateXml('<updatecheck status="noupdate"/>', '1.0'), null);
assert.equal(newerVersionFromUpdateXml('garbage', '1.0'), null);

assert.match(friendlyInstallError(new Error('net::ERR_INTERNET_DISCONNECTED')), /reach the Chrome Web Store/);
assert.match(friendlyInstallError(new Error('Extension not in the store (HTTP 404) — check the ID')), /not found/);
assert.match(friendlyInstallError(new Error('No manifest.json in the folder / archive')), /valid Chrome extension package/);
assert.match(friendlyInstallError(new Error('Response is not a CRX file (magic="<htm")')), /valid Chrome extension package/);
assert.match(friendlyInstallError(new Error('???')), /Couldn't install/);

console.log('extension-store.test.cjs OK');
