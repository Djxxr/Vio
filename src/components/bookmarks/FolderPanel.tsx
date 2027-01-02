import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { ChevronRight, Folder } from 'lucide-react';
import { namelessTitle } from '../../lib/url-display';
import { useT } from '../../i18n';
import type { BookmarkEntry } from '../../lib/bookmarkTree';
import { BookmarkFavicon } from './BookmarkFavicon';
import type { DragItem } from './useEntryDrag';

export type EntryEvents = {
  onOpenEntry: (e: MouseEvent, entry: BookmarkEntry, el: HTMLElement) => void;
  onEnterEntry: (e: MouseEvent, entry: BookmarkEntry, el: HTMLElement) => void;
  onLeaveEntry: () => void;
  onMenuEntry: (e: MouseEvent, entry: BookmarkEntry) => void;
  onDragEntry: (e: PointerEvent, item: DragItem) => void;
  markOf: (id: string) => string;
};

const GAP = 6;

/** The opened folder: a list under the bar, or next to the list that holds the folder. */
export function FolderPanel({
  id,
  level,
  entries,
  anchor,
  openId,
  onOpenAll,
  events,
}: {
  id: string;
  /** 0 = opened from the bar, 1 = from that list, and so on. */
  level: number;
  entries: BookmarkEntry[];
  anchor: DOMRect;
  /** Folder of this list that is open next to it. */
  openId?: string;
  onOpenAll: () => void;
  events: EntryEvents;
}) {
  const t = useT();
  const beside = level > 0;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 4 });

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = beside ? anchor.right + 2 : anchor.left;
    if (beside && left + w > window.innerWidth - GAP) left = anchor.left - w - 2;
    const top = beside ? anchor.top - 5 : anchor.bottom + 4;
    setPos({
      left: Math.max(GAP, Math.min(left, window.innerWidth - w - GAP)),
      top: Math.max(GAP, Math.min(top, window.innerHeight - h - GAP)),
    });
  }, [anchor, beside, entries.length]);

  const links = entries.filter((e) => e.kind === 'bookmark').length;
  return (
    <div
      ref={ref}
      className="bookmarks-bar-submenu"
      style={pos}
      role="menu"
      data-entries={id}
      data-level={level}
      onContextMenu={(e) => e.preventDefault()}
    >
      {entries.map((entry) => {
        const folder = entry.kind === 'folder';
        const key = folder ? entry.folder.id : entry.bookmark.id;
        const title = folder
          ? entry.folder.title
          : entry.bookmark.title.trim() || namelessTitle(entry.bookmark.url);
        return (
          <button
            key={key}
            type="button"
            role="menuitem"
            data-entry={entry.kind}
            data-id={key}
            data-parent={id}
            className={`bookmarks-bar-subitem${openId === key ? ' open' : ''}${events.markOf(key)}`}
            onPointerDown={(e) => events.onDragEntry(e, { id: key, title })}
            onClick={(e) => events.onOpenEntry(e, entry, e.currentTarget)}
            onAuxClick={(e) => {
              if (e.button === 1) events.onOpenEntry(e, entry, e.currentTarget);
            }}
            onMouseEnter={(e) => events.onEnterEntry(e, entry, e.currentTarget)}
            onMouseLeave={events.onLeaveEntry}
            onContextMenu={(e) => events.onMenuEntry(e, entry)}
          >
            {folder ? (
              <Folder size={16} strokeWidth={1.75} />
            ) : (
              <BookmarkFavicon url={entry.bookmark.url} />
            )}
            <span>{title}</span>
            {folder ? <ChevronRight size={14} className="bookmarks-bar-more" /> : null}
          </button>
        );
      })}
      {!entries.length ? <p>{t('bookmarks.folderEmpty')}</p> : null}
      {links > 1 ? (
        <>
          <hr />
          <button type="button" className="bookmarks-bar-subitem" onClick={onOpenAll}>
            {t('bookmarks.ctxOpenAll')}
          </button>
        </>
      ) : null}
    </div>
  );
}
