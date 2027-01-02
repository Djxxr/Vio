import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// "On the new tab only" the bookmarks bar floats over the start page and takes no row of the window, so the
// height of that row is zero. The bar once took its own height from there and was cut to a strip.
const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const rules = (css) =>
  [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({
    sel: sel.replace(/\s+/g, ' ').trim(),
    body,
  }));
const main = rules(read('styles.css'));
const slot = main.filter((r) => r.sel === '.app.bookmarks-bar-overlay .main > .bookmarks-bar-slot');
assert.ok(
  slot.some((r) => /--bookmarks-h:\s*[1-9]\d*px/.test(r.body)),
  'the floating bar has a height of its own',
);

// With the tabs on the side the window has one row less, so the page and the bar over it stand in the third.
const side = rules(read('styles/side-tabs.css'));
const rows = side
  .find((r) => /grid-template-rows/.test(r.body))
  .body.match(/grid-template-rows:([^;]+)/)[1];
const count = rows.trim().split(/\s+(?![^(]*\))/).length;
const row = side.find((r) => /bookmarks-bar-overlay/.test(r.sel) && /grid-row/.test(r.body));
assert.equal(Number(row?.body.match(/grid-row:\s*(\d+)/)[1]), count);
// The page beside them ends where the window does.
assert.ok(
  side.some(
    (r) => / \.stage$/.test(r.sel) && /width:\s*calc\(100% - [^;]*--side-tabs-w/.test(r.body),
  ),
);

console.log('bookmarks-bar-layout.test.mjs: ok');
