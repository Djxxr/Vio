import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CHROME_SHORTCUTS, matchChromeShortcut } from '../src/lib/shortcutsRegistry.ts';

const Module = createRequire(import.meta.url)('node:module');
const load = Module._load;
let template;
let focused = null;
Module._load = function patched(id, ...rest) {
  if (id !== 'electron') return load.call(this, id, ...rest);
  return {
    Menu: { buildFromTemplate: (t) => (template = t), setApplicationMenu() {} },
    webContents: { getFocusedWebContents: () => focused },
  };
};
const keys = createRequire(import.meta.url)('../electron/windows/page-first-keys.cjs');

const press = (key, shift = false) => ({ key, ctrl: true, meta: false, alt: false, shift });
assert.ok(keys.isPageFirst(press('s')));
assert.ok(keys.isPageFirst(press('B', true)));
assert.ok(!keys.isPageFirst(press('b')), 'bold text stays with the page');
assert.ok(!keys.isPageFirst(press('S', true)));
assert.ok(!keys.isPageFirst({ ...press('s'), alt: true }), 'AltGr writes a letter');
// A page must not be able to keep these from the person.
for (const key of ['t', 'n', 'w', 'l', 'Tab', '1']) assert.ok(!keys.isPageFirst(press(key)), key);

keys.install();
const items = template.find((m) => m.label === 'Page').submenu;
items.forEach((item) => item.click());
const page = {};
const got = [];
keys.attach(page, (payload) => got.push(payload));
focused = page;
items.forEach((item) => item.click());
assert.equal(got.length, items.length, 'only for a page that has the focus');
for (const payload of got) assert.ok(matchChromeShortcut(payload), payload.key);
// Every shortcut that is said to work over a page does.
const { isGuestChromeShortcut } = createRequire(import.meta.url)(
  '../electron/windows/shortcuts-guest.cjs',
);
const NAMES = {
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  Del: 'Delete',
  Esc: 'Escape',
  PgDn: 'PageDown',
  PgUp: 'PageUp',
};
for (const { accelerator, guest, id } of CHROME_SHORTCUTS) {
  if (!guest) continue;
  const parts = accelerator.replace(/\+\+$/, '+plus').split('+');
  const last = parts.pop();
  const input = {
    key: last === 'plus' ? '+' : NAMES[last] || last,
    ctrl: parts.includes('Ctrl'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    meta: false,
  };
  assert.ok(matchChromeShortcut(input), `${id} is known to Vio`);
  assert.ok(isGuestChromeShortcut(input) || keys.isPageFirst(input), `${id} works over a page`);
}
const { actionFor } = createRequire(import.meta.url)('../electron/windows/popup-keys.cjs');
assert.equal(actionFor(press('w')), 'close');
assert.equal(actionFor(press('T')), undefined, 'a new tab belongs to the big window');
assert.equal(actionFor(press('n', true)), undefined);
assert.equal(actionFor({ ...press('ArrowLeft'), ctrl: false, alt: true }), 'back');
assert.equal(actionFor({ ...press('w'), ctrl: false }), undefined, 'typing');
for (const [key] of ['c', 'v', 'x', 'a', 'z']) assert.equal(actionFor(press(key)), undefined);
console.log('page-first-keys.test.mjs OK');
