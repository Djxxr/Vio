import { ask } from '../lib/ask';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { useT, useUiLocale } from '../i18n';
import { copyLinkWithToast } from '../lib/copyLink';
import { sentenceCase } from '../lib/dates';
import {
  countByDay,
  dayKey,
  historyRows,
  hostOf,
  mergeVisits,
  monthCells,
  topSites,
  type MergedVisit,
  type Visit,
} from '../lib/historyView';
import { toast } from '../lib/toast';
import { Page, PageEmpty, PageSearch } from './pages/PageParts';
import { MenuButton, PointMenu } from './pages/PopMenu';
import { SiteIcon } from './pages/SiteIcon';

const ROW_H = 38;
const DAY_H = 56;
const OVERSCAN = 12;
/** The main process never returns more than this in one answer. The older ones come when they are looked at. */
const LIMIT = 5000;
const NEAR_END = 60 * ROW_H;
const NOTHING = { q: '', items: [], total: 0 };

type Range = 'hour' | 'day' | 'week' | 'all';
const RANGES: { id: Range; label: string; confirm: string }[] = [
  { id: 'hour', label: 'internal.historyClearHour', confirm: 'internal.historyClearConfirmHour' },
  { id: 'day', label: 'internal.historyClearDay', confirm: 'internal.historyClearConfirmDay' },
  { id: 'week', label: 'internal.historyClearWeek', confirm: 'internal.historyClearConfirmWeek' },
  { id: 'all', label: 'internal.historyClearAll', confirm: 'internal.historyClearConfirmAll' },
];

type Props = {
  onOpen: (url: string) => void;
  onOpenNewTab?: (url: string) => void;
};

export function HistoryPage({ onOpen, onOpenNewTab }: Props) {
  const t = useT();
  const locale = useUiLocale() === 'en' ? 'en-US' : 'pl-PL';
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; items: Visit[]; total: number }>(NOTHING);
  const { items } = found;
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; item: MergedVisit } | null>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<number | null>(null);

  const asked = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++asked.current;
    const res = await window.shell?.historyList?.({ q, limit: LIMIT });
    if (turn !== asked.current) return;
    if (res) setFound({ q, items: res.items || [], total: res.total });
    setReady(true);
  }, [q]);

  const more = items.length < found.total;
  const loadOlder = useCallback(async () => {
    const turn = asked.current;
    const { q, items } = found;
    const res = await window.shell?.historyList?.({ q, limit: LIMIT, offset: items.length });
    if (!res || turn !== asked.current) return;
    const known = new Set(items.map((x) => x.id));
    const older = res.items.filter((x) => !known.has(x.id));
    setFound({ q, items: [...items, ...older], total: older.length ? res.total : 0 });
  }, [found]);

  useEffect(() => {
    if (!q) return void reload();
    // While someone types, only the last letter asks.
    const timer = setTimeout(() => void reload(), 40);
    return () => clearTimeout(timer);
  }, [reload, q]);

  useEffect(() => {
    setSelected(new Set());
    anchorRef.current = null;
  }, [q]);

  const rows = useMemo(() => historyRows(mergeVisits(items)), [items]);
  const { offsets, total } = useMemo(() => {
    const list: number[] = [];
    let y = 0;
    for (const r of rows) {
      list.push(y);
      y += r.kind === 'day' ? DAY_H : ROW_H;
    }
    return { offsets: list, total: y };
  }, [rows]);
  const visits = useMemo(() => rows.flatMap((r) => (r.kind === 'visit' ? [r.item] : [])), [rows]);

  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => setView({ top: el.scrollTop, height: el.clientHeight });
    sync();
    el.addEventListener('scroll', sync, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', sync);
      ro.disconnect();
    };
  }, [hasRows]);

  const first = useMemo(() => {
    let lo = 0;
    let hi = offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] <= view.top) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }, [offsets, view.top]);
  const from = Math.max(0, first - OVERSCAN);
  const to = Math.min(rows.length, first + Math.ceil(view.height / ROW_H) + OVERSCAN);
  const currentDay = rows[first]?.day ?? null;

  const nearEnd = more && view.top + view.height > total - NEAR_END;
  useEffect(() => {
    if (nearEnd) void loadOlder();
  }, [nearEnd, loadOlder]);

  const goToDay = (day: string) => {
    const i = rows.findIndex((r) => r.day === day);
    if (i >= 0) scrollRef.current?.scrollTo({ top: offsets[i] });
  };

  const time = (ts: number) =>
    new Date(ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dayTitle = (ts: number) => {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const day = dayKey(ts);
    if (day === dayKey(today.getTime())) return t('internal.today');
    if (day === dayKey(yesterday.getTime())) return t('internal.yesterday');
    return sentenceCase(
      new Date(ts).toLocaleDateString(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        ...(new Date(ts).getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
      }),
    );
  };

  const openNew = (url: string) => (onOpenNewTab ?? onOpen)(url);

  const removeIds = async (ids: string[]) => {
    await Promise.all(ids.map((id) => window.shell?.historyDelete?.(id)));
    const gone = new Set(ids);
    asked.current += 1;
    setFound((prev) => ({
      ...prev,
      items: prev.items.filter((x) => !gone.has(x.id)),
      total: prev.total - gone.size,
    }));
    setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
    anchorRef.current = null;
  };

  const removeSite = async (url: string) => {
    const host = hostOf(url);
    const text = t('internal.historyDeleteDomainConfirm', { host });
    if (!(await ask({ text, yes: t('common.delete'), danger: true }))) return;
    await window.shell?.historyDeleteDomain?.(host);
    void reload();
  };

  const clear = async (range: (typeof RANGES)[number]) => {
    const text = t('internal.historyClearConfirm', { range: t(range.confirm) });
    if (!(await ask({ text, yes: t('common.clear'), danger: true }))) return;
    await window.shell?.historyClear?.({ range: range.id });
    toast(t('toast.browsingCleared'));
    void reload();
  };

  const toggle = (item: MergedVisit, index: number, shift: boolean) => {
    const anchor = anchorRef.current;
    anchorRef.current = index;
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && anchor != null) {
        for (let i = Math.min(anchor, index); i <= Math.max(anchor, index); i++)
          visits[i]?.ids.forEach((id) => next.add(id));
        return next;
      }
      const all = item.ids.every((id) => next.has(id));
      item.ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const picked = useMemo(
    () => visits.filter((v) => v.ids.some((id) => selected.has(id))).length,
    [visits, selected],
  );

  const removePicked = async () => {
    const text = t('internal.historyDeleteSelectedConfirm', { n: picked });
    if (await ask({ text, yes: t('common.delete'), danger: true })) void removeIds([...selected]);
  };

  const blank = ready && !items.length && !q.trim();

  return (
    <Page
      className="hist"
      title={t('internal.history')}
      tools={
        blank ? null : (
          <>
            <PageSearch value={q} onChange={setQ} placeholder={t('internal.searchHistory')} />
            {picked ? (
              <button type="button" className="pg-btn danger" onClick={removePicked}>
                {t('internal.historyRemovePicked', { n: picked })}
              </button>
            ) : (
              <MenuButton label={t('internal.historyClearData')}>
                {(close) =>
                  RANGES.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        close();
                        void clear(r);
                      }}
                    >
                      {t(r.label)}
                    </button>
                  ))
                }
              </MenuButton>
            )}
          </>
        )
      }
    >
      {!ready ? null : !hasRows ? (
        <PageEmpty
          title={q.trim() ? t('internal.historyEmptyQuery') : t('internal.historyEmpty')}
          hint={q.trim() ? undefined : t('internal.historyEmptyHint')}
        />
      ) : (
        <div className="hist-split">
          <div className="hist-scroll" ref={scrollRef}>
            <div style={{ height: total, position: 'relative' }}>
              <div style={{ transform: `translateY(${offsets[from] ?? 0}px)` }}>
                {rows.slice(from, to).map((r) => {
                  if (r.kind === 'day') {
                    return (
                      <h2 key={r.key} className="hist-day" style={{ height: DAY_H }}>
                        {dayTitle(r.ts)}
                      </h2>
                    );
                  }
                  const { item } = r;
                  const on = item.ids.some((id) => selected.has(id));
                  const title = item.title || hostOf(item.url);
                  return (
                    <div
                      key={r.key}
                      className={`hist-row${r.time != null ? ' first' : ''}${on ? ' on' : ''}${picked ? ' picking' : ''}`}
                      style={{ height: ROW_H }}
                    >
                      <time className="hist-time">{r.time != null ? time(r.time) : ''}</time>
                      <div
                        className="hist-entry pg-hover"
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setMenu({ x: e.clientX, y: e.clientY, item });
                        }}
                      >
                        <span className="hist-mark">
                          <SiteIcon url={item.url} label={title} />
                          <input
                            type="checkbox"
                            className="ui-check"
                            checked={on}
                            readOnly
                            aria-label={t('internal.historySelectEntry', { title })}
                            onClick={(e) => toggle(item, r.index, e.shiftKey)}
                          />
                        </span>
                        <button
                          type="button"
                          className="hist-open"
                          title={`${time(item.lastVisit)}  ${item.url}`}
                          onClick={(e) =>
                            e.ctrlKey || e.metaKey ? openNew(item.url) : onOpen(item.url)
                          }
                          onAuxClick={(e) => {
                            if (e.button === 1) openNew(item.url);
                          }}
                        >
                          <span className="pg-ellipsis">{title}</span>
                          <span className="hist-host pg-ellipsis">
                            {hostOf(item.url)}
                            {item.visitCount > 1
                              ? `, ${t('internal.historyTimes', { n: item.visitCount })}`
                              : ''}
                          </span>
                        </button>
                        <span className="hist-actions pg-on-hover">
                          <button
                            type="button"
                            className="pg-icon"
                            title={t('internal.openInNewTab')}
                            aria-label={t('internal.openInNewTab')}
                            onClick={() => openNew(item.url)}
                          >
                            <ExternalLink size={15} strokeWidth={1.6} />
                          </button>
                          <button
                            type="button"
                            className="pg-icon"
                            title={t('internal.historyRemoveEntry')}
                            aria-label={t('internal.historyRemoveEntry')}
                            onClick={() => void removeIds(item.ids)}
                          >
                            <X size={16} strokeWidth={1.6} />
                          </button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <HistoryAside
            items={items}
            locale={locale}
            currentDay={currentDay}
            more={more}
            onOlder={loadOlder}
            onDay={goToDay}
            onSite={setQ}
          />
        </div>
      )}

      <PointMenu at={menu} onClose={() => setMenu(null)}>
        {menu
          ? (
              [
                ['common.open', () => onOpen(menu.item.url)],
                ['internal.openInNewTab', () => openNew(menu.item.url)],
                ['chrome.copyLink', () => copyLinkWithToast(menu.item.url)],
                null,
                ['internal.historyRemoveEntry', () => void removeIds(menu.item.ids)],
                ['internal.historyRemoveFromSite', () => void removeSite(menu.item.url)],
              ] as ([string, () => void] | null)[]
            ).map((x, i) =>
              x ? (
                <button
                  key={x[0]}
                  type="button"
                  onClick={() => {
                    setMenu(null);
                    x[1]();
                  }}
                >
                  {t(x[0])}
                </button>
              ) : (
                <hr key={i} />
              ),
            )
          : null}
      </PointMenu>
    </Page>
  );
}

function HistoryAside({
  items,
  locale,
  currentDay,
  more,
  onOlder,
  onDay,
  onSite,
}: {
  items: Visit[];
  /** There are older pages than these. */
  more: boolean;
  onOlder: () => void;
  locale: string;
  currentDay: string | null;
  onDay: (day: string) => void;
  onSite: (host: string) => void;
}) {
  const t = useT();
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const counts = useMemo(() => countByDay(items), [items]);
  const top = useMemo(() => topSites(items, 6), [items]);
  const busiest = useMemo(() => Math.max(1, ...counts.values()), [counts]);
  const oldest = items.length ? new Date(items[items.length - 1].lastVisit) : now;
  const at = month.y * 12 + month.m;
  const first = oldest.getFullYear() * 12 + oldest.getMonth();
  // A day that has pages must not look empty only because they are not here yet.
  const cut = more && at <= first;
  useEffect(() => {
    if (cut) onOlder();
  }, [cut, onOlder]);
  const step = (d: number) => {
    const next = at + d;
    setMonth({ y: Math.floor(next / 12), m: next % 12 });
  };

  useEffect(() => {
    if (!currentDay) return;
    const [y, m] = currentDay.split('-').map(Number);
    setMonth({ y, m: m - 1 });
  }, [currentDay]);

  const weekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' }),
      ),
    [locale],
  );
  const title = sentenceCase(
    `${new Date(month.y, month.m, 1).toLocaleDateString(locale, { month: 'long' })} ${month.y}`,
  );
  const today = dayKey(now.getTime());

  return (
    <aside className="hist-aside" aria-label={t('internal.historyDays')}>
      <div className="hist-month">
        <h2>{title}</h2>
        <button
          type="button"
          className="pg-icon"
          aria-label={t('internal.historyPrevMonth')}
          disabled={at <= first}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={16} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="pg-icon"
          aria-label={t('internal.historyNextMonth')}
          disabled={at >= now.getFullYear() * 12 + now.getMonth()}
          onClick={() => step(1)}
        >
          <ChevronRight size={16} strokeWidth={1.75} />
        </button>
      </div>
      <div className="hist-cal">
        {weekdays.map((w) => (
          <span key={w} className="hist-wd">
            {w.replace(/\.$/, '')}
          </span>
        ))}
        {monthCells(month.y, month.m).map((d, i) => {
          if (d == null) return <span key={`x${i}`} />;
          const ts = new Date(month.y, month.m, d);
          const day = dayKey(ts.getTime());
          const n = counts.get(day) ?? 0;
          const shade = n ? 8 + Math.round(30 * Math.sqrt(n / busiest)) : 0;
          return (
            <button
              key={day}
              type="button"
              disabled={!n}
              className={`hist-date${day === currentDay ? ' on' : ''}${day === today ? ' today' : ''}`}
              style={n ? { ['--shade' as string]: `${shade}%` } : undefined}
              aria-current={day === today ? 'date' : undefined}
              title={
                n
                  ? `${ts.toLocaleDateString(locale, { day: 'numeric', month: 'long' })}, ${t('internal.historyPages', { n })}`
                  : undefined
              }
              onClick={() => onDay(day)}
            >
              {d}
            </button>
          );
        })}
      </div>
      <p className="hist-legend">{t('internal.historyLegend')}</p>
      <h2>{t('internal.historyTop')}</h2>
      {top.map((s) => (
        <button
          key={s.host}
          type="button"
          className="hist-site pg-hover"
          title={t('internal.historyOnlySite', { host: s.host })}
          onClick={() => onSite(s.host)}
        >
          <SiteIcon url={s.url} label={s.host} />
          <span className="pg-ellipsis">{s.host}</span>
          <span className="pg-count">{s.count}</span>
        </button>
      ))}
    </aside>
  );
}
