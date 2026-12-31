import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pieces, voiceFor } from '../src/features/reader/speech.ts';

const require = createRequire(import.meta.url);
const { article, image, mayBeArticle, picturesOf } = require('../electron/reader/reader.cjs');

// Only a voice of this computer may read: the others send the text to a server.
const voices = [
  { lang: 'pl-PL', localService: false, default: false, name: 'network' },
  { lang: 'en-US', localService: true, default: true, name: 'en' },
  { lang: 'pl_PL', localService: true, default: false, name: 'pl' },
  { lang: 'de-DE', localService: false, default: false, name: 'de network' },
];
assert.equal(voiceFor(voices, 'pl').name, 'pl');
assert.equal(voiceFor(voices, 'pl-PL').name, 'pl');
assert.equal(voiceFor(voices, 'en-GB').name, 'en');
assert.equal(voiceFor(voices, 'de'), null);
assert.equal(voiceFor([], 'pl'), null);

const long = `${'słowo '.repeat(60)}koniec, ${'inne '.repeat(50)}`;
const cut = pieces(long);
assert.equal(cut.map(([a, b]) => long.slice(a, b)).join(''), long, 'nothing is lost');
assert.ok(cut.every(([a, b]) => b - a <= 221 && b > a));
assert.deepEqual(pieces('Krótko.'), [[0, 7]]);

assert.equal(mayBeArticle('https://onet.pl/'), false);
assert.equal(mayBeArticle('https://onet.pl/?x=1'), false);
assert.equal(mayBeArticle('https://onet.pl/wiadomosci/a'), true);
assert.equal(mayBeArticle('file:///etc/passwd'), false);

// Pictures: only those of the article, only pictures, and through the session of the page.
const asked = [];
const wc = {
  getURL: () => 'https://gazeta.pl/a',
  executeJavaScriptInIsolatedWorld: async () => ({
    body: [{ t: 'p', c: ['x', { t: 'img', src: 'https://cdn.pl/a.png' }] }],
  }),
  session: 'the session of the page',
};
const get = async (ses, url, page) => {
  asked.push([ses, url, page]);
  const type = url.endsWith('.png') ? 'image/png' : 'text/html';
  return { whole: true, type, body: Buffer.from('x') };
};
assert.equal(await image(wc, 'https://cdn.pl/a.png', get), null, 'not before the article is open');
await article(wc);
assert.equal((await image(wc, 'https://cdn.pl/a.png', get)).type, 'image/png');
assert.equal(await image(wc, 'http://192.168.1.1/a.png', get), null);
assert.deepEqual(asked, [[wc.session, 'https://cdn.pl/a.png', 'https://gazeta.pl/a']]);
assert.deepEqual([...picturesOf([{ t: 'div', c: [{ t: 'img', src: 'a' }] }, 'b'])], ['a']);

console.log('reader.test.mjs: ok');
