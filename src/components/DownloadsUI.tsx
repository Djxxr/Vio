import { ask } from '../lib/ask';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  Download,
  ExternalLink,
  File,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { formatUrlPlain } from '../lib/url-display';
import { popupTransition } from '../lib/motionPresets';
import { useT, useUiLocale } from '../i18n';
import { t as tCore } from '../i18n/core';
import { Page, PageEmpty, PageSearch } from './pages/PageParts';
import { useMotionOff } from '../hooks/useMotionOff';
import { sentenceCase } from '../lib/dates';
import { fold } from '../lib/fold';
import { fitMenu } from '../lib/fitMenu';
import { copyLinkWithToast } from '../lib/copyLink';
import { toast } from '../lib/toast';

export type DownloadRow = {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: string;
  startedAt: number;
  endedAt?: number;
  speedBps: number;
  canResume: boolean;
  tor: boolean;
  risky?: boolean;
  fileMissing?: boolean;
};

function fmtBytes(n: number) {
  if (!n || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  const digits = i === 0 || n >= 100 ? 0 : i === 3 ? 2 : 1;
  const loc = document.documentElement.lang === 'en' ? 'en-US' : 'pl-PL';
  return `${n.toLocaleString(loc, { maximumFractionDigits: digits })} ${units[i]}`;
}

function fmtSpeed(bps: number) {
  if (!bps) return '—';
  return `${fmtBytes(bps)}/s`;
}

function fmtEta(rec: DownloadRow) {
  if (rec.state !== 'progressing' || !rec.speedBps || !rec.totalBytes) return '';
  const left = Math.max(0, rec.totalBytes - rec.receivedBytes);
  const sec = left / rec.speedBps;
  if (sec < 60) return `${Math.ceil(sec)} s`;
  if (sec < 3600) return `${Math.ceil(sec / 60)} min`;
  return `${(sec / 3600).toFixed(1)} h`;
}

function fmtTime(ts: number, locale: string) {
  return new Date(ts).toLocaleTimeString(locale === 'en' ? 'en-US' : 'pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function dayKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayLabel(ts: number, locale: string) {
  const d = new Date(ts);
  const today = new Date();
  const yday = new Date();
  yday.setDate(today.getDate() - 1);
  if (dayKey(ts) === dayKey(today.getTime())) return tCore('internal.today');
  if (dayKey(ts) === dayKey(yday.getTime())) return tCore('internal.yesterday');
  return sentenceCase(
    d.toLocaleDateString(locale === 'en' ? 'en-US' : 'pl-PL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function sourceLabel(url: string) {
  const host = hostOf(url);
  if (host) return host;
  return formatUrlPlain(url, { maxLen: 40 });
}

function extOf(filename: string) {
  const i = filename.lastIndexOf('.');
  if (i <= 0) return '';
  return filename.slice(i).toLowerCase();
}

function FileTypeIcon({ filename, size = 16 }: { filename: string; size?: number }) {
  const ext = extOf(filename);
  const props = { size, strokeWidth: 1.75 as const, 'aria-hidden': true as const };
  const img = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.avif']);
  const vid = new Set(['.mp4', '.webm', '.mkv', '.avi', '.mov', '.m4v']);
  const aud = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac']);
  const arc = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2']);
  const code = new Set([
    '.js',
    '.ts',
    '.tsx',
    '.jsx',
    '.py',
    '.rs',
    '.go',
    '.html',
    '.css',
    '.json',
    '.xml',
  ]);
  const sheet = new Set(['.xls', '.xlsx', '.csv']);
  const doc = new Set(['.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.md']);
  if (img.has(ext)) return <FileImage {...props} />;
  if (vid.has(ext)) return <FileVideo {...props} />;
  if (aud.has(ext)) return <FileAudio {...props} />;
  if (arc.has(ext)) return <Archive {...props} />;
  if (code.has(ext)) return <FileCode {...props} />;
  if (sheet.has(ext)) return <FileSpreadsheet {...props} />;
  if (doc.has(ext)) return <FileText {...props} />;
  return <File {...props} />;
}

const iconMemo = new Map<string, string | null>();
/** The icon of the system for this file, or a drawn one until it is known. */
function RowIcon({ rec, size }: { rec: DownloadRow; size: number }) {
  const ready = rec.state === 'completed' && !rec.tor && !rec.fileMissing;
  const [icon, setIcon] = useState<string | null>(iconMemo.get(rec.id) ?? null);
  useEffect(() => {
    if (!ready || iconMemo.has(rec.id)) return;
    let gone = false;
    void window.shell?.downloadsIcon?.(rec.id).then((v) => {
      iconMemo.set(rec.id, v);
      if (!gone) setIcon(v);
    });
    return () => {
      gone = true;
    };
  }, [rec.id, ready]);
  if (icon) return <img src={icon} alt="" width={size} height={size} draggable={false} />;
  return <FileTypeIcon filename={rec.filename} size={size} />;
}

const canOpen = (rec: DownloadRow) => rec.state === 'completed' && !rec.tor && !rec.fileMissing;

const report = (answer?: Promise<{ ok: boolean; error?: string }>) =>
  void answer?.then((r) => {
    if (!r.ok && r.error) toast(r.error, { duration: 6000 });
  });

type MenuAt = { x: number; y: number; rec: DownloadRow };

function DownloadMenu({ at, onClose }: { at: MenuAt; onClose: () => void }) {
  const t = useT();
  const { rec } = at;
  const busy = rec.state === 'progressing' || rec.state === 'paused';
  const shell = window.shell;
  useEffect(() => {
    const away = (e: Event) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.dl-menu')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const entry = (label: string, run: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      className={danger ? 'danger' : undefined}
      onClick={() => {
        run();
        onClose();
      }}
    >
      {label}
    </button>
  );
  return createPortal(
    <div
      ref={fitMenu}
      className="tab-ctx-menu dl-menu"
      role="menu"
      style={{ left: at.x, top: at.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {canOpen(rec) && entry(t('common.open'), () => report(shell?.downloadsOpen?.(rec.id)))}
      {!rec.tor &&
        !busy &&
        rec.state === 'completed' &&
        entry(t('internal.dlShowInFolder'), () => report(shell?.downloadsShow?.(rec.id)))}
      {rec.state === 'progressing' &&
        entry(t('internal.dlPause'), () => void shell?.downloadsPause?.(rec.id))}
      {rec.state === 'paused' &&
        entry(t('internal.dlResume'), () => void shell?.downloadsResume?.(rec.id))}
      {canRetry(rec) &&
        !rec.tor &&
        entry(t('internal.dlRetry'), () => void shell?.downloadsResume?.(rec.id))}
      {/^https?:/i.test(rec.url) &&
        entry(t('internal.dlCopyLink'), () => copyLinkWithToast(rec.url))}
      <hr />
      {busy
        ? entry(t('common.cancel'), () => void shell?.downloadsCancel?.(rec.id), true)
        : entry(t('internal.dlRemoveFromList'), () => void shell?.downloadsRemove?.(rec.id))}
      {canOpen(rec) &&
        entry(t('internal.dlTrash'), () => report(shell?.downloadsTrash?.(rec.id)), true)}
    </div>,
    document.getElementById('root') || document.body,
  );
}

function stateHint(rec: DownloadRow) {
  switch (rec.state) {
    case 'progressing':
      return '';
    case 'paused':
      return tCore('internal.dlPaused');
    case 'completed':
      return rec.fileMissing ? tCore('internal.dlFileMissing') : tCore('internal.dlCompleted');
    case 'cancelled':
      return tCore('internal.dlCancelled');
    case 'interrupted':
      return tCore('internal.dlInterrupted');
    default:
      return rec.state;
  }
}

function progressPct(rec: DownloadRow) {
  if (!rec.totalBytes) return 0;
  return Math.max(0, Math.min(100, Math.round((rec.receivedBytes / rec.totalBytes) * 100)));
}

function ProgressRing({ value, size = 18 }: { value: number; size?: number }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="dl-ring" aria-hidden>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.2}
        strokeWidth={2.5}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={2.5}
        strokeDasharray={`${c * pct} ${c}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

/** "14:32" today, otherwise a short date. */
function fmtWhen(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const loc = document.documentElement.lang === 'en' ? 'en-US' : 'pl-PL';
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
}

function canRetry(rec: DownloadRow) {
  return rec.state === 'interrupted' || (rec.state === 'cancelled' && rec.canResume);
}

function RowActions({ rec }: { rec: DownloadRow }) {
  const t = useT();
  const busy = rec.state === 'progressing' || rec.state === 'paused';
  const done = rec.state === 'completed' && !rec.tor && !rec.fileMissing;
  const btn = 'icon-btn sm';

  return (
    <div className="dl-actions">
      {rec.state === 'progressing' && (
        <button
          type="button"
          className={btn}
          title={t('internal.dlPause')}
          onClick={() => void window.shell?.downloadsPause?.(rec.id)}
        >
          <Pause size={13} />
        </button>
      )}
      {rec.state === 'paused' && (
        <button
          type="button"
          className={btn}
          title={t('internal.dlResume')}
          onClick={() => void window.shell?.downloadsResume?.(rec.id)}
        >
          <Play size={13} />
        </button>
      )}
      {busy && (
        <button
          type="button"
          className={btn}
          title={t('common.cancel')}
          onClick={() => void window.shell?.downloadsCancel?.(rec.id)}
        >
          <X size={13} />
        </button>
      )}
      {canRetry(rec) && !rec.tor && (
        <button
          type="button"
          className={btn}
          title={t('internal.dlRetry')}
          onClick={() => void window.shell?.downloadsResume?.(rec.id)}
        >
          <RotateCcw size={13} />
        </button>
      )}
      {done && (
        <>
          <button
            type="button"
            className={btn}
            title={t('common.open')}
            onClick={() => void window.shell?.downloadsOpen?.(rec.id)}
          >
            <ExternalLink size={13} />
          </button>
          <button
            type="button"
            className={btn}
            title={t('internal.dlShowInFolder')}
            onClick={() => void window.shell?.downloadsShow?.(rec.id)}
          >
            <FolderOpen size={13} />
          </button>
        </>
      )}
      {rec.state === 'completed' && !rec.tor && rec.fileMissing && (
        <button
          type="button"
          className={btn}
          title={t('internal.dlShowInFolder')}
          onClick={() => void window.shell?.downloadsShow?.(rec.id)}
        >
          <FolderOpen size={13} />
        </button>
      )}
      {!busy && (
        <button
          type="button"
          className={btn}
          title={t('internal.dlRemoveFromList')}
          onClick={() => void window.shell?.downloadsRemove?.(rec.id)}
        >
          <Trash2 size={13} />
        </button>
      )}
    </div>
  );
}

/** A click opens the file; pulling the row takes the file out of the window. */
function rowEvents(rec: DownloadRow, openMenu: (at: MenuAt) => void) {
  return {
    onMouseDown: (e: ReactMouseEvent) => {
      if (e.button !== 0 || !canOpen(rec) || (e.target as HTMLElement).closest('.dl-actions'))
        return;
      const { clientX: x, clientY: y } = e;
      const stop = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', stop);
      };
      const move = (m: MouseEvent) => {
        if (Math.hypot(m.clientX - x, m.clientY - y) < 6) return;
        stop();
        void window.shell?.downloadsDrag?.(rec.id);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', stop);
    },
    onClick: (e: ReactMouseEvent) => {
      if ((e.target as HTMLElement).closest('.dl-actions') || !canOpen(rec)) return;
      report(window.shell?.downloadsOpen?.(rec.id));
    },
    onContextMenu: (e: ReactMouseEvent) => {
      e.preventDefault();
      openMenu({ x: e.clientX, y: e.clientY, rec });
    },
  };
}

type ButtonProps = {
  /** Missing in a Tor window: the page of downloads belongs to the ordinary profile. */
  onOpenAll?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function DownloadsButton({ onOpenAll, open: openProp, onOpenChange }: ButtonProps) {
  const t = useT();
  const [uncontrolled, setUncontrolled] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? Boolean(openProp) : uncontrolled;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setUncontrolled(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );
  const [rows, setRows] = useState<DownloadRow[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const motionOffFlag = useMotionOff();
  const motionOff = motionOffFlag;
  const popMotion = popupTransition(motionOff);

  useEffect(() => {
    void window.shell?.downloadsList?.().then((list) => {
      if (Array.isArray(list) && list.length) setRows(list as DownloadRow[]);
    });
    const off = window.shell?.onDownloadsChanged?.((list) => {
      if (Array.isArray(list)) setRows(list as DownloadRow[]);
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!wrapRef.current?.contains(el) && !el.closest?.('.dl-menu')) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  const active = rows.filter((r) => r.state === 'progressing' || r.state === 'paused');
  const recent = rows.slice(0, 5);

  const [landed, setLanded] = useState(0);
  const prevStates = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    let finished = false;
    for (const r of rows) {
      const before = prevStates.current.get(r.id);
      if (before && before !== 'completed' && r.state === 'completed') finished = true;
    }
    prevStates.current = new Map(rows.map((r) => [r.id, r.state]));
    if (!finished || motionOff) return;
    setLanded((n) => n + 1);
  }, [rows, motionOff]);

  const ringValue = useMemo(() => {
    if (!active.length) return 0;
    const total = active.reduce((s, r) => s + (r.totalBytes || 0), 0);
    const rec = active.reduce((s, r) => s + r.receivedBytes, 0);
    if (total > 0) return rec / total;
    return 0.2;
  }, [active]);

  return (
    <div className="dl-btn-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`icon-btn dl-btn ${active.length ? 'busy' : ''} ${open ? 'on' : ''}`}
        title={
          active.length ? t('internal.dlTitleCount', { n: active.length }) : t('pages.downloads')
        }
        aria-expanded={open}
        data-dl-menu-btn
        onClick={() => setOpen(!open)}
      >
        <span key={landed} className={`dl-glyph${landed ? ' dl-land' : ''}`}>
          <Download size={active.length ? 12 : 16} strokeWidth={1.9} />
        </span>
        {active.length ? <ProgressRing value={ringValue} size={24} /> : null}
        {active.length > 0 && (
          <span className="dl-badge">{active.length > 9 ? '9+' : active.length}</span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="dl-panel chrome-flyout motion-popup"
            role="dialog"
            aria-label={t('pages.downloads')}
            initial={popMotion.initial}
            animate={popMotion.animate}
            exit={popMotion.exit}
            transition={popMotion.transition}
            style={{ transformOrigin: 'top right' }}
          >
            <div className="chrome-flyout-head chrome-flyout-head-clean">
              <strong>{t('pages.downloads')}</strong>
            </div>
            {!recent.length ? (
              <div className="chrome-flyout-empty">
                <p>{t('internal.downloadsEmpty')}</p>
              </div>
            ) : (
              <ul className="dl-panel-list">
                {recent.map((r) => {
                  const pct = progressPct(r);
                  const hint = stateHint(r);
                  return (
                    <li
                      key={r.id}
                      className={`dl-panel-row${canOpen(r) ? ' can-open' : ''}`}
                      {...rowEvents(r, setMenu)}
                    >
                      <div className="dl-panel-icon">
                        <RowIcon rec={r} size={18} />
                      </div>
                      <div className="grow">
                        <div className={`dl-name ${r.fileMissing ? 'dl-missing' : ''}`}>
                          <span title={r.filename}>{r.filename}</span>
                          {r.tor ? <em className="dl-tor">Tor</em> : null}
                          {r.risky ? <em className="dl-risk">!</em> : null}
                        </div>
                        {(r.state === 'progressing' || r.state === 'paused') && (
                          <div className="dl-bar">
                            <i style={{ transform: `scaleX(${pct / 100})` }} />
                          </div>
                        )}
                        <div className="dl-meta" title={r.url}>
                          {r.state === 'progressing'
                            ? `${fmtBytes(r.receivedBytes)} / ${fmtBytes(r.totalBytes)}${fmtEta(r) ? ` · ${t('internal.dlLeft', { time: fmtEta(r) })}` : ''}`
                            : r.state === 'completed' && !r.fileMissing
                              ? `${fmtBytes(r.totalBytes || r.receivedBytes)} · ${fmtWhen(r.endedAt || r.startedAt)}`
                              : `${fmtBytes(r.receivedBytes)}${hint ? ` · ${hint}` : ''}`}
                        </div>
                      </div>
                      <RowActions rec={r} />
                    </li>
                  );
                })}
              </ul>
            )}
            {onOpenAll && (
              <button
                type="button"
                className="dl-panel-all"
                onClick={() => {
                  setOpen(false);
                  onOpenAll();
                }}
              >
                {t('internal.dlAll')}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {menu && <DownloadMenu at={menu} onClose={closeMenu} />}
    </div>
  );
}

function DownloadItem({
  rec,
  time,
  openMenu,
}: {
  rec: DownloadRow;
  time: string;
  openMenu: (at: MenuAt) => void;
}) {
  const t = useT();
  const busy = rec.state === 'progressing' || rec.state === 'paused';
  const pct = progressPct(rec);
  const size = fmtBytes(rec.totalBytes || rec.receivedBytes);
  const eta = fmtEta(rec);
  const gone = rec.state === 'cancelled' || rec.fileMissing;
  const failed = gone || rec.state === 'interrupted';

  let detail = `${size}, ${sourceLabel(rec.url)}`;
  if (failed) detail = `${stateHint(rec)}, ${sourceLabel(rec.url)}`;
  if (busy) {
    detail = t('internal.dlOf', { done: fmtBytes(rec.receivedBytes), all: size });
    if (rec.state === 'paused') detail += `, ${t('internal.dlPaused').toLowerCase()}`;
    else {
      if (rec.speedBps) detail += `, ${fmtSpeed(rec.speedBps)}`;
      if (eta) detail += `, ${t('internal.dlLeft', { time: eta })}`;
    }
  }

  return (
    <li
      className={`dls-row pg-hover${busy ? ' busy' : ''}${gone ? ' gone' : ''}${canOpen(rec) ? ' can-open' : ''}`}
      {...rowEvents(rec, openMenu)}
    >
      <span className="dls-time">{time}</span>
      <RowIcon rec={rec} size={20} />
      <div className="dls-main">
        <div className="dls-name">
          <span className="pg-ellipsis" title={rec.filename}>
            {rec.filename}
          </span>
          {rec.risky ? <em>{t('internal.dlRisky')}</em> : null}
        </div>
        {busy ? (
          <div
            className="dls-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <i style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
        ) : null}
        <div className="dls-detail pg-ellipsis" title={rec.url}>
          {detail}
        </div>
      </div>
      {busy ? <span className="dls-pct">{pct}%</span> : null}
      <RowActions rec={rec} />
    </li>
  );
}

export function DownloadsPage() {
  const t = useT();
  const uiLocale = useUiLocale();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<DownloadRow[]>([]);
  const [ready, setReady] = useState(false);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const take = (list: unknown) => {
    if (Array.isArray(list)) setRows((list as DownloadRow[]).filter((r) => !r.tor));
    setReady(true);
  };
  const reload = () => void window.shell?.downloadsList?.().then(take);

  useEffect(() => {
    reload();
    return window.shell?.onDownloadsChanged?.(take);
  }, []);

  const needle = fold(q.trim());
  const { running, days } = useMemo(() => {
    const running: DownloadRow[] = [];
    const map = new Map<string, DownloadRow[]>();
    for (const r of [...rows].sort((a, b) => b.startedAt - a.startedAt)) {
      if (needle && !fold(`${r.filename} ${r.url}`).includes(needle)) continue;
      if (r.state === 'progressing' || r.state === 'paused') {
        running.push(r);
        continue;
      }
      const key = dayKey(r.startedAt);
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    return { running, days: [...map.values()] };
  }, [rows, needle]);

  const item = (r: DownloadRow) => (
    <DownloadItem
      key={r.id}
      rec={r}
      time={fmtTime(r.endedAt || r.startedAt, uiLocale)}
      openMenu={setMenu}
    />
  );
  const finished = rows.length > running.length || Boolean(needle);

  return (
    <Page
      className="dls"
      title={t('internal.downloads')}
      tools={
        rows.length ? (
          <>
            <PageSearch value={q} onChange={setQ} placeholder={t('internal.searchDownloads')} />
            {finished ? (
              <button
                type="button"
                className="pg-btn"
                onClick={async () => {
                  if (await ask({ text: t('internal.dlClearConfirm'), yes: t('common.clear') }))
                    void window.shell?.downloadsClear?.().then(reload);
                }}
              >
                {t('internal.clearList')}
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      {!ready ? null : !running.length && !days.length ? (
        <PageEmpty
          title={needle ? t('internal.downloadsEmptyQuery') : t('internal.downloadsEmpty')}
          hint={needle ? undefined : t('internal.downloadsEmptyHint')}
        />
      ) : (
        <>
          {running.length ? (
            <section>
              <h2>{t('internal.dlNow')}</h2>
              <ul>{running.map(item)}</ul>
            </section>
          ) : null}
          {days.map((list) => (
            <section key={dayKey(list[0].startedAt)}>
              <h2>{dayLabel(list[0].startedAt, uiLocale)}</h2>
              <ul>{list.map(item)}</ul>
            </section>
          ))}
        </>
      )}
      {menu && <DownloadMenu at={menu} onClose={closeMenu} />}
    </Page>
  );
}
