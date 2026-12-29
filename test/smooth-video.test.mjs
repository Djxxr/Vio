// What made films stutter must not come back: CSS effects over the page and a page squeezed on its way
// to full screen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const glow = read('src/lib/cinemaGlow.ts');
for (const slow of [/mixBlendMode/, /maskImage/, /clipPath/, /filter:/])
  assert.ok(!slow.test(glow), `the glow composes the whole page anew: ${slow}`);
assert.match(glow, /failIfMajorPerformanceCaveat: true/);

assert.match(glow, /requestVideoFrameCallback/, 'the light goes with the frames of the film');

assert.match(
  read('electron/system/films-preload.cjs'),
  /youtube\\\.com\$\/\.test\(location\.hostname\)/,
  'AV1 is hidden on YouTube only',
);
const perf = read('electron/system/perf.cjs');
assert.deepEqual(
  [...new Set(perf.match(/fromPartition\([^)]*\)/g))],
  ["fromPartition('persist:main')"],
  'Tor and private tabs learn nothing about the graphics card',
);

assert.match(
  read('src/styles.css'),
  /\.app\.html-fullscreen \.main \{\s*grid-template-rows: minmax\(0, 1fr\);/,
  'in full screen the page needs a row of its own',
);

const adblock = read('electron/adblock/adblock-plus.cjs');
assert.match(
  adblock,
  /onIsMutationObserverEnabled = async \(\) => false/,
  'the slow monitor stays off',
);
assert.match(adblock, /watch: !isYouTubeHost\(hostname\)/, 'nothing to look for on YouTube');
assert.match(adblock, /\[\.\.\.new Set\(r\.scripts\)\]/, 'each script once');

console.log('smooth-video: ok');
