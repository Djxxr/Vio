/**
 * Settings open as a tab and never replace a loaded page; a Tor window keeps them apart.
 * Run: npx tsx test/settings-tab.test.mjs
 */
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { HOME_URL, SETTINGS_URL, useStore } = await import('../src/store/index.ts');

const st = () => useStore.getState();
const reset = (tab) =>
  useStore.setState({ tabs: [{ id: 'a', title: 'A', pinned: false, ...tab }], activeId: 'a', view: 'browser' });
const urls = () => st().tabs.map((t) => t.url);

// On the start page they take its place…
reset({ url: HOME_URL });
st().setSettingsTab('look');
assert.deepEqual(urls(), [SETTINGS_URL]);
assert.equal(st().settingsTab, 'look');
assert.equal(st().view, 'browser');

// …next to a website they get a tab of their own, and only one.
reset({ url: 'https://example.com/' });
st().setSettingsTab('general');
assert.deepEqual(urls(), ['https://example.com/', SETTINGS_URL]);
assert.notEqual(st().tabs.find((t) => t.id === st().activeId).title, '…');
st().setActive('a');
st().setSettingsTab('privacy');
assert.equal(urls().length, 2);
assert.equal(st().tabs.find((t) => t.id === st().activeId).url, SETTINGS_URL);

// Tor: no ordinary page is opened inside a Tor tab.
reset({ url: 'http://example.onion/', mode: 'tor', partition: 'tor-x' });
st().setSettingsTab('general');
assert.deepEqual(urls(), ['http://example.onion/']);
assert.equal(st().view, 'settings');

console.log('settings-tab tests: OK');
