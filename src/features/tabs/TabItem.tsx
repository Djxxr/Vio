import { useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { motion } from 'motion/react';
import { useSortable } from '@dnd-kit/sortable';
import { getTabThumb } from '../../lib/tabThumbs';
import { dropDragImage, prepareDragImage } from './systemDrag';
import { Globe, Mic, Moon, MousePointerClick, Video, Volume2, VolumeX, X } from 'lucide-react';
import { useT } from '../../i18n';
import { formatUrlPlain } from '../../lib/url-display';
import { sleepTabNow } from '../../lib/tabDiscard';
import { webContentsIdOf } from '../../lib/tabWebview';
import { isInternalPageUrl, titleForInternalUrl } from '../../lib/tabNavigate';
import { EASE_SPRING, type tabTransition } from '../../lib/motionPresets';
import {
  isPrivateTab,
  isTorTab,
  useStore,
  type SplitSide,
  type Tab,
  type TabGroupColor,
} from '../../store';

type TabMotion = ReturnType<typeof tabTransition>;

export type TabItemProps = {
  tab: Tab;
  active: boolean;
  hot: number;
  motionOff: boolean;
  /** Layout animation is paused right around a drag so transforms do not fight. */
  layoutOn: boolean;
  snapX: boolean;
  /** In the column on the side tabs move up and down too. */
  onSide?: boolean;
  detaching?: boolean;
  tabMotion: TabMotion;
  groupColor?: TabGroupColor;
  /** Its place in a pair shown side by side. */
  side?: SplitSide;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onMenu: (e: ReactMouseEvent, id: string) => void;
  onHoverEnter: (id: string, el: HTMLElement) => void;
  onHoverLeave: () => void;
};

/** The tabs grow only once the mouse leaves the strip, so the next cross comes right under it. */
function holdTabWidth(cross: HTMLElement) {
  const strip = cross.closest<HTMLElement>('.tabs');
  const tab = cross.closest<HTMLElement>('.tab');
  if (!strip || !tab) return;
  strip.style.setProperty('--tab-hold', `${tab.offsetWidth}px`);
  strip.addEventListener('pointerleave', letTabsGrow, { once: true });
}

function letTabsGrow(this: HTMLElement) {
  this.style.removeProperty('--tab-hold');
}

const systemDrag = Boolean(window.shell?.systemTabDrag);

export function TabItem({
  tab: t,
  active,
  hot,
  motionOff,
  layoutOn,
  snapX,
  onSide,
  detaching,
  tabMotion,
  groupColor,
  side,
  onActivate,
  onClose,
  onMenu,
  onHoverEnter,
  onHoverLeave,
}: TabItemProps) {
  const tr = useT();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({ id: t.id });
  const driven = useStore((s) => {
    // Almost always nobody drives anything, and then this must cost nothing.
    for (const _ in s.drivenPages) return Boolean(s.drivenPages[webContentsIdOf(t.id) ?? -1]);
    return false;
  });
  /** An icon that did not load, so that the globe can take its place. */
  const [noIcon, setNoIcon] = useState<string | undefined>();
  const x = transform?.x ?? 0;
  const y = onSide ? (transform?.y ?? 0) : 0;
  const style = {
    originX: 0,
    zIndex: isDragging ? 2 : undefined,
    ...(groupColor ? { '--tab-group-color': `var(--group-${groupColor})` } : {}),
  } as unknown as CSSProperties;

  const glide =
    isDragging || motionOff || snapX ? { duration: 0 } : { duration: 0.2, ease: EASE_SPRING };

  const SoundIcon = t.camera ? Video : t.mic ? Mic : t.muted ? VolumeX : Volume2;
  const soundTitle = [
    t.camera && tr('tabs.usesCamera'),
    t.mic && tr('tabs.usesMic'),
    tr(t.muted ? 'tabs.unmute' : 'tabs.mute'),
  ]
    .filter(Boolean)
    .join('. ');
  const label =
    t.discarded && !active
      ? tr('tabs.discardedTitle', {
          title: t.title || formatUrlPlain(t.url) || tr('tabs.untitled'),
        })
      : t.mode === 'tor'
        ? tr('tabs.torTabTitle')
        : `${t.title || (t.url ? formatUrlPlain(t.url) : '')}${t.second ? ` (${tr('tabs.secondAccount')})` : ''}`;

  return (
    <motion.button
      ref={setNodeRef}
      type="button"
      layout={layoutOn && !motionOff}
      {...attributes}
      {...listeners}
      draggable={systemDrag}
      aria-label={label}
      data-tab-id={t.id}
      className={`tab ${active ? 'active' : ''} ${t.mode === 'tor' ? 'tor-tab' : ''} ${t.mode === 'private' ? 'private-tab' : ''} ${t.pinned ? 'pinned' : ''} ${t.muted ? 'muted-tab' : ''} ${t.discarded && !active ? 'is-discarded' : ''} ${groupColor ? 'in-group' : ''} ${isDragging ? 'is-dragging' : ''} ${detaching ? 'is-detaching' : ''} ${side ? `in-split split-${side}` : ''} ${t.second ? 'second-account' : ''}`}
      onClick={() => onActivate(t.id)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') onHoverEnter(t.id, e.currentTarget);
      }}
      onPointerLeave={onHoverLeave}
      onPointerDown={(e) => {
        onHoverLeave();
        listeners?.onPointerDown?.(e);
        if (systemDrag && e.button === 0) {
          prepareDragImage({ ...t, title: t.title || t.url }, getTabThumb(t.id, t.url));
          window.addEventListener('pointerup', dropDragImage, { once: true });
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e, t.id);
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose(t.id);
        }
      }}
      initial={tabMotion.initial}
      animate={{ ...tabMotion.animate, x, y }}
      exit={tabMotion.exit}
      transition={{
        ...tabMotion.transition,
        x: glide,
        y: glide,
      }}
      style={style}
    >
      {active && !motionOff && (
        <motion.span
          className="tab-indicator"
          layoutId="tab-active-indicator"
          transition={{ type: 'spring', stiffness: 420, damping: 38 }}
        />
      )}
      {active && motionOff && <span className="tab-indicator" />}
      {t.mode === 'tor' ? (
        <span className="tab-onion" aria-hidden>
          ◉
        </span>
      ) : t.favicon && t.favicon !== noIcon ? (
        <img
          className="tab-fav"
          src={t.favicon}
          alt=""
          width={14}
          height={14}
          draggable={false}
          onError={() => setNoIcon(t.favicon)}
        />
      ) : (
        <Globe size={12} strokeWidth={1.8} className="tab-fav-fallback" />
      )}
      <span className="tab-title">
        {isInternalPageUrl(t.url)
          ? titleForInternalUrl(t.url, isTorTab(t), isPrivateTab(t))
          : t.title || tr('tabs.untitled')}
      </span>
      {!t.pinned && hot >= 3 && !t.discarded && (
        <span className="tab-cpu-hint" title={tr('tabs.highCpuSleep')}>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void sleepTabNow(t.id);
            }}
          >
            <Moon size={11} strokeWidth={1.75} />
          </button>
        </span>
      )}
      {driven && (
        <span
          className="tab-driven"
          role="img"
          title={tr('guard.tab')}
          aria-label={tr('guard.tab')}
        >
          <MousePointerClick size={12} strokeWidth={2} />
        </span>
      )}
      {(t.mic || t.camera || t.muted || t.audible) && !t.discarded && (
        <span
          className={`tab-sound ${t.mic || t.camera ? 'is-live' : ''}`}
          role="button"
          tabIndex={-1}
          title={soundTitle}
          aria-label={soundTitle}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            useStore.getState().muteTab(t.id);
          }}
        >
          <SoundIcon size={13} strokeWidth={1.9} />
        </span>
      )}
      <span
        className="tab-x"
        role="button"
        aria-label={tr('tabs.closeTab')}
        tabIndex={-1}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          holdTabWidth(e.currentTarget);
          onClose(t.id);
        }}
      >
        <X size={12} />
      </span>
    </motion.button>
  );
}
