/**
 * Small text must stay readable in every theme.
 * Run: npx tsx test/themes.test.mjs
 */
import assert from 'node:assert/strict';

const { THEMES, ACCENT_SWATCHES } = await import('../src/store/constants.ts');
const { contrast, textOn } = await import('../src/lib/color.ts');
const { sentenceCase } = await import('../src/lib/dates.ts');

assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
for (const [id, t] of Object.entries(THEMES)) {
  for (const surface of [t.bg, t.elev]) {
    assert.ok(contrast(t.fg3, surface) >= 4.5, `${id}: hints on ${surface}`);
    assert.ok(contrast(t.fg2, surface) >= 6, `${id}: secondary text on ${surface}`);
  }
}
for (const accent of [...Object.values(THEMES), ...ACCENT_SWATCHES].map((x) => x.accent ?? x.value)) {
  assert.ok(contrast(textOn(accent), accent) >= 4.3, `button text on ${accent}`);
}
assert.equal(sentenceCase('środa, 23 grudnia'), 'Środa, 23 grudnia');
console.log('themes.test.mjs OK');
