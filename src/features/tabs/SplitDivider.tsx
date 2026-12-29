import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { X } from 'lucide-react';
import { useT } from '../../i18n';
import { clampRatio, useStore, type Split } from '../../store';

/** The bar between two pages: it sets their widths, and its cross ends the split. */
export function SplitDivider({ split }: { split: Split }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const endSplit = useStore((s) => s.endSplit);
  const setSplitRatio = useStore((s) => s.setSplitRatio);

  const show = (ratio: number) =>
    ref.current?.parentElement?.style.setProperty('--split', String(ratio));
  useLayoutEffect(() => show(split.ratio), [split.ratio]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const stage = ref.current?.parentElement;
    if (e.button !== 0 || !stage) return;
    e.preventDefault();
    const bar = e.currentTarget;
    const { left, width } = stage.getBoundingClientRect();
    let ratio = split.ratio;
    let frame = 0;
    bar.setPointerCapture(e.pointerId);
    // Pages would swallow pointer moves.
    document.documentElement.classList.add('tab-dragging');
    const move = (ev: PointerEvent) => {
      ratio = clampRatio(((ev.clientX - left) / width) * 100);
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        show(ratio);
      });
    };
    const end = () => {
      cancelAnimationFrame(frame);
      document.documentElement.classList.remove('tab-dragging');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('lostpointercapture', end);
      show(ratio);
      setSplitRatio(split.left, ratio);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', end);
  };

  return (
    <div className="split-bar" ref={ref}>
      <div
        className="split-grip"
        role="separator"
        aria-orientation="vertical"
        aria-label={tr('tabs.splitWidth')}
        aria-valuenow={Math.round(split.ratio)}
        aria-valuemin={20}
        aria-valuemax={80}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onDoubleClick={() => setSplitRatio(split.left, 50)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' ? -2 : e.key === 'ArrowRight' ? 2 : 0;
          if (!step) return;
          e.preventDefault();
          setSplitRatio(split.left, split.ratio + step);
        }}
      />
      <button
        type="button"
        className="split-end"
        title={tr('tabs.splitEnd')}
        aria-label={tr('tabs.splitEnd')}
        onClick={() => endSplit(split.left)}
      >
        <X size={12} strokeWidth={2} />
      </button>
    </div>
  );
}
