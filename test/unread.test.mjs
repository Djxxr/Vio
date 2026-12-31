import assert from 'node:assert/strict';

const { unreadIn, badgeText } = await import('../src/lib/unread.ts');

for (const [title, count] of [
  ['(1) Messenger', 1],
  ['\u200e(3) WhatsApp', 3],
  ['(20+) Facebook', 20],
  ['Odebrane (12) - ja@example.com - Gmail', 12],
  ['3 new messages', 3],
  ['2 powiadomienia', 2],
  ['Messenger', 0],
  ['Anna wysłała wiadomość', 0],
  ['2026 plan', 0],
  ['', 0],
])
  assert.equal(unreadIn(title), count, title);
assert.equal(badgeText(7), '7');
assert.equal(badgeText(140), '99+');
console.log('unread.test.mjs OK');
