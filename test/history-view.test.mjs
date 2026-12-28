/**
 * History page helpers: merging, grouping by time, counts, calendar cells.
 * Run: npx tsx test/history-view.test.mjs
 */
import assert from 'node:assert/strict';
import {
  countByDay,
  dayKey,
  historyRows,
  mergeVisits,
  monthCells,
  topSites,
} from '../src/lib/historyView.ts';

const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
let n = 0;
const visit = (url, ts, visitCount = 1) => ({ id: `v${n++}`, url, title: url, lastVisit: ts, visitCount });

// The same search repeated within half an hour is one entry; other pages stay apart.
{
  const merged = mergeVisits([
    visit('https://duckduckgo.com/?q=żurek', at(28, 14, 0), 2),
    visit('https://duckduckgo.com/?q=żurek&ia=web', at(28, 14, 10), 1),
    visit('https://duckduckgo.com/?q=żurek&x=1', at(28, 9, 0), 1),
    visit('https://a.example/1', at(28, 14, 5)),
    visit('https://a.example/2', at(28, 14, 6)),
  ]);
  assert.equal(merged.length, 4);
  assert.equal(merged[0].visitCount, 3);
  assert.equal(merged[0].ids.length, 2);
}

// A time is shown at the start of a day, after a break, and at least once an hour.
{
  const rows = historyRows(
    mergeVisits([
      visit('https://a.example/', at(28, 14, 20)),
      visit('https://b.example/', at(28, 14, 0)),
      visit('https://c.example/', at(28, 13, 40)),
      visit('https://d.example/', at(28, 13, 15)),
      visit('https://e.example/', at(28, 10, 0)),
      visit('https://f.example/', at(27, 22, 0)),
    ]),
  );
  assert.deepEqual(
    rows.map((r) => (r.kind === 'day' ? 'day' : r.time ? new URL(r.item.url).hostname[0] : '-')),
    ['day', 'a', '-', '-', 'd', 'e', 'day', 'f'],
  );
}

// Counts per day and per site.
{
  const items = [
    visit('https://www.a.example/1', at(28, 10, 0), 3),
    visit('https://a.example/2', at(28, 9, 0), 2),
    visit('https://b.example/', at(27, 9, 0), 4),
  ];
  assert.equal(countByDay(items).get(dayKey(at(28, 1, 0))), 2);
  assert.deepEqual(
    topSites(items, 1).map((s) => [s.host, s.count]),
    [['a.example', 5]],
  );
}

// 1 December 2026 is a Tuesday; February 2027 starts on a Monday and has 28 days.
assert.deepEqual(monthCells(2026, 11).slice(0, 3), [null, 1, 2]);
assert.equal(monthCells(2026, 11).length, 32);
assert.equal(monthCells(2027, 1).length, 28);

console.log('history-view tests: OK');
