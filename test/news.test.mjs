import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const src = fs
  .readFileSync('src/features/news/notes.ts', 'utf8')
  .replace(/^import changelog.*$/m, "const changelog = '';");
const js = ts.transpileModule(src, { compilerOptions: { module: 99, target: 99 } }).outputText;
const { releases } = await import(`data:text/javascript,${encodeURIComponent(js)}`);

const md = fs.readFileSync('CHANGELOG.md', 'utf8');
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
for (const l of ['pl', 'en']) assert.equal(releases(version, '', l, md)[0]?.version, version);
const two = releases('0.4.1', '0.3.9', 'pl', md);
assert.deepEqual(
  two.map((r) => r.version),
  ['0.4.1', '0.4.0'],
);
assert.equal(two[1].notes[0].title, 'Dwie strony obok siebie');
assert.ok(releases('0.4.1', '0.1.0', 'en', md).length <= 5);
assert.deepEqual(releases('9.9.9', '9.9.9', 'pl', md), []);
console.log('news.test.mjs OK');
