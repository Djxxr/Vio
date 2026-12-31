import { useState } from 'react';
import { useT } from '../../i18n';
import { useStore } from '../../store';
import { SIDE_TABS } from './sideTabs';

/** The edge of the column with tabs: pull it to change its width, far enough and only icons stay. */
export function SideTabsGrip() {
  const t = useT();
  const width = useStore((s) => s.settings.sideTabsWidth);
  const patchSettings = useStore((s) => s.patchSettings);
  const [pulled, setPulled] = useState(false);
  const set = (next: number) => patchSettings({ sideTabsWidth: SIDE_TABS.fit(next) });
  return (
    <div
      className={`side-tabs-grip${pulled ? ' is-on' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('tabs.sideWidth')}
      aria-valuenow={width}
      aria-valuemin={SIDE_TABS.narrow}
      aria-valuemax={SIDE_TABS.max}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const grip = e.currentTarget;
        const from = e.clientX - width;
        grip.setPointerCapture(e.pointerId);
        setPulled(true);
        // The page would swallow the pointer.
        document.documentElement.classList.add('tab-dragging');
        const move = (ev: PointerEvent) => set(ev.clientX - from);
        const done = () => {
          grip.removeEventListener('pointermove', move);
          document.documentElement.classList.remove('tab-dragging');
          setPulled(false);
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('lostpointercapture', done, { once: true });
      }}
      onDoubleClick={() => set(width === SIDE_TABS.narrow ? SIDE_TABS.usual : SIDE_TABS.narrow)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 20 : e.key === 'ArrowLeft' ? -20 : 0;
        if (!step) return;
        e.preventDefault();
        set(width === SIDE_TABS.narrow && step > 0 ? SIDE_TABS.min : width + step);
      }}
    />
  );
}
