import assert from 'node:assert/strict';

const { sideAppFrom } = await import('../src/lib/sideAppAddress.ts');

const as = (typed, name) => {
  const app = sideAppFrom(typed, name);
  return app && `${app.label} ${app.url}`;
};
assert.equal(as('web.whatsapp.com'), 'Whatsapp https://web.whatsapp.com/');
assert.equal(as(' https://www.messenger.com/t/1 '), 'Messenger https://www.messenger.com/t/1');
assert.equal(as('example.com', ' Praca '), 'Praca https://example.com/');
assert.equal(as('localhost:3000'), 'Localhost https://localhost:3000/');
assert.equal(as('http://localhost:3000'), 'Localhost http://localhost:3000/');
for (const bad of ['', 'praca', 'moja praca', 'javascript:alert(1)', 'file:///c:/x', 'data:text/html,x'])
  assert.equal(as(bad), null, bad);
console.log('side-app-address.test.mjs OK');
