import assert from 'node:assert/strict';
import { canTranslate, translatedUrl } from '../src/lib/translatePage.ts';

for (const url of ['https://example.com/a?b=1', 'http://news.pl/'])
  assert.equal(canTranslate(url), true, url);
for (const url of [
  '',
  'about:blank',
  'file:///home/x.html',
  'http://localhost:3000/',
  'http://192.168.0.1/',
  'http://[::1]/',
  'https://example-com.translate.goog/a',
])
  assert.equal(canTranslate(url), false, url);
assert.equal(
  translatedUrl('https://a.pl/?x=1&y=2', 'pl'),
  'https://translate.google.com/translate?sl=auto&tl=pl&u=https%3A%2F%2Fa.pl%2F%3Fx%3D1%26y%3D2',
);
console.log('translate-page.test.mjs OK');
