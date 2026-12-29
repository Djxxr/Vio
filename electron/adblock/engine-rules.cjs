'use strict';

const NAMES = [
  'importants',
  'redirects',
  'removeparams',
  'filters',
  'exceptions',
  'csp',
  'hideExceptions',
  'cosmetics',
  'htmlFilters',
];

function bucketsFor(engine, change) {
  const used = new Set();
  const spy = { config: engine.config };
  for (const name of NAMES) spy[name] = { update: (list) => list.length && used.add(name) };
  engine.update.call(spy, change);
  return used;
}

// The library builds every set of filters anew on each change, half a second in which no page gets an
// answer. Only the sets that these rules belong to are built here.
function changeRules(engine, added, removed) {
  const used = new Set([
    ...bucketsFor(engine, {
      newNetworkFilters: added.networkFilters,
      newCosmeticFilters: added.cosmeticFilters,
    }),
    ...bucketsFor(engine, {
      newNetworkFilters: removed.networkFilters,
      newCosmeticFilters: removed.cosmeticFilters,
    }),
  ]);
  const part = Object.create(engine);
  for (const name of NAMES) if (!used.has(name)) part[name] = { update() {} };
  const ids = (filters) => filters.map((f) => f.getId());
  engine.update.call(part, {
    newNetworkFilters: added.networkFilters,
    newCosmeticFilters: added.cosmeticFilters,
    removedNetworkFilters: ids(removed.networkFilters),
    removedCosmeticFilters: ids(removed.cosmeticFilters),
  });
}

module.exports = { changeRules };
