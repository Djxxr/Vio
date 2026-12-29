import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowUpRight, Copy, Download, Droplet, Square, Undo2, X } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import { useStore } from '../../store';
import { PAGE_SHOT_EVENT } from './open';
import { cut, draw, join, toPng, upright, type Mark, type Rect } from './picture';

type Page = { id: number; host: string; at: DOMRect };

function activePage(): Page | null {
  const { activeId, tabs, view } = useStore.getState();
  const tab = tabs.find((t) => t.id === activeId);
  const el = document.querySelector(`webview[data-tab-id="${CSS.escape(activeId)}"]`);
  if (view !== 'browser' || !tab || !el || tab.loadError) return null;
  try {
    const id = (el as unknown as { getWebContentsId: () => number }).getWebContentsId();
    return { id, host: new URL(tab.url).hostname, at: el.getBoundingClientRect() };
  } catch {
    return null;
  }
}

const stamp = () => {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
};

/** The screenshot of a page: first what to take, then marks on it. */
export function PageShot() {
  const [page, setPage] = useState<Page | null>(null);
  const [picture, setPicture] = useState<HTMLCanvasElement | null>(null);
  const close = useCallback(() => {
    setPage(null);
    setPicture(null);
  }, []);

  useEffect(() => {
    const open = () => {
      setPicture(null);
      setPage(activePage());
    };
    window.addEventListener(PAGE_SHOT_EVENT, open);
    return () => window.removeEventListener(PAGE_SHOT_EVENT, open);
  }, []);

  useEffect(() => {
    if (!page) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    // Another tab, another page: the picture would not be of what is shown.
    const off = useStore.subscribe((s, p) => {
      if (s.activeId !== p.activeId) close();
    });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      off();
    };
  }, [page, close]);

  if (!page) return null;
  return picture ? (
    <Editor base={picture} name={`${page.host} ${stamp()}`} onClose={close} />
  ) : (
    <Picker page={page} onPicture={setPicture} onClose={close} />
  );
}

function Picker({
  page,
  onPicture,
  onClose,
}: {
  page: Page;
  onPicture: (canvas: HTMLCanvasElement) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [area, setArea] = useState<Rect | null>(null);
  const holder = useRef<HTMLDivElement>(null);

  const take = useCallback(
    async (whole: boolean) => {
      const res = await window.shell?.pageShotTake?.(page.id, whole).catch(() => null);
      if (res?.parts.length) {
        if (res.cut) toast(t('shot.cut'), { id: 'page-shot' });
        return join(res);
      }
      toast(t('shot.failed'), { id: 'page-shot' });
      onClose();
      return null;
    },
    [page.id, t, onClose],
  );

  useEffect(() => {
    let gone = false;
    void take(false).then((canvas) => {
      if (!gone && canvas) setShot(canvas);
    });
    holder.current?.focus();
    return () => {
      gone = true;
    };
  }, [take]);
  useEffect(() => window.shell?.onPageShotProgress?.(setPart), []);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !shot || part !== null || (e.target as Element).closest('button')) return;
    const box = e.currentTarget;
    const r = box.getBoundingClientRect();
    box.setPointerCapture(e.pointerId);
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const within = (v: number, max: number) => Math.min(max, Math.max(0, v));
    let now: Rect = { x, y, w: 0, h: 0 };
    const move = (ev: globalThis.PointerEvent) => {
      const px = within(ev.clientX - r.left, r.width);
      const py = within(ev.clientY - r.top, r.height);
      now = { x, y, w: px - x, h: py - y };
      setArea(upright(now));
    };
    const end = () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', end);
      const k = shot.width / r.width;
      const got = upright(now);
      if (got.w > 5 && got.h > 5) {
        onPicture(cut(shot, { x: got.x * k, y: got.y * k, w: got.w * k, h: got.h * k }));
      } else setArea(null);
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', end);
  };

  const { left, top, width, height } = page.at;
  return (
    <div
      className="shot-picker"
      ref={holder}
      tabIndex={-1}
      role="dialog"
      aria-label={t('shot.title')}
      style={{ left, top, width, height }}
      onPointerDown={start}
    >
      {shot && <Paint canvas={shot} />}
      {area ? (
        <div
          className="shot-area"
          style={{ left: area.x, top: area.y, width: area.w, height: area.h }}
        />
      ) : (
        <div className="shot-shade" />
      )}
      {!area && (
        <div className="shot-bar">
          {part === null ? (
            <>
              <span>{t('shot.hint')}</span>
              <button
                type="button"
                className="sbtn"
                disabled={!shot}
                onClick={() => shot && onPicture(shot)}
              >
                {t('shot.visible')}
              </button>
              <button
                type="button"
                className="sbtn"
                disabled={!shot}
                onClick={() => {
                  setPart(0);
                  void take(true).then((canvas) => {
                    if (canvas && alive.current) onPicture(canvas);
                  });
                }}
              >
                {t('shot.whole')}
              </button>
            </>
          ) : (
            <span role="status">{t('shot.working', { part: Math.round(part * 100) })}</span>
          )}
          <button type="button" className="icon-btn" aria-label={t('shot.close')} onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}

function Paint({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.replaceChildren(canvas);
  }, [canvas]);
  return <div className="shot-paint" ref={ref} />;
}

const TOOLS = [
  { kind: 'blur', icon: Droplet },
  { kind: 'arrow', icon: ArrowUpRight },
  { kind: 'frame', icon: Square },
] as const;

function Editor({
  base,
  name,
  onClose,
}: {
  base: HTMLCanvasElement;
  name: string;
  onClose: () => void;
}) {
  const t = useT();
  const [tool, setTool] = useState<Mark['kind']>('blur');
  const [steps, setSteps] = useState<HTMLCanvasElement[]>([]);
  const [busy, setBusy] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const now = steps[steps.length - 1] ?? base;
  const line = Math.max(3, Math.min(12, base.width / 260));

  const show = useCallback(
    (mark?: Mark) => {
      const ctx = view.current?.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(now, 0, 0);
      if (mark?.kind === 'blur') {
        const r = upright(mark);
        ctx.save();
        ctx.fillStyle = 'rgba(128, 128, 128, 0.55)';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.restore();
      } else if (mark) draw(ctx, mark, line);
    },
    [now, line],
  );
  useEffect(() => show(), [show]);

  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = view.current;
    if (e.button !== 0 || !box) return;
    const r = box.getBoundingClientRect();
    const k = box.width / r.width;
    box.setPointerCapture(e.pointerId);
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    let mark: Mark = { kind: tool, x, y, w: 0, h: 0 };
    const move = (ev: globalThis.PointerEvent) => {
      mark = {
        ...mark,
        w: (ev.clientX - r.left) * k - x,
        h: (ev.clientY - r.top) * k - y,
      };
      show(mark);
    };
    const end = () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', end);
      if (Math.hypot(mark.w, mark.h) < 6 * k) return show();
      const next = cut(now, { x: 0, y: 0, w: now.width, h: now.height });
      draw(next.getContext('2d')!, mark, line);
      setSteps((s) => [...s.slice(-9), next]);
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', end);
  };

  const finish = async (what: 'copy' | 'save') => {
    setBusy(true);
    try {
      const png = await toPng(now);
      const res =
        what === 'copy'
          ? await window.shell?.pageShotCopy?.(png)
          : await window.shell?.pageShotSave?.(png, name);
      if (res?.ok) {
        toast(t(what === 'copy' ? 'shot.copied' : 'shot.saved'), { id: 'page-shot' });
        onClose();
      } else if (!(res && 'canceled' in res)) toast(t('shot.failed'), { id: 'page-shot' });
    } catch {
      toast(t('shot.failed'), { id: 'page-shot' });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'c' && key !== 's') return;
      e.preventDefault();
      e.stopPropagation();
      if (key === 'z') setSteps((s) => s.slice(0, -1));
      else void finish(key === 'c' ? 'copy' : 'save');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div className="shot-editor" role="dialog" aria-label={t('shot.title')}>
      <div className="shot-bar">
        {TOOLS.map(({ kind, icon: Icon }) => (
          <button
            key={kind}
            type="button"
            className={`shot-tool ${tool === kind ? 'on' : ''}`}
            aria-pressed={tool === kind}
            onClick={() => setTool(kind)}
          >
            <Icon size={15} strokeWidth={1.75} />
            {t(`shot.${kind}`)}
          </button>
        ))}
        <button
          type="button"
          className="shot-tool"
          disabled={!steps.length}
          onClick={() => setSteps((s) => s.slice(0, -1))}
        >
          <Undo2 size={15} strokeWidth={1.75} />
          {t('shot.undo')}
        </button>
        <span className="shot-gap" />
        <button type="button" className="sbtn" disabled={busy} onClick={() => void finish('copy')}>
          <Copy size={14} strokeWidth={1.75} /> {t('shot.copy')}
        </button>
        <button
          type="button"
          className="sbtn primary"
          disabled={busy}
          onClick={() => void finish('save')}
        >
          <Download size={14} strokeWidth={1.75} /> {t('shot.save')}
        </button>
        <button type="button" className="icon-btn" aria-label={t('shot.close')} onClick={onClose}>
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
      <div className="shot-sheet">
        <canvas ref={view} width={base.width} height={base.height} onPointerDown={start} />
      </div>
    </div>
  );
}
