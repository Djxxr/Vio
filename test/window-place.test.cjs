'use strict';

const assert = require('node:assert/strict');
const { reachable } = require('../electron/windows/window-place.cjs');

const laptop = { x: 0, y: 0, width: 1536, height: 824 };
const right = { x: 1536, y: 0, width: 2560, height: 1400 };
const left = { x: -1920, y: -200, width: 1920, height: 1040 };
const at = (x, y, width = 1200, height = 700) => ({ x, y, width, height });

assert.deepEqual(reachable(at(100, 50), [laptop]), at(100, 50));
assert.deepEqual(
  reachable(at(-8, -8), [laptop]),
  at(-8, -8),
  'windows of Windows stick out a little',
);
assert.deepEqual(reachable(at(1700, 80, 2000, 1200), [laptop, right]), at(1700, 80, 2000, 1200));
assert.deepEqual(
  reachable(at(-1800, -100), [laptop, left]),
  at(-1800, -100),
  'a screen on the left',
);
assert.deepEqual(
  reachable(at(1700, 80, 2000, 1200), [laptop]),
  { width: 1536, height: 824 },
  'unplugged',
);
assert.deepEqual(reachable(at(-1800, -100), [laptop]), { width: 1200, height: 700 });
assert.deepEqual(
  reachable(at(100, 900), [laptop]),
  { width: 1200, height: 700 },
  'below the screen',
);
assert.deepEqual(
  reachable(at(100, -300), [laptop]),
  { width: 1200, height: 700 },
  'the bar is too high',
);
assert.deepEqual(reachable(at(undefined, undefined), [laptop]), { width: 1200, height: 700 });
console.log('window-place.test.cjs OK');
