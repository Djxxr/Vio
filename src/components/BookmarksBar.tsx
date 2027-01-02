import { ask } from '../lib/ask';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MENU_MOTION } from '../lib/motionPresets';
import { AnimatePresence, motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { Folder, LayoutGrid } from 'lucide-react';
import { useT } from '../i18n';
import { folderEntries, folderIdOf, type BookmarkEntry } from '../lib/bookmarkTree';
import { hostnameOf } from '../lib/favicon';
import { BookmarkFavicon } from './bookmarks/BookmarkFavicon';
import { FolderPanel, type EntryEvents } from './bookmarks/FolderPanel';
import { useEntryDrag } from './bookmarks/useEntryDrag';
import { NameDialog, type NameAsk } from './NameDialog';
import { useLinkPreview } from '../hooks/useLinkPreview';
import { LinkPreviewPopover } from '../features/tabs/LinkPreviewPopover';
import { fitMenu } from '../lib/fitMenu';
import {
  BOOKMARKS_BAR_FOLDER_ID,
  BOOKMARKS_URL,
  HOME_URL,
  TOR_HOME_URL,
  useStore,
  type Bookmark,
  type BookmarkFolder,
  type BookmarksBarMode,
} from '../store';
import { addBookmarkWithToast } from '../lib/bookmarkToast';
import { namelessTitle } from '../lib/url-display';

export type OpenBookmarkOpts = {
  newTab?: boolean;
  background?: boolean;
  private?: boolean;
};

type Props = {
  onOpen: (url: string, opts?: OpenBookmarkOpts) => void;
  onEdit: (bookmark: Bookmark, at: { x: number; y: number }) => void;
  activeUrl?: string;
};

type CtxTarget =
  | { kind: 'bookmark'; bookmark: Bookmark; x: number; y: number }
  | { kind: 'folder'; folder: BookmarkFolder; x: number; y: number }
  | { kind: 'bar'; x: number; y: number }
  | null;

const barBookmarks = (bookmarks: Bookmark[]) =>
  bookmarks.filter((b) => folderIdOf(b) === BOOKMARKS_BAR_FOLDER_ID);

export function hasBookmarksBarContent(bookmarks: Bookmark[], folders: BookmarkFolder[]): boolean {
  return (
    barBookmarks(bookmarks).length > 0 ||
    folders.some((f) => f.parentId === BOOKMARKS_BAR_FOLDER_ID)
  );
}

function collectFolderUrls(
  bookmarks: Bookmark[],
  folders: BookmarkFolder[],
  folderId: string,
): string[] {
  return folderEntries(folders, bookmarks, folderId).flatMap((e) =>
    e.kind === 'bookmark' ? [e.bookmark.url] : collectFolderUrls(bookmarks, folders, e.folder.id),
  );
}

export function shouldShowBookmarksBar(mode: BookmarksBarMode, activeUrl?: string): boolean {
  if (mode === 'always') return true;
  if (mode === 'never') return false;
  const u = activeUrl || '';
  return u === HOME_URL || u === TOR_HOME_URL || u === '' || u.startsWith('about:home');
}

const entryId = (e: BookmarkEntry) => (e.kind === 'folder' ? e.folder.id : e.bookmark.id);
const entryTitle = (e: BookmarkEntry) => (e.kind === 'folder' ? e.folder.title : e.bookmark.title);

/** Clicks here leave the open folders alone. */
const KEEP_OPEN =
  '.bookmarks-bar-item, .bookmarks-bar-overflow-btn, .bookmarks-bar-submenu, .bookmarks-ctx, .name-dialog';

function parseDropUrl(dt: DataTransfer): string | null {
  const uri = dt
    .getData('text/uri-list')
    ?.split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#'));
  if (uri && /^https?:\/\//i.test(uri)) return uri;
  const plain = (dt.getData('text/plain') || '').trim();
  if (/^https?:\/\//i.test(plain)) return plain;
  const tabUrl = dt.getData('application/x-vio-tab-url')?.trim();
  if (tabUrl && /^https?:\/\//i.test(tabUrl)) return tabUrl;
  return null;
}

export function BookmarksBar({ onOpen, onEdit, activeUrl }: Props) {
  const t = useT();
  const mode = useStore(
    (s) => s.settings.bookmarksBarMode ?? (s.settings.showBookmarksBar ? 'always' : 'never'),
  );
  const linkPreviewEnabled = useStore((s) => s.settings.linkPreviewEnabled !== false);
  const bookmarks = useStore((s) => s.bookmarks);
  const bookmarkFolders = useStore((s) => s.bookmarkFolders);
  const show =
    hasBookmarksBarContent(bookmarks, bookmarkFolders) && shouldShowBookmarksBar(mode, activeUrl);
  const removeBookmark = useStore((s) => s.removeBookmark);
  const updateBookmark = useStore((s) => s.updateBookmark);
  const placeEntry = useStore((s) => s.placeBookmarkEntry);
  const removeFolder = useStore((s) => s.removeBookmarkFolder);
  const addBookmarkFolder = useStore((s) => s.addBookmarkFolder);
  const updateBookmarkFolder = useStore((s) => s.updateBookmarkFolder);
  const newTab = useStore((s) => s.newTab);
  const linkPreview = useLinkPreview(linkPreviewEnabled && show);

  const onLinkPreview = useCallback(
    (p: { url: string; x: number; y: number } | null) => {
      if (!p) {
        linkPreview.scheduleClose();
        return;
      }
      linkPreview.show({ url: p.url, x: p.x, y: p.y, partition: 'persist:main' });
    },
    [linkPreview],
  );

  const [ctx, setCtx] = useState<CtxTarget>(null);
  const [naming, setNaming] = useState<NameAsk | null>(null);
  const closeNaming = useCallback(() => setNaming(null), []);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  /** Open lists, each one opened from the one before. The bar's own id stands for the » list. */
  const [open, setOpen] = useState<{ id: string; anchor: DOMRect }[]>([]);
  const [dropOver, setDropOver] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; domain: string } | null>(
    null,
  );

  const wrapRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const tipTimer = useRef<number | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);

  const clearTipTimer = useCallback(() => {
    if (tipTimer.current != null) {
      window.clearTimeout(tipTimer.current);
      tipTimer.current = null;
    }
  }, []);

  const hideTip = useCallback(() => {
    clearTipTimer();
    setTip(null);
  }, [clearTipTimer]);

  const scheduleTip = useCallback(
    (e: React.MouseEvent, title: string, url: string) => {
      clearTipTimer();
      const x = e.clientX;
      const y = e.clientY;
      tipTimer.current = window.setTimeout(() => {
        tipTimer.current = null;
        setTip({ x, y: y + 14, title, domain: hostnameOf(url) });
      }, 500);
    },
    [clearTipTimer],
  );

  useEffect(
    () => () => {
      clearTipTimer();
      window.clearTimeout(hoverTimer.current);
    },
    [clearTipTimer],
  );

  const entries = useMemo(
    () => folderEntries(bookmarkFolders, bookmarks, BOOKMARKS_BAR_FOLDER_ID),
    [bookmarks, bookmarkFolders],
  );

  // More than this never fits, whatever the screen: a bar with only icons takes some 28 pixels for each.
  const mayFit = useMemo(() => entries.slice(0, Math.ceil(window.screen.width / 24)), [entries]);
  const visibleEntries = visibleCount == null ? mayFit : entries.slice(0, visibleCount);
  const overflowEntries = visibleCount == null ? [] : entries.slice(visibleCount);

  useLayoutEffect(() => {
    if (!show) return;
    const wrap = wrapRef.current;
    const measure = measureRef.current;
    if (!wrap || !measure) return;
    const fit = () => {
      const room = wrap.clientWidth - 70;
      let used = 0;
      let count = 0;
      for (const node of measure.querySelectorAll<HTMLElement>('[data-bar-entry]')) {
        used += node.offsetWidth + 1;
        if (used > room && count > 0) break;
        count += 1;
      }
      setVisibleCount(count);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(wrap);
    return () => watch.disconnect();
  }, [show, mayFit]);

  const closeFolders = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    setOpen((v) => (v.length ? [] : v));
  }, []);

  const openFolder = useCallback((id: string, el: HTMLElement) => {
    const panel = el.closest<HTMLElement>('[data-level]');
    const level = panel ? Number(panel.dataset.level) + 1 : 0;
    const anchor = el.getBoundingClientRect();
    setOpen((v) => (v[level]?.id === id ? v : [...v.slice(0, level), { id, anchor }]));
  }, []);

  const drag = useEntryDrag({
    onDrop: placeEntry,
    onRest: (el) => openFolder(el.dataset.id!, el),
  });
  const dragging = drag.item !== null;
  useEffect(() => {
    if (dragging) hideTip();
  }, [dragging, hideTip]);

  const menuOpen = ctx !== null || open.length > 0;
  useEffect(() => {
    if (!menuOpen) return;
    const closeAll = () => {
      setCtx(null);
      closeFolders();
    };
    const down = (e: MouseEvent) => {
      const el = e.target as Element;
      if (!el.closest('.bookmarks-ctx')) setCtx(null);
      if (!el.closest(KEEP_OPEN)) closeFolders();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.name-dialog')) closeAll();
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', closeAll);
    // A click into a web page takes the focus away without any mouse event here.
    window.addEventListener('blur', closeAll);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', closeAll);
      window.removeEventListener('blur', closeAll);
    };
  }, [menuOpen, closeFolders]);

  const openAllBookmarks = useCallback(() => {
    useStore.getState().openLibrary(BOOKMARKS_URL);
  }, []);

  const events: EntryEvents = {
    markOf: drag.markOf,
    onDragEntry: (e, item) => {
      hideTip();
      drag.start(e, item);
    },
    onOpenEntry: (e, entry, el) => {
      if (drag.justDragged.current) return;
      hideTip();
      window.clearTimeout(hoverTimer.current);
      if (entry.kind === 'folder') {
        if (e.button !== 0) return;
        if (open.length === 1 && open[0].id === entry.folder.id) closeFolders();
        else openFolder(entry.folder.id, el);
        return;
      }
      const { url } = entry.bookmark;
      if (e.button === 1 || e.ctrlKey || e.metaKey) {
        onOpen(url, { newTab: true, background: true });
      } else {
        onOpen(url);
        closeFolders();
      }
    },
    onEnterEntry: (e, entry, el) => {
      if (dragging) return;
      window.clearTimeout(hoverTimer.current);
      const level = Number(el.closest<HTMLElement>('[data-level]')?.dataset.level ?? -1);
      const folder = entry.kind === 'folder' ? entry.folder.id : null;
      if (level < 0) {
        if (folder && open.length) openFolder(folder, el);
      } else {
        hoverTimer.current = window.setTimeout(() => {
          if (folder) openFolder(folder, el);
          else setOpen((v) => (v.length > level + 1 ? v.slice(0, level + 1) : v));
        }, 180);
      }
      if (entry.kind === 'folder') return;
      if (e.shiftKey) onLinkPreview({ url: entry.bookmark.url, x: e.clientX, y: e.clientY });
      else scheduleTip(e, entry.bookmark.title, entry.bookmark.url);
    },
    onLeaveEntry: () => {
      hideTip();
      onLinkPreview(null);
    },
    onMenuEntry: (e, entry) => {
      e.preventDefault();
      e.stopPropagation();
      hideTip();
      setCtx({ ...entry, x: e.clientX, y: e.clientY });
    },
  };

  const addDroppedUrl = useCallback((url: string, folderId = BOOKMARKS_BAR_FOLDER_ID) => {
    let title = url;
    try {
      title = new URL(url).hostname.replace(/^www\./, '') || url;
    } catch {}
    addBookmarkWithToast({ title, url, folderId });
  }, []);

  const onNativeDragOver = (e: React.DragEvent) => {
    if (
      [...e.dataTransfer.types].some(
        (x) => x === 'text/uri-list' || x === 'text/plain' || x === 'application/x-vio-tab-url',
      )
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDropOver(true);
    }
  };

  const onNativeDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropOver(false);
    const url = parseDropUrl(e.dataTransfer);
    const folder = (e.target as Element).closest<HTMLElement>('[data-entry="folder"]');
    if (url) addDroppedUrl(url, folder?.dataset.id);
  };

  const askNewFolder = (parentId: string) => {
    if (ctx) {
      setNaming({
        x: ctx.x,
        y: ctx.y,
        label: t('internal.bookmarksFolderNamePrompt'),
        onSave: (title) => addBookmarkFolder({ title, parentId }),
      });
    }
    setCtx(null);
  };

  if (!show) return null;

  const openMany = (list: BookmarkEntry[]) => {
    list
      .flatMap((e) => (e.kind === 'bookmark' ? [e.bookmark.url] : []))
      .forEach((url, i) => onOpen(url, { newTab: true, background: i > 0 }));
  };

  const barItem = (entry: BookmarkEntry) => (
    <>
      {entry.kind === 'folder' ? (
        <Folder size={16} strokeWidth={1.75} />
      ) : (
        <BookmarkFavicon url={entry.bookmark.url} />
      )}
      {entry.kind === 'folder' || !entry.bookmark.iconOnly ? (
        <span>{entryTitle(entry)}</span>
      ) : null}
    </>
  );
  const moreOpen = open[0]?.id === BOOKMARKS_BAR_FOLDER_ID;

  return (
    <>
      <div
        className={`bookmarks-bar-wrap${dropOver ? ' drop-over' : ''}`}
        ref={wrapRef}
        onDragOver={onNativeDragOver}
        onDragLeave={() => setDropOver(false)}
        onDrop={onNativeDrop}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('.bookmarks-bar-item')) return;
          e.preventDefault();
          setCtx({ kind: 'bar', x: e.clientX, y: e.clientY });
        }}
      >
        <button
          type="button"
          className="bookmarks-bar-grid"
          aria-label={t('bookmarks.barAll')}
          onClick={openAllBookmarks}
          onMouseEnter={(e) => scheduleTip(e, t('bookmarks.barAll'), '')}
          onMouseLeave={hideTip}
        >
          <LayoutGrid size={15} strokeWidth={1.75} />
        </button>
        <span className="bookmarks-bar-sep" aria-hidden />

        <div
          className="bookmarks-bar"
          role="toolbar"
          aria-label={t('bookmarks.barAria')}
          data-entries={BOOKMARKS_BAR_FOLDER_ID}
        >
          {visibleEntries.map((entry, i) => {
            const id = entryId(entry);
            const isOpen = open[0]?.id === id;
            const next = overflowEntries[0];
            return (
              <button
                key={id}
                type="button"
                data-entry={entry.kind}
                data-id={id}
                data-parent={BOOKMARKS_BAR_FOLDER_ID}
                data-next={next && i === visibleEntries.length - 1 ? entryId(next) : undefined}
                aria-label={entryTitle(entry)}
                aria-haspopup={entry.kind === 'folder' ? 'menu' : undefined}
                aria-expanded={entry.kind === 'folder' ? isOpen : undefined}
                className={`bookmarks-bar-item${isOpen ? ' open' : ''}${
                  drag.item?.id === id ? ' dragging' : ''
                }${drag.markOf(id)}`}
                onPointerDown={(e) => events.onDragEntry(e, { id, title: entryTitle(entry) })}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onClick={(e) => events.onOpenEntry(e, entry, e.currentTarget)}
                onAuxClick={(e) => {
                  if (e.button === 1) events.onOpenEntry(e, entry, e.currentTarget);
                }}
                onMouseEnter={(e) => events.onEnterEntry(e, entry, e.currentTarget)}
                onMouseLeave={events.onLeaveEntry}
                onContextMenu={(e) => events.onMenuEntry(e, entry)}
              >
                {barItem(entry)}
              </button>
            );
          })}
        </div>

        {overflowEntries.length ? (
          <button
            type="button"
            data-entry="folder"
            data-id={BOOKMARKS_BAR_FOLDER_ID}
            data-parent={BOOKMARKS_BAR_FOLDER_ID}
            className={`bookmarks-bar-overflow-btn${moreOpen ? ' open' : ''}`}
            title={t('bookmarks.barMore')}
            aria-label={t('bookmarks.barMore')}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={(e) => {
              if (moreOpen) closeFolders();
              else openFolder(BOOKMARKS_BAR_FOLDER_ID, e.currentTarget);
            }}
          >
            »
          </button>
        ) : null}

        <div className="bookmarks-bar bookmarks-bar-measure" ref={measureRef} aria-hidden>
          {mayFit.map((entry) => (
            <span key={entryId(entry)} data-bar-entry className="bookmarks-bar-item">
              {barItem(entry)}
            </span>
          ))}
        </div>
      </div>

      {createPortal(
        <>
          {open.map((panel, level) => (
            <FolderPanel
              key={panel.id}
              id={panel.id}
              level={level}
              entries={
                panel.id === BOOKMARKS_BAR_FOLDER_ID
                  ? overflowEntries
                  : folderEntries(bookmarkFolders, bookmarks, panel.id)
              }
              anchor={panel.anchor}
              openId={open[level + 1]?.id}
              onOpenAll={() => {
                closeFolders();
                openMany(
                  panel.id === BOOKMARKS_BAR_FOLDER_ID
                    ? overflowEntries
                    : folderEntries(bookmarkFolders, bookmarks, panel.id),
                );
              }}
              events={events}
            />
          ))}
          {drag.item ? (
            <div className="bookmarks-bar-ghost" style={{ left: drag.at.x, top: drag.at.y }}>
              {drag.item.title}
            </div>
          ) : null}
        </>,
        document.querySelector('.app') ?? document.body,
      )}

      <AnimatePresence>
        {ctx ? (
          <motion.div
            {...MENU_MOTION}
            className="bookmarks-ctx"
            ref={fitMenu}
            style={{ left: ctx.x, top: ctx.y }}
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
          >
            {ctx.kind === 'bookmark' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpen(ctx.bookmark.url);
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxOpen')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpen(ctx.bookmark.url, { newTab: true, background: true });
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxOpenTab')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpen(ctx.bookmark.url, { private: true });
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxOpenPrivate')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { bookmark, x, y } = ctx;
                    setNaming({
                      x,
                      y,
                      label: t('internal.bookmarksName'),
                      initial: bookmark.iconOnly ? '' : bookmark.title,
                      emptyHint: t('bookmarks.noName'),
                      onSave: (title) =>
                        updateBookmark(
                          bookmark.id,
                          title
                            ? { title, iconOnly: false }
                            : { title: namelessTitle(bookmark.url), iconOnly: true },
                        ),
                    });
                    setCtx(null);
                  }}
                >
                  {t('internal.bookmarksRename')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onEdit(ctx.bookmark, { x: ctx.x, y: ctx.y });
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxEdit')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    updateBookmark(ctx.bookmark.id, { iconOnly: !ctx.bookmark.iconOnly });
                    setCtx(null);
                  }}
                >
                  {ctx.bookmark.iconOnly ? t('bookmarks.ctxShowTitle') : t('bookmarks.ctxIconOnly')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger-text"
                  onClick={() => {
                    removeBookmark(ctx.bookmark.id);
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxDelete')}
                </button>
              </>
            ) : null}

            {ctx.kind === 'folder' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const urls = collectFolderUrls(bookmarks, bookmarkFolders, ctx.folder.id);
                    urls.forEach((u, i) => onOpen(u, { newTab: true, background: i > 0 }));
                    setCtx(null);
                  }}
                >
                  {t('bookmarks.ctxOpenAll')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { folder, x, y } = ctx;
                    setNaming({
                      x,
                      y,
                      label: t('bookmarks.folderName'),
                      initial: folder.title,
                      onSave: (title) => updateBookmarkFolder(folder.id, { title }),
                    });
                    setCtx(null);
                  }}
                >
                  {t('internal.bookmarksRename')}
                </button>
                <button type="button" role="menuitem" onClick={() => askNewFolder(ctx.folder.id)}>
                  {t('bookmarks.ctxNewFolder')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger-text"
                  onClick={async () => {
                    const { id, title } = ctx.folder;
                    setCtx(null);
                    closeFolders();
                    const text = t('internal.bookmarksRemoveFolderConfirm', { title });
                    if (await ask({ text, yes: t('common.delete'), danger: true }))
                      removeFolder(id);
                  }}
                >
                  {t('bookmarks.ctxDelete')}
                </button>
              </>
            ) : null}

            {ctx.kind === 'bar' ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => askNewFolder(BOOKMARKS_BAR_FOLDER_ID)}
              >
                {t('bookmarks.ctxNewFolder')}
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {naming ? <NameDialog ask={naming} onClose={closeNaming} /> : null}

      {tip ? (
        <div className="bookmarks-bar-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          {tip.title !== tip.domain && <strong>{tip.title}</strong>}
          {tip.domain ? <span>{tip.domain}</span> : null}
        </div>
      ) : null}

      <LinkPreviewPopover
        target={linkPreview.target}
        onClose={linkPreview.close}
        onHoldChange={linkPreview.onHoldChange}
        onOpenTab={(url) => newTab(url)}
      />
    </>
  );
}
