import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

export type DragItem = { id: string; title: string };
/** Where the item would land: next to the entry `id`, or inside the folder `id`. */
export type DropMark = { id: string; side: 'before' | 'after' | 'into' };

const START_PX = 6;
const OPEN_MS = 450;

type Args = {
  /** Lands in `parentId` in front of the entry `before`, or last when it is null. */
  onDrop: (id: string, parentId: string, before: string | null) => void;
  /** The pointer rests on a folder while dragging. */
  onRest: (folder: HTMLElement) => void;
};

/**
 * Dragging of bookmarks and folders on the bar and in its menus. Entries carry `data-entry`
 * ("folder" or "bookmark"), `data-id`, `data-parent`; lists carry `data-entries` (their folder).
 */
export function useEntryDrag({ onDrop, onRest }: Args) {
  const [item, setItem] = useState<DragItem | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [mark, setMark] = useState<DropMark | null>(null);
  const args = useRef({ onDrop, onRest });
  useEffect(() => {
    args.current = { onDrop, onRest };
  });
  const stop = useRef<(() => void) | null>(null);
  /** A drag ends with a click on the entry under the pointer: that one opens nothing. */
  const justDragged = useRef(false);

  useEffect(() => () => stop.current?.(), []);

  const start = useCallback((e: PointerEvent, drag: DragItem) => {
    if (e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    let active = false;
    let target: { parentId: string; before: string | null } | null = null;
    let rest: { id: string; timer: number } | null = null;

    const setRest = (el: HTMLElement | null) => {
      const id = el?.dataset.id ?? null;
      if ((rest?.id ?? null) === id) return;
      if (rest) window.clearTimeout(rest.timer);
      rest =
        el && id ? { id, timer: window.setTimeout(() => args.current.onRest(el), OPEN_MS) } : null;
    };

    const move = (ev: globalThis.PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < START_PX) return;
        active = true;
        document.documentElement.classList.add('tab-dragging', 'bookmark-dragging');
        setItem(drag);
      }
      setAt({ x: ev.clientX, y: ev.clientY });
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const over = el?.closest<HTMLElement>('[data-entry]');
      const list = el?.closest<HTMLElement>('[data-entries]');
      if (!over || over.dataset.id === drag.id) {
        setRest(null);
        setMark(null);
        const parentId = over ? null : list?.dataset.entries;
        target = parentId ? { parentId, before: null } : null;
        return;
      }
      const id = over.dataset.id!;
      const box = over.getBoundingClientRect();
      const across = Boolean(over.closest('.bookmarks-bar'));
      const part = across
        ? (ev.clientX - box.left) / box.width
        : (ev.clientY - box.top) / box.height;
      if (over.dataset.entry === 'folder' && part > 0.25 && part < 0.75) {
        target = { parentId: id, before: null };
        setMark({ id, side: 'into' });
        setRest(over);
        return;
      }
      setRest(null);
      const after = part >= 0.5;
      let next = over.nextElementSibling as HTMLElement | null;
      if (next?.dataset.id === drag.id) next = next.nextElementSibling as HTMLElement | null;
      target = {
        parentId: over.dataset.parent!,
        before: after ? (next?.dataset.id ?? over.dataset.next ?? null) : id,
      };
      setMark({ id, side: after ? 'after' : 'before' });
    };

    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      stop.current = null;
      setRest(null);
      if (!active) return;
      document.documentElement.classList.remove('tab-dragging', 'bookmark-dragging');
      setItem(null);
      setMark(null);
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 0);
      if (drop && target) args.current.onDrop(drag.id, target.parentId, target.before);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    stop.current?.();
    stop.current = cancel;
  }, []);

  const markOf = (id: string) => (mark?.id === id ? ` drop-${mark.side}` : '');
  return { start, item, at, markOf, justDragged };
}
