import { useEffect } from 'react';
import { useStore } from '../store';
import { captureTabThumb, dropTabThumb } from '../lib/tabThumbs';

const THROTTLE_MS = 4000;
const AFTER_SWITCH_MS = 1500;

export function useTabThumbCapture() {
  const activeId = useStore((s) => s.activeId);

  useEffect(() => {
    const last = new Map<string, number>();
    const captureActive = (force = false) => {
      const st = useStore.getState();
      const tab = st.tabs.find((t) => t.id === st.activeId);
      if (!tab || tab.discarded || st.view !== 'browser') return;
      const now = Date.now();
      if (!force && now - (last.get(tab.id) ?? 0) < THROTTLE_MS) return;
      last.set(tab.id, now);
      void captureTabThumb(tab.id, tab.url);
    };
    const onOver = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('.tabs')) captureActive();
    };
    const onBlur = () => captureActive();
    document.addEventListener('pointerover', onOver, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerover', onOver, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const st = useStore.getState();
      const tab = st.tabs.find((x) => x.id === activeId);
      if (tab && !tab.discarded && st.activeId === activeId && st.view === 'browser') {
        void captureTabThumb(tab.id, tab.url);
      }
    }, AFTER_SWITCH_MS);
    return () => window.clearTimeout(t);
  }, [activeId]);

  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.tabs === p.tabs) return;
        const alive = new Set(s.tabs.map((t) => t.id));
        for (const t of p.tabs) if (!alive.has(t.id)) dropTabThumb(t.id);
      }),
    [],
  );
}
