'use strict';

// What is typed in the address bar: asked for by the right session, and never kept on the disk.
const assert = require('node:assert/strict');
const { searchSuggest } = require('../electron/data/search-suggest.cjs');

const asked = [];
const make = (name) => ({
  fetch: async (url, init) => {
    asked.push([name, init]);
    return new Response(JSON.stringify([{ phrase: 'kot w butach' }, { phrase: 'kotek' }]));
  },
});
const parts = { 'private-1': make('private') };
const session = { defaultSession: make('default'), fromPartition: (p) => parts[p] };

(async () => {
  const ordinary = { mode: 'normal', partition: null };
  assert.deepEqual(await searchSuggest('kot', ordinary, session), ['kot w butach', 'kotek']);
  await searchSuggest('kot', { mode: 'private', partition: 'private-1' }, session);
  assert.deepEqual(await searchSuggest('kot', { mode: 'tor', partition: null }, session), []);
  assert.deepEqual(
    asked.map(([name]) => name),
    ['default', 'private'],
  );
  for (const [, init] of asked) assert.deepEqual(init, { cache: 'no-store', credentials: 'omit' });
  console.log('search-suggest.test.cjs: ok');
})();
