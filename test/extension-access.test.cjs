'use strict';

const assert = require('node:assert/strict');
const {
  covers,
  isBroad,
  matchesUrl,
  siteOf,
} = require('../electron/extensions/match-patterns.cjs');
const { effectiveManifest } = require('../electron/extensions/site-access.cjs');
const { newInUpdate } = require('../electron/extensions/extension-permissions.cjs');
const shortcuts = require('../electron/extensions/shortcuts.cjs');
const { runsOn } = require('../electron/extensions/user-scripts.cjs');

assert.equal(matchesUrl('*://*.a.pl/*', 'https://www.a.pl/x?y=1'), true);
assert.equal(matchesUrl('*://*.a.pl/*', 'https://a.pl/'), true);
assert.equal(matchesUrl('*://*.a.pl/*', 'https://bada.pl/'), false);
assert.equal(matchesUrl('*://*.a.pl/*', 'https://evil.pl/?a.pl/'), false);
assert.equal(matchesUrl('https://a.pl/x/*', 'https://a.pl/y'), false);
assert.equal(matchesUrl('http://localhost:80/*', 'http://localhost:81/'), false);
assert.equal(matchesUrl('<all_urls>', 'chrome-extension://abc/x'), false);
assert.equal(covers('<all_urls>', 'https://a.pl/*'), true);
assert.equal(covers('https://*/*', '*://a.pl/*'), false);
assert.equal(covers('*://*.a.pl/*', 'https://b.a.pl/x'), true);
assert.equal(covers('https://b.a.pl/*', '*://*.a.pl/*'), false);
assert.equal(isBroad('https://*/*'), true);
assert.equal(isBroad('https://*.a.pl/*'), false);
assert.equal(siteOf('https://www.a.pl/x'), 'a.pl');
assert.equal(siteOf('a.pl:8080'), 'a.pl');
assert.equal(siteOf('*.a.pl'), null);
assert.equal(siteOf('javascript:alert(1)'), null);

const raw = {
  manifest_version: 3,
  permissions: ['storage'],
  optional_permissions: ['history'],
  host_permissions: ['<all_urls>', 'https://api.x.com/*'],
  content_scripts: [
    { matches: ['http://*/*', 'https://*/*'], js: ['a.js'] },
    { matches: ['https://*/watch*'], js: ['b.js'] },
  ],
};
const cut = effectiveManifest(raw, { sites: ['a.pl'] });
assert.deepEqual(cut.host_permissions, ['*://*.a.pl/*', 'https://api.x.com/*']);
assert.deepEqual(cut.content_scripts[0].matches, ['http://*.a.pl/*', 'https://*.a.pl/*']);
assert.deepEqual(cut.content_scripts[1].matches, ['https://*.a.pl/watch*']);
const none = effectiveManifest(raw, { sites: [] });
assert.deepEqual(none.host_permissions, ['https://api.x.com/*']);
assert.deepEqual(none.content_scripts, []);
assert.deepEqual(effectiveManifest(raw, {}), raw);
const granted = effectiveManifest(raw, { granted: ['history', 'debugger', 'https://z.pl/*'] });
assert.deepEqual(granted.permissions, ['storage', 'history'], 'only what the manifest declares');
assert.deepEqual(granted.optional_permissions, []);
assert.deepEqual(granted.host_permissions, raw.host_permissions);

assert.deepEqual(newInUpdate(raw, { ...raw, permissions: ['storage', 'alarms', 'history'] }), [
  'history',
]);
assert.deepEqual(newInUpdate(raw, { ...raw, permissions: ['history'] }, ['history']), []);
assert.deepEqual(
  newInUpdate({ host_permissions: ['https://a.pl/*'], manifest_version: 3 }, raw).length,
  5,
);

const key = (code, mods = {}) => shortcuts.fromInput({ code, ...mods });
assert.equal(key('KeyY', { control: true, shift: true }), 'Ctrl+Shift+Y');
assert.equal(key('KeyY'), null);
assert.equal(key('KeyA', { control: true, alt: true }), null, 'right Alt types letters');
assert.equal(shortcuts.normalize('shift+ctrl+y'), 'Ctrl+Shift+Y');
assert.equal(shortcuts.isTaken('Ctrl+T'), true);
assert.equal(shortcuts.isTaken('Alt+Left'), true);
assert.equal(shortcuts.isTaken('Alt+Shift+D'), false);
const command = (keys) => ({ commands: { go: { suggested_key: { default: keys } } } });
const rows = shortcuts.assign([
  { id: 'a', manifest: command('Ctrl+T') },
  { id: 'b', manifest: command('Alt+Shift+D') },
  { id: 'c', manifest: command('Alt+Shift+D') },
  { id: 'd', manifest: command('Alt+Shift+D'), chosen: { go: '' } },
]);
assert.deepEqual(
  rows.map((r) => r.shortcut),
  ['', 'Alt+Shift+D', '', ''],
);

assert.equal(
  runsOn({ matches: ['*://*/*'], excludeMatches: ['*://a.pl/*'] }, 'https://a.pl/'),
  false,
);
assert.equal(runsOn({ includeGlobs: ['*a.pl/?'] }, 'https://a.pl/x'), true);
assert.equal(runsOn({ matches: ['*://*/*'], excludeGlobs: ['*x*'] }, 'https://a.pl/x'), false);

const { redirectOf } = require('../electron/extensions/page-rules.cjs');
const rule = {
  action: { type: 'redirect', redirect: { regexSubstitution: 'https://x.net/i#url=\\0' } },
  condition: {
    regexFilter: '^https?://greasyfork\\.org/.*\\.user\\.js(?:$|\\?)',
    requestDomains: ['greasyfork.org'],
    resourceTypes: ['main_frame'],
  },
};
const script = 'https://update.greasyfork.org/x';
assert.equal(redirectOf(rule, script, 'id'), null);
assert.equal(
  redirectOf(rule, 'https://greasyfork.org/a.user.js', 'id'),
  'https://x.net/i#url=https://greasyfork.org/a.user.js',
);
const bad = { ...rule, action: { type: 'redirect', redirect: { url: 'file:///etc/passwd' } } };
assert.equal(redirectOf(bad, 'https://greasyfork.org/a.user.js', 'id'), null);

console.log('extension-access.test.cjs OK');
process.exit(0);
