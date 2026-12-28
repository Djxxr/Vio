/** Pure helpers behind the History page: merging, grouping by time, counts per day. */
import { formatUrlForDisplay } from './url-display';

export type Visit = {
  id: string;
  url: string;
  title: string;
  lastVisit: number;
  visitCount: number;
};
export type MergedVisit = Visit & { ids: string[] };

export type HistoryRow =
  | { kind: 'day'; key: string; day: string; ts: number }
  /** `time` is set on the first row of a sitting: it labels the rows under it too. */
  | {
      kind: 'visit';
      key: string;
      day: string;
      item: MergedVisit;
      index: number;
      time: number | null;
    };

const MERGE_MS = 30 * 60 * 1000;
/** A longer break than this starts a new sitting… */
const GAP_MS = 30 * 60 * 1000;
/** …and so does a sitting that has gone on for this long, so a time is always near. */
const SPAN_MS = 60 * 60 * 1000;

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

/** The same search on one engine has a new address each time: it counts as one entry. */
function searchKey(url: string): string | null {
  const p = formatUrlForDisplay(url);
  if (p.kind !== 'search' || !p.searchQuery) return null;
  return `${(p.searchEngine || '').toLowerCase()}::${p.searchQuery.toLowerCase()}`;
}

export function mergeVisits(items: Visit[]): MergedVisit[] {
  const out: MergedVisit[] = [];
  const latest = new Map<string, MergedVisit>();
  for (const it of [...items].sort((a, b) => b.lastVisit - a.lastVisit)) {
    const key = searchKey(it.url) ?? it.url;
    const near = latest.get(key);
    if (near && near.lastVisit - it.lastVisit <= MERGE_MS) {
      near.visitCount += it.visitCount;
      near.ids.push(it.id);
      continue;
    }
    const entry = { ...it, ids: [it.id] };
    latest.set(key, entry);
    out.push(entry);
  }
  return out;
}

export function historyRows(items: MergedVisit[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let day = '';
  let start = 0;
  let prev = 0;
  items.forEach((item, index) => {
    const d = dayKey(item.lastVisit);
    let time: number | null = null;
    if (d !== day) {
      rows.push({ kind: 'day', key: `day-${d}`, day: d, ts: item.lastVisit });
      day = d;
      time = item.lastVisit;
    } else if (prev - item.lastVisit > GAP_MS || start - item.lastVisit > SPAN_MS) {
      time = item.lastVisit;
    }
    if (time != null) start = time;
    prev = item.lastVisit;
    rows.push({ kind: 'visit', key: item.id, day: d, item, index, time });
  });
  return rows;
}

export function countByDay(items: Visit[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of items) {
    const d = dayKey(it.lastVisit);
    map.set(d, (map.get(d) ?? 0) + 1);
  }
  return map;
}

export function topSites(
  items: Visit[],
  limit: number,
): { host: string; url: string; count: number }[] {
  const map = new Map<string, { host: string; url: string; count: number }>();
  for (const it of items) {
    const host = hostOf(it.url);
    const hit = map.get(host);
    if (hit) hit.count += it.visitCount;
    else map.set(host, { host, url: it.url, count: it.visitCount });
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Weeks start on Monday. `null` = a cell before the 1st. */
export function monthCells(year: number, month: number): (number | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}
