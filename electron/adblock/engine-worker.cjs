'use strict';

// Reading the lists takes over a second of work. Here it does not stop the pages and the windows.
const fs = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');
const { FiltersEngine, parseFilters } = require('@ghostery/adblocker');
const { applyConditions } = require('./filter-conditions.cjs');

const lists = workerData.lists.map((file) => {
  try {
    return applyConditions(fs.readFileSync(file, 'utf8'));
  } catch {
    return '';
  }
});
const engine = FiltersEngine.parse(lists.join('\n'), { enableCompression: true });
const resources = fs.readFileSync(workerData.resources, 'utf8');
engine.updateResources(resources, String(resources.length));
const custom = parseFilters(workerData.rules.custom);
const allow = parseFilters(workerData.rules.allow.join('\n'));
engine.update({
  newNetworkFilters: [...custom.networkFilters, ...allow.networkFilters],
  newCosmeticFilters: custom.cosmeticFilters,
});
parentPort.postMessage(engine.serialize());
