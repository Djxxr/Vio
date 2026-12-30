import assert from 'node:assert/strict';

const { tilesOf, moveTile } = await import('../src/lib/shortcutTiles.ts');
const { normalizeHomeWidgets, widgetCells } = await import('../src/store/homeSlice.ts');

const s = (id, group) => ({
  id,
  label: id,
  url: `https://${id}.example/`,
  ...(group && { group }),
});
const list = [s('a'), s('b', 'G'), s('c'), s('d', 'G')];
const keys = (x) => tilesOf(x).map((t) => t.key);
const ids = (x) => x.map((t) => t.id).join('');

assert.deepEqual(keys(list), ['a', 'group:G', 'c']);
assert.equal(ids(tilesOf(list)[1].items), 'bd');
assert.equal(ids(moveTile(list, 'group:G', 'c')), 'acbd', 'a group moves whole');
assert.equal(ids(moveTile(list, 'c', 'a')), 'cabd');
assert.equal(moveTile(list, 'a', 'a'), list);
assert.equal(moveTile(list, 'a', 'gone'), list);

const widget = (box) =>
  normalizeHomeWidgets([
    { id: 'n', type: 'notes', size: 'M', anchor: 'center', x: 3, y: 9, box },
  ])[0];
assert.deepEqual(widgetCells(widget({ w: 60, h: 40 })), { w: 60, h: 40 });
assert.deepEqual(widget({ w: 1, h: 9999 }).box, { w: 24, h: 90 }, 'within the limits');
for (const bad of [undefined, null, {}, { w: '5', h: 3 }, { w: NaN, h: 3 }])
  assert.equal('box' in widget(bad), false);
console.log('shortcut-tiles.test.mjs OK');
