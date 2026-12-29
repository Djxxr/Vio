'use strict';

const assert = require('node:assert/strict');
const { FiltersEngine, parseFilters } = require('@ghostery/adblocker');
const { changeRules } = require('../electron/adblock/engine-rules.cjs');

// Changing the user's rules has to leave the same filters as the full rebuild of the library.
const LISTS = '||ads.example^\n||cdn.example/ad.js$script\n@@||ok.example^\nnews.example##.ad\n##.banner\n';
const NONE = parseFilters('');
const content = (engine) => {
  const { networkFilters, cosmeticFilters } = engine.getFilters();
  return [networkFilters, cosmeticFilters].map((list) => list.map((f) => f.getId()).sort());
};

for (const rules of [
  '@@||a.example^',
  '||b.example^',
  'c.example##.x',
  '||d.example^$important',
  '||e.example^$csp=script-src none',
  '@@||a.example^\n||b.example^\nc.example##.x\nc.example#@#.banner\n@@||f.example^$generichide',
]) {
  const added = parseFilters(rules);
  const engine = FiltersEngine.parse(LISTS, { enableCompression: true });
  const before = content(engine);
  const full = FiltersEngine.parse(LISTS, { enableCompression: true });
  full.update({
    newNetworkFilters: added.networkFilters,
    newCosmeticFilters: added.cosmeticFilters,
  });
  changeRules(engine, added, NONE);
  assert.deepEqual(content(engine), content(full), rules);
  assert.notDeepEqual(content(engine), before, rules);
  changeRules(engine, NONE, added);
  assert.deepEqual(content(engine), before, `removed: ${rules}`);
}
console.log('engine-rules.test.cjs OK');
