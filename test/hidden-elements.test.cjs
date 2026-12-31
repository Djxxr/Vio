'use strict';

// Hidden elements: kept for ordinary windows only, never mixed between sessions, and a saved name can never
// become anything but the name of an element.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHiddenElements, hostOf } = require('../electron/hide/hidden-elements.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-hide-'));
const file = path.join(dir, 'hidden.json');
const create = () =>
  createHiddenElements({ file, write: fs.writeFileSync, keeps: (ses) => ses.kept === true });
const main = { kept: true };
const priv = {};
const tor = {};
const page = (session, url) => ({ session, getURL: () => url, on() {} });

const hidden = create();
hidden.watch(page(tor, 'https://a.pl/'), { tor: true });
assert.equal(hostOf('https://www.a.pl/x'), 'a.pl');
assert.equal(hostOf('file:///etc/passwd'), '');

assert.equal(hidden.add(main, 'https://www.a.pl/1', { selector: '#ad', label: 'Reklama' }), true);
assert.equal(hidden.add(priv, 'https://a.pl/', { selector: '.secret' }), true);
assert.equal(hidden.add(tor, 'https://a.pl/', { selector: '.onion' }), true);
for (const selector of [
  'a{} body',
  'a}html{display:none',
  '@import "x"',
  '',
  'x'.repeat(700),
  '</style>',
  null,
])
  assert.equal(
    hidden.add(main, 'https://a.pl/', { selector }),
    false,
    String(selector).slice(0, 20),
  );

const names = (ses, url = 'https://a.pl/2') => hidden.list(ses, url).map((x) => x.selector);
assert.deepEqual(names(main), ['#ad']);
assert.deepEqual(names(priv), ['#ad', '.secret']);
assert.deepEqual(names(tor), ['.onion'], 'Tor does not show what is saved');
assert.deepEqual(names(main, 'https://b.pl/'), []);
const disk = fs.readFileSync(file, 'utf8');
assert.ok(disk.includes('#ad') && !/secret|onion/.test(disk));

assert.deepEqual(
  create()
    .list(main, 'https://a.pl/')
    .map((x) => x.label),
  ['Reklama'],
);
assert.equal(hidden.cssOf([{ selector: '#ad' }]), '#ad{display:none!important}');
assert.match(
  hidden.cssOf([{ selector: '#w', unlock: true }]),
  /html,body\{overflow:auto!important\}/,
);
assert.equal(hidden.cssOf([]), '');

hidden.remove(main, 'https://a.pl/', '#ad');
assert.deepEqual(names(main), []);
assert.equal(fs.readFileSync(file, 'utf8'), '{}');
hidden.remove(priv, 'https://a.pl/');
assert.deepEqual(names(priv), []);

fs.writeFileSync(file, '{"a.pl":[{"selector":"p{}"},{"selector":"#ok"}],"b.pl":7}');
assert.deepEqual(
  create()
    .list(main, 'https://a.pl/')
    .map((x) => x.selector),
  ['#ok'],
);
fs.writeFileSync(file, 'damaged');
assert.deepEqual(create().list(main, 'https://a.pl/'), []);
fs.rmSync(dir, { recursive: true, force: true });
console.log('hidden-elements.test.cjs: ok');
