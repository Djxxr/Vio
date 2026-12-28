/**
 * "Save this password?": only after a login that worked, and it stays through the page change.
 * Run: npx tsx test/save-offer.test.mjs
 */
import assert from 'node:assert/strict';

const { offerAfterNavigation, createLoginWatch, createUsernameSteps } = await import(
  '../src/lib/saveOffer.ts'
);

const offer = { at: 1_000_000, tabId: 't1', token: 'a', origin: 'https://bank.pl' };
assert.equal(offerAfterNavigation(offer, offer.at + 300), offer, 'the page after login');
assert.equal(offerAfterNavigation(offer, offer.at + 40_000), offer, 'a one-time code in between');
assert.equal(offerAfterNavigation(offer, offer.at + 60_000), null, 'browsing on without an answer');
assert.equal(offerAfterNavigation(null), null);

const shown = [];
const dropped = [];
const watch = createLoginWatch(
  (o) => shown.push([o.token, o.at]),
  (token) => dropped.push(token),
);
watch.sent(offer);
assert.deepEqual(shown, [], 'not before the result');
watch.result('t2', true);
assert.deepEqual(shown, [], 'another tab changes nothing');
watch.result('t1', false, offer.at + 900);
assert.deepEqual([shown, dropped], [[], ['a']], 'wrong password: no question, password forgotten');
watch.sent({ ...offer, token: 'b' });
watch.sent({ ...offer, token: 'c' });
assert.deepEqual(dropped, ['a', 'b'], 'second try replaces the first');
watch.result('t1', true, offer.at + 1_000);
watch.result('t1', true, offer.at + 2_000);
assert.deepEqual(shown, [['c', offer.at + 1_000]], 'asked once');
watch.sent({ ...offer, token: 'd' });
watch.result('t1', true, offer.at + 100_000);
assert.equal(dropped.at(-1), 'd', 'too late to be about that login');

const steps = createUsernameSteps();
steps.note('t1', 'jan@poczta.pl', 'login.bank.pl', 0);
assert.equal(steps.find('t1', 'haslo.bank.pl', 1000), 'jan@poczta.pl');
assert.equal(steps.find('t2', 'login.bank.pl', 1000), '');
assert.equal(steps.find('t1', 'inny.pl', 1000), '');
assert.equal(steps.find('t1', 'login.bank.pl', 11 * 60_000), '');
console.log('save-offer.test.mjs OK');
