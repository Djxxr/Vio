'use strict';

const assert = require('node:assert/strict');
const lp = require('../electron/windows/link-preview-guests.cjs');

lp.clear();

lp.expectAttach(1000);
assert.equal(lp.claimPending(10, 1100).ok, true);
assert.equal(lp.has(10), true);

// Only one claim per expectation, the next normal tab keeps history.
assert.equal(lp.claimPending(11, 1200).ok, false);
assert.equal(lp.has(11), false);

// Preview closed before its guest existed: the stale expectation must expire instead of turning a later
// normal tab into a "preview" (no history).
lp.expectAttach(2000);
assert.equal(lp.claimPending(12, 2000 + lp.PENDING_TTL_MS + 1).ok, false);
assert.equal(lp.has(12), false);

lp.unregister(10);
assert.equal(lp.has(10), false);

lp.clear();
console.log('link-preview-guests.test.cjs OK');
