'use strict';

// The filters remember what they already worked out. What they remember must stay right and small.
const assert = require('node:assert/strict');
const { hostOf, siteOf, remember } = require('../electron/lib/site.cjs');

let asked = 0;
const twice = remember((key) => {
  asked += 1;
  return key + key;
}, 3);
assert.equal(twice('a'), 'aa');
assert.equal(twice('a'), 'aa');
assert.equal(asked, 1, 'the second answer comes from memory');
for (const key of ['b', 'c', 'd', 'a']) assert.equal(twice(key), key + key);
assert.ok(asked <= 5, 'a full memory is emptied, not trusted for ever');
const long = 'x'.repeat(5000);
asked = 0;
twice(long);
twice(long);
assert.equal(asked, 2, 'long addresses are not kept');

for (let i = 0; i < 2; i++) {
  assert.equal(hostOf('https://A.Example.com/x'), 'a.example.com');
  assert.equal(hostOf('a.example.com'), 'a.example.com');
  assert.equal(hostOf('not a url at all'), '');
  assert.equal(siteOf('https://www.sklep.com.pl/a'), 'sklep.com.pl');
  assert.equal(siteOf('https://jan.github.io/'), 'jan.github.io');
  assert.equal(siteOf('http://192.168.0.1/'), '192.168.0.1');
  assert.equal(siteOf(''), '');
}

console.log('filter-speed.test.cjs: ok');
