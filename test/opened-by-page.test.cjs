'use strict';

// A tab opened by a page carries the data of the form and only the cookies that another site may use.
const assert = require('node:assert/strict');
const {
  createOpeners,
  headersFrom,
  withoutCookies,
} = require('../electron/privacy/opened-by-page.cjs');

let time = 0;
const openers = createOpeners({ now: () => time });
const main = (url, more) => ({ id: 1, resourceType: 'mainFrame', method: 'GET', url, ...more });
const opener = 'https://evil.pl/a';

openers.note({ url: 'http://sklepik.pl/x?utm_source=1', opener, referrer: 'https://evil.pl/' });
assert.equal(openers.senderOf(main('https://other.pl/x')), null);
assert.equal(openers.senderOf(main('https://sklepik.pl/x', { resourceType: 'image' })), null);
assert.equal(
  openers.senderOf(main('https://sklepik.pl/x')).opener,
  opener,
  'also after a change of the address',
);
assert.equal(
  openers.senderOf(main('https://sklepik.pl/moved')).opener,
  opener,
  'the same request, moved on',
);
assert.equal(
  openers.senderOf(main('https://sklepik.pl/x', { id: 2 })),
  null,
  'only the first request',
);

const raw = { type: 'rawData', bytes: Buffer.from('a=1') };
openers.note({
  url: 'https://sklepik.pl/pay',
  opener,
  post: { data: [raw], contentType: 'multipart/form-data', boundary: 'B' },
});
const form = openers.takePost(main('https://sklepik.pl/pay', { id: 3 }));
assert.deepEqual(form.postData, [raw]);
assert.equal(form.extraHeaders, 'Content-Type: multipart/form-data; boundary=B');
assert.equal(openers.takePost(main('https://sklepik.pl/pay', { id: 4 })), null, 'sent once');
assert.ok(openers.senderOf(main('https://sklepik.pl/pay', { id: 4, method: 'POST' })));

openers.note({
  url: 'https://sklepik.pl/up',
  opener,
  post: { data: [{ type: 'file', filePath: '/etc/passwd' }] },
});
assert.equal(
  openers.takePost(main('https://sklepik.pl/up', { id: 5 })),
  null,
  'no files named by a page',
);

openers.note({ url: 'https://late.pl/', opener });
time += 60_000;
assert.equal(openers.senderOf(main('https://late.pl/', { id: 6 })), null);

assert.equal(withoutCookies('a=1; b=2=x; c=3', new Set(['b'])), 'a=1; c=3');

const ses = {
  cookies: {
    get: async () => [
      { name: 's', sameSite: 'strict' },
      { name: 'l', sameSite: 'lax' },
      { name: 'u', sameSite: 'unspecified' },
      { name: 'n', sameSite: 'no_restriction' },
    ],
  },
};
const request = (method, url = 'https://sklepik.pl/x') => ({
  url,
  method,
  requestHeaders: { Cookie: 's=1; l=1; u=1; n=1', 'Sec-Fetch-Site': 'none' },
});
(async () => {
  let h = await headersFrom({ opener, referrer: 'https://evil.pl/' }, request('GET'), ses);
  assert.equal(h.Cookie, 'l=1; u=1; n=1');
  assert.equal(h['Sec-Fetch-Site'], 'cross-site');
  assert.equal(h.Referer, 'https://evil.pl/');
  h = await headersFrom({ opener }, request('POST'), ses);
  assert.equal(h.Cookie, 'n=1');
  h = await headersFrom({ opener: 'https://www.sklepik.pl/' }, request('POST'), ses);
  assert.equal(h.Cookie, 's=1; l=1; u=1; n=1', 'the same site keeps its cookies');
  assert.equal(h['Sec-Fetch-Site'], 'same-site');
  console.log('opened-by-page.test.cjs: ok');
})();
