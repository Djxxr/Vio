import { useCallback, useEffect, useRef } from 'react';

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard manners of a window drawn over the page: it takes the focus when it opens, keeps Tab
 * inside, closes on Escape and gives the focus back. Put the result on the element as its `ref`,
 * together with `tabIndex={-1}`.
 */
export function useModal(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  return useCallback((box: HTMLElement | null) => {
    if (!box) return;
    const before = document.activeElement as HTMLElement | null;
    if (!box.contains(before)) box.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      // A question asked on top of it answers for itself.
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        // An open list inside closes first.
        if (box.querySelector('[aria-expanded="true"]')) return;
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.tabIndex >= 0 && el.offsetParent,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const at = document.activeElement;
      const outside = !box.contains(at) || at === box;
      if (e.shiftKey ? outside || at === first : outside || at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    // Before the browser's own shortcuts, which would stop the page instead of closing the window.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (
        before?.isConnected &&
        (box.contains(document.activeElement) || document.activeElement === document.body)
      ) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);
}
