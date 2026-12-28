'use strict';

const assert = require('node:assert/strict');
const { refusal, isStore } = require('../electron/extensions/tab-debugger.cjs');
const { encode, decoder, defaultValue, NAME } = require('../electron/extensions/native-host.cjs');
const tabGroups = require('../electron/extensions/tab-groups.cjs');

const may = { mayUseCookies: false };
assert.equal(refusal('Runtime.evaluate', {}, may), '');
assert.equal(refusal('Target.setAutoAttach', { flatten: true }, may), '');
for (const method of [
  'Browser.getVersion',
  'Target.getTargets',
  'Target.attachToTarget',
  'Storage.getCookies',
  'SystemInfo.getInfo',
  'Network.getAllCookies',
  'Network.getCookies',
  'DOM.setFileInputFiles',
  'Page.setDownloadBehavior',
  'constructor',
]) {
  assert.notEqual(refusal(method, {}, may), '', method);
}
assert.equal(refusal('Network.getCookies', {}, { mayUseCookies: true }), '');
assert.notEqual(refusal('Page.navigate', { url: 'file:///etc/passwd' }, may), '');
assert.notEqual(refusal('Page.navigate', { url: 'chrome-extension://a/b' }, may), '');
assert.equal(refusal('Page.navigate', { url: 'https://a.pl/' }, may), '');
assert.equal(isStore('https://chromewebstore.google.com/detail/x'), true);
assert.equal(isStore('https://example.com/chromewebstore.google.com'), false);

const got = [];
const take = decoder((m) => got.push(m));
const wire = Buffer.concat([encode({ a: 'zażółć' }), encode([1])]);
for (const byte of wire) assert.equal(take(Buffer.from([byte])), true);
assert.deepEqual(got, [{ a: 'zażółć' }, [1]]);
assert.equal(decoder(() => {})(Buffer.from('GET / HTTP/1.1')), false);
assert.equal(
  defaultValue(
    '\r\nHKEY_CURRENT_USER\\X\r\n    (Domyślna)    REG_SZ    C:\\Users\\a b\\h.json\r\n\r\n',
  ),
  'C:\\Users\\a b\\h.json',
);
assert.equal(NAME.test('com.app.host_1'), true);
assert.equal(NAME.test('..\\x'), false);

const handlers = {};
const events = [];
const tabs = new Map([1, 2, 3].map((id) => [id, { id, emit: (e) => events.push([e, id]) }]));
const asked = [];
const groups = tabGroups.register({
  handle: (name, fn) => (handlers[name] = fn),
  store: { getTabById: (id) => tabs.get(id), getCurrentWindow: () => ({ id: 7 }) },
  tellWindow: (tab, action, value) => asked.push([tab.id, action, value]),
  each: (name, args) => events.push([name, args({}, () => true)?.[0].id]),
});
(async () => {
  const wait = handlers['tabs.group']({ extension: { id: 'x' } }, { tabIds: [1, 2] });
  const { key } = asked[0][2];
  groups.update('w', 7, [{ id: key, name: '', color: 'blue', tabs: [1] }]);
  groups.update('w', 7, [{ id: key, name: '', color: 'blue', tabs: [1, 2] }]);
  const id = await wait;
  assert.equal(groups.idOf(2), id);
  assert.equal(groups.idOf(3), -1);
  assert.equal(handlers['tabGroups.query']({}, { windowId: -2 }).length, 1);
  groups.release('x', 1);
  assert.notEqual(asked.at(-1)[1], 'ungroup', 'two tabs: the group stays');
  groups.update('w', 7, [{ id: key, name: '', color: 'blue', tabs: [1] }]);
  groups.release('other', 1);
  assert.notEqual(asked.at(-1)[1], 'ungroup');
  groups.release('x', 1);
  assert.equal(asked.at(-1)[1], 'ungroup');
  groups.update('w', 7, []);
  assert.equal(groups.idOf(1), -1);
  assert.ok(events.some(([name, g]) => name === 'tabGroups.onRemoved' && g === id));
  assert.throws(() => handlers['tabGroups.get']({}, id), /No group/);
  console.log('extension-drive.test.cjs OK');
})();
