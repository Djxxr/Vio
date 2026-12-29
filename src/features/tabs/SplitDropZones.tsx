import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { useStore, splitNeighbour } from '../../store';

export type DropZone = 'left' | 'window' | 'right';

/** Where a tab carried over the page would land, or null when it cannot stand next to another one. */
export function dropZoneAt(tabId: string, x: number, y: number): DropZone | null {
  const r = document.querySelector('.stage')?.getBoundingClientRect();
  if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
  if (!splitNeighbour(useStore.getState(), tabId)) return null;
  const at = (x - r.left) / r.width;
  return at < 0.35 ? 'left' : at > 0.65 ? 'right' : 'window';
}

export function SplitDropZones({ zone }: { zone: DropZone | null }) {
  const tr = useT();
  const stage = zone ? document.querySelector('.stage') : null;
  if (!zone || !stage) return null;
  const names = { left: 'splitLeft', window: 'splitNewWindow', right: 'splitRight' } as const;
  return createPortal(
    <div className="split-zones" aria-hidden>
      {(['left', 'window', 'right'] as const).map((x) => (
        <div key={x} className={`split-zone ${x} ${x === zone ? 'on' : ''}`}>
          {tr(`tabs.${names[x]}`)}
        </div>
      ))}
    </div>,
    stage,
  );
}
