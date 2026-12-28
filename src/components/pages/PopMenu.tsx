import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { MENU_MOTION } from '../../lib/motionPresets';
import { fitMenu } from '../../lib/fitMenu';

/** A button that opens a menu under itself (same look as the right-click menus). */
export function MenuButton({
  className = 'pg-btn',
  label,
  title,
  disabled,
  children,
}: {
  className?: string;
  label: ReactNode;
  title?: string;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`${className}${at ? ' open' : ''}`}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        disabled={disabled}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const r = ref.current?.getBoundingClientRect();
          if (r) setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        {label}
      </button>
      <PointMenu at={at} onClose={() => setAt(null)}>
        {children(() => setAt(null))}
      </PointMenu>
    </>
  );
}

/** Menu at a point: right click, or under a MenuButton. */
export function PointMenu({
  at,
  onClose,
  children,
}: {
  at: { x: number; y: number } | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const open = Boolean(at);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);
  // Pages fade with a transform, which would re-anchor position: fixed: mount on the app root.
  const host = document.querySelector('.app') ?? document.body;
  return createPortal(
    <AnimatePresence>
      {at && (
        <div
          className="tab-ctx-backdrop"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={onClose}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }}
        >
          <motion.div
            {...MENU_MOTION}
            className="tab-ctx-menu pg-menu"
            role="menu"
            ref={fitMenu}
            style={{ left: at.x, top: at.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    host,
  );
}
