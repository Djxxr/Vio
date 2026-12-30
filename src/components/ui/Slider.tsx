import { useCallback, useEffect, useRef, useState } from 'react';

export function Slider({
  value,
  min,
  max,
  onChange,
  'aria-label': ariaLabel,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  'aria-label'?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  // While it is held the thumb follows the pointer, and the setting changes at most once per frame.
  const [held, setHeld] = useState<number | null>(null);
  const next = useRef(value);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const pct = held ?? ((value - min) / (max - min)) * 100;

  const setFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const t = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      setHeld(t * 100);
      const to = Math.round(min + t * (max - min));
      if (to === next.current) return;
      next.current = to;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => onChange(to));
    },
    [min, max, onChange],
  );

  return (
    <div
      className="ui-slider"
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(Math.max(min, value - 1));
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(Math.min(max, value + 1));
        }
      }}
    >
      <div
        ref={trackRef}
        className="ui-slider-track"
        style={{ ['--ui-pct' as string]: `${pct}%` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          next.current = value;
          setFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons !== 1) return;
          setFromClientX(e.clientX);
        }}
        onLostPointerCapture={() => setHeld(null)}
      >
        <i className="ui-slider-fill" />
        <b className="ui-slider-thumb" />
      </div>
      <span className="ui-slider-val">{value}</span>
    </div>
  );
}
