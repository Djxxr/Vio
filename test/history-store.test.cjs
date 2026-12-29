'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const history = require('../electron/data/history.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-history-'));
history._setRootForTests(dir);
const file = path.join(dir, 'visits.jsonl');
const written = () => fs.statSync(file).mtimeMs + fs.readFileSync(file, 'utf8');

history.recordVisit({ url: 'https://www.sklep.pl/buty', title: 'Buty' });
history.flushSync();
const first = written();

// The same title again (pages repeat it many times) must not write the file.
history.recordVisit({ url: 'https://www.sklep.pl/buty', title: 'Buty', soft: true });
fs.rmSync(file);
history.flushSync();
assert.equal(fs.existsSync(file), false);

history.recordVisit({ url: 'https://www.sklep.pl/buty', title: 'Nowe buty', soft: true });
history.flushSync();
assert.notEqual(written(), first);

const urls = (q) => history.suggest(q).groups.flatMap((g) => g.items.map((i) => i.url));
assert.deepEqual(urls('nowe'), ['https://www.sklep.pl/buty']);
assert.deepEqual(urls('buty'), ['https://www.sklep.pl/buty']);
assert.equal(history.suggest('skl').completion.fill, 'sklep.pl');

history.recordVisit({ url: 'https://jan:sekret@poczta.pl/', title: 'Poczta' });
history.flushSync();
assert.ok(!/sekret|jan:/.test(fs.readFileSync(file, 'utf8')), 'no passwords from addresses');

// Cleared history leaves the disk at once, also when a visit was waiting to be saved.
history.recordVisit({ url: 'https://tajne.pl/', title: 'x' });
history.clear({ range: 'all' });
setTimeout(() => {
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('history-store.test.cjs OK');
}, 300);
