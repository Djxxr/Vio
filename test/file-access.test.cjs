'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const files = require('../electron/security/file-access.cjs');

(async () => {
  const ses = {};
  const wc = { session: ses };
  const site = 'https://a.test';
  const dir = path.resolve('/x/work');
  const at = (...p) => ({ filePath: path.join(dir, ...p), isDirectory: false });

  assert.equal(await files.request(wc, site, async () => true), false, 'nothing to ask about');
  assert.equal(files.check(ses, site, at('a.txt')), false, 'not without a question');
  let names;
  assert.equal(await files.request(wc, site, async (n) => ((names = n), false)), false);
  assert.deepEqual(names, ['a.txt']);
  assert.equal(files.check(ses, site, at('a.txt')), false, 'refused');
  assert.equal(await files.request(wc, site, async () => true), true);
  assert.equal(files.check(ses, site, at('a.txt')), true);
  assert.equal(files.check(ses, site, at('b.txt')), false, 'only the file that was allowed');
  assert.equal(files.check(ses, 'https://b.test', at('a.txt')), false, 'only that site');
  assert.equal(files.check({}, site, at('a.txt')), false, 'only that profile');

  files.forget(wc, site);
  assert.equal(files.check(ses, site, at('a.txt')), false, 'only while the page is open');
  files.forget(wc, site);
  files.check(ses, site, { filePath: dir, isDirectory: true });
  await files.request(wc, site, async () => true);
  assert.equal(files.check(ses, site, at('deep', 'c.txt')), true, 'what is inside an allowed folder');
  assert.equal(files.check(ses, site, at('..', 'work2', 'c.txt')), false);
  assert.equal(files.check(ses, site, at('..', 'c.txt')), false);
  assert.equal(files.check(ses, site, {}), false);
  console.log('file-access: ok');
})();
