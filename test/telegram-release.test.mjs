import assert from 'node:assert/strict';
import {
  buildMessage,
  parseTopicLink,
  polishNotes,
  neverConnected,
} from '../scripts/telegram-release.mjs';

assert.deepEqual(parseTopicLink('https://t.me/c/1234567890/45/678'), {
  chat: '-1001234567890',
  thread: 45,
});
assert.deepEqual(parseTopicLink('https://t.me/c/1234567890/45'), {
  chat: '-1001234567890',
  thread: 45,
});
assert.deepEqual(parseTopicLink('https://t.me/viogrupa/45/678'), { chat: '@viogrupa', thread: 45 });
assert.deepEqual(parseTopicLink('https://t.me/c/1234567890/1/678'), {
  chat: '-1001234567890',
  thread: undefined,
});
assert.equal(parseTopicLink('https://example.com/c/1/2'), null);

const log =
  '# x\n\n## 1.1.0\n\n### PL\n\n- Nowe <b>\n- Drugie\n\n### EN\n\n- New\n\n## 1.0.0\n\n### PL\n\n- Stare\n';
assert.deepEqual(polishNotes(log, '1.1.0'), ['Nowe <b>', 'Drugie']);
assert.deepEqual(polishNotes(log, '1.0.0'), ['Stare']);
assert.deepEqual(polishNotes(log, '9.9.9'), []);
const msg = buildMessage('1.1.0', polishNotes(log, '1.1.0'));
assert.match(msg, /^<b>Vio 1\.1\.0<\/b>/);
assert.match(msg, /• Nowe &lt;b&gt;/);
assert.match(msg, /releases\/tag\/v1\.1\.0/);
const failed = (cause) => neverConnected(Object.assign(new TypeError('fetch failed'), { cause }));
assert.ok(failed({ code: 'ETIMEDOUT', syscall: 'connect' }));
assert.ok(failed({ errors: [{ syscall: 'connect' }, { syscall: 'connect' }] }));
assert.ok(!failed({ code: 'UND_ERR_SOCKET' }), 'the message may have arrived');
assert.ok(!failed(undefined));
console.log('telegram-release.test.mjs OK');
