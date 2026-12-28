import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { formatUrlPlain, suggestDomainLabel } from '../lib/url-display';
import { exportNetscapeBookmarksHtml, parseNetscapeBookmarksHtml } from '../lib/bookmarksHtml';
import { countChromeImportPreview, parseChromeBookmarksJson } from '../lib/bookmarksChrome';
import { copyLinkWithToast } from '../lib/copyLink';
import { fold } from '../lib/fold';
import { toast } from '../lib/toast';
import {
  BOOKMARKS_BAR_FOLDER_ID,
  BOOKMARKS_OTHER_FOLDER_ID,
  useStore,
  type Bookmark as Bm,
  type BookmarkFolder,
} from '../store';
import { useT } from '../i18n';
import { Page, PageEmpty, PageSearch } from './pages/PageParts';
import { MenuButton, PointMenu } from './pages/PopMenu';
import { SiteIcon } from './pages/SiteIcon';

type Props = {
  onOpen: (url: string, opts?: { newTab?: boolean }) => void;
  onEditBookmark: (b: Bm) => void;
};

type ProfileRow = { browser: string; path: string; exists: boolean };
type FolderView = { id: string; title: string; fixed: boolean; items: Bm[] };

/** Rows a folder shows before "N more". One extra row is shown rather than "1 more". */
const PREVIEW = 8;

const folderIdOf = (b: Bm) => b.folderId ?? BOOKMARKS_OTHER_FOLDER_ID;

function folderViews(
  folders: BookmarkFolder[],
  bookmarks: Bm[],
  t: (key: string) => string,
): FolderView[] {
  const byFolder = new Map<string, Bm[]>();
  const known = new Set(folders.map((f) => f.id));
  for (const b of bookmarks) {
    // A bookmark whose folder is gone still has to be reachable.
    const id = known.has(folderIdOf(b)) ? folderIdOf(b) : BOOKMARKS_OTHER_FOLDER_ID;
    const list = byFolder.get(id);
    if (list) list.push(b);
    else byFolder.set(id, [b]);
  }
  const own = folders
    .filter((f) => f.id !== BOOKMARKS_BAR_FOLDER_ID && f.id !== BOOKMARKS_OTHER_FOLDER_ID)
    .sort((a, b) => a.title.localeCompare(b.title, 'pl'))
    .map((f) => ({ id: f.id, title: f.title, fixed: false }));
  return [
    { id: BOOKMARKS_BAR_FOLDER_ID, title: t('folders.bookmarksBar'), fixed: true },
    ...own,
    { id: BOOKMARKS_OTHER_FOLDER_ID, title: t('folders.otherBookmarks'), fixed: true },
  ].map((f) => ({ ...f, items: byFolder.get(f.id) ?? [] }));
}

function NameField({
  initial,
  label,
  onDone,
}: {
  initial: string;
  label: string;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v?.trim() || null);
  };
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      className="pg-field bmk-name"
      value={value}
      aria-label={label}
      placeholder={label}
      autoFocus
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e: ReactKeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(value);
        if (e.key === 'Escape') finish(null);
      }}
    />
  );
}

function BookmarkRow({
  bookmark,
  renaming,
  showHost,
  onOpen,
  onMenu,
  onRename,
  onRenamed,
}: {
  bookmark: Bm;
  renaming: boolean;
  showHost: boolean;
  onOpen: (newTab: boolean) => void;
  onMenu: (at: { x: number; y: number }) => void;
  onRename: () => void;
  onRenamed: (title: string | null) => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: bookmark.id,
    disabled: renaming,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  if (renaming) {
    return (
      <div ref={setNodeRef} style={style} className="bmk-row">
        <SiteIcon url={bookmark.url} label={bookmark.title} />
        <NameField
          initial={bookmark.title}
          label={t('internal.bookmarksName')}
          onDone={onRenamed}
        />
      </div>
    );
  }
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bmk-row pg-hover${isDragging ? ' dragging' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <button
        type="button"
        className="bmk-open"
        title={formatUrlPlain(bookmark.url, { maxLen: 160 })}
        {...attributes}
        {...listeners}
        onClick={(e) => onOpen(e.ctrlKey || e.metaKey)}
        onAuxClick={(e) => {
          if (e.button === 1) onOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'F2') onRename();
        }}
      >
        <SiteIcon url={bookmark.url} label={bookmark.title} />
        <span className="pg-ellipsis">{bookmark.title}</span>
        {showHost ? (
          <span className="bmk-host pg-ellipsis">{suggestDomainLabel(bookmark.url)}</span>
        ) : null}
      </button>
      <button
        type="button"
        className="pg-icon pg-on-hover"
        title={t('common.more')}
        aria-label={t('common.more')}
        onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
          const r = e.currentTarget.getBoundingClientRect();
          onMenu({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <MoreHorizontal size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Over a row → that row; over the empty part of a folder → the folder. */
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const rows = hits.filter((h) => !String(h.id).startsWith('folder:'));
  if (rows.length) return rows;
  return hits.length ? hits : closestCenter(args);
};

export function BookmarksPage({ onOpen, onEditBookmark }: Props) {
  const t = useT();
  const bookmarks = useStore((s) => s.bookmarks);
  const folders = useStore((s) => s.bookmarkFolders);
  const addFolder = useStore((s) => s.addBookmarkFolder);
  const updateFolder = useStore((s) => s.updateBookmarkFolder);
  const removeFolder = useStore((s) => s.removeBookmarkFolder);
  const removeBookmark = useStore((s) => s.removeBookmark);
  const updateBookmark = useStore((s) => s.updateBookmark);
  const mergeImported = useStore((s) => s.mergeImportedBookmarks);
  const reorder = useStore((s) => s.reorderBookmarks);
  const move = useStore((s) => s.moveBookmark);

  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; b: Bm } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void window.shell?.bookmarksDiscoverProfiles?.().then((list) => {
      if (Array.isArray(list)) setProfiles((list as ProfileRow[]).filter((p) => p.exists));
    });
  }, []);

  const needle = fold(q.trim());
  const views = useMemo(() => {
    const all = folderViews(folders, bookmarks, t);
    if (!needle) return all;
    return all
      .map((f) => ({
        ...f,
        items: f.items.filter(
          (b) => fold(b.title).includes(needle) || fold(b.url).includes(needle),
        ),
      }))
      .filter((f) => f.items.length);
  }, [folders, bookmarks, needle, t]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const dragged = dragId ? bookmarks.find((b) => b.id === dragId) : null;

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    const b = bookmarks.find((x) => x.id === id);
    if (!over || over === id || !b) return;
    if (over.startsWith('folder:')) {
      const target = over.slice('folder:'.length);
      if (target !== folderIdOf(b)) move(id, target);
      return;
    }
    const target = bookmarks.find((x) => x.id === over);
    if (!target) return;
    if (folderIdOf(target) !== folderIdOf(b)) move(id, folderIdOf(target));
    reorder(id, over);
  };

  const importText = (text: string, json: boolean) => {
    try {
      const n = json ? countChromeImportPreview(text) : 0;
      const parsed = json ? null : parseNetscapeBookmarksHtml(text);
      const count = parsed ? parsed.bookmarks.length : n;
      if (!count) {
        toast(t('internal.bookmarksImportNone'));
        return;
      }
      if (!window.confirm(t('internal.bookmarksImportConfirm', { n: count }))) return;
      mergeImported(parsed ?? parseChromeBookmarksJson(text));
    } catch (err) {
      toast(err instanceof Error ? err.message : t('internal.bookmarksImportFailed'));
    }
  };

  const importProfile = async (path: string) => {
    try {
      const text = await window.shell?.bookmarksReadProfile?.(path);
      if (text) importText(text, true);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('internal.bookmarksImportFailed'));
    }
  };

  const onExport = async () => {
    const html = exportNetscapeBookmarksHtml(
      folders,
      bookmarks,
      t('internal.bookmarksExportTitle'),
    );
    try {
      const res = await window.shell?.bookmarksSaveExport?.(html);
      if (res && !res.canceled && !res.ok) toast(res.error || t('internal.bookmarksExportFailed'));
    } catch (err) {
      toast(err instanceof Error ? err.message : t('internal.bookmarksExportFailed'));
    }
  };

  const importItems = (close: () => void) => (
    <>
      <button
        type="button"
        onClick={() => {
          close();
          fileRef.current?.click();
        }}
      >
        {t('internal.bookmarksImportHtml')}
      </button>
      {profiles.map((p) => (
        <button
          key={p.path}
          type="button"
          onClick={() => {
            close();
            void importProfile(p.path);
          }}
        >
          {t('internal.bookmarksImportFrom', { browser: p.browser })}
        </button>
      ))}
    </>
  );

  const empty = !bookmarks.length && views.length <= 2 && !adding;
  const newFolder = (
    <button type="button" className="pg-btn" onClick={() => setAdding(true)}>
      {t('internal.newFolder')}
    </button>
  );

  return (
    <Page
      className="bmk"
      title={t('internal.bookmarks')}
      tools={
        empty ? null : (
          <>
            <PageSearch value={q} onChange={setQ} placeholder={t('internal.searchBookmarks')} />
            {newFolder}
            <MenuButton label={t('internal.bookmarksTransfer')}>
              {(close) => (
                <>
                  {importItems(close)}
                  <hr />
                  <button
                    type="button"
                    disabled={!bookmarks.length}
                    onClick={() => {
                      close();
                      void onExport();
                    }}
                  >
                    {t('internal.bookmarksExportHtml')}
                  </button>
                </>
              )}
            </MenuButton>
          </>
        )
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".html,.htm,.json,text/html,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void f
            .text()
            .then((text) =>
              importText(text, /\.json$/i.test(f.name) || text.trimStart().startsWith('{')),
            );
        }}
      />
      {empty ? (
        <PageEmpty title={t('internal.bookmarksEmpty')} hint={t('internal.bookmarksAddHint')}>
          <div className="pg-empty-tools">
            <MenuButton label={t('internal.bookmarksImportBtn')}>{importItems}</MenuButton>
            {newFolder}
          </div>
        </PageEmpty>
      ) : !views.length ? (
        <PageEmpty title={t('internal.bookmarksEmptyQuery')} />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collide}
          onDragStart={(e) => setDragId(String(e.active.id))}
          onDragCancel={() => setDragId(null)}
          onDragEnd={onDragEnd}
        >
          <div className="bmk-grid">
            {adding ? (
              <section className="bmk-folder">
                <header>
                  <NameField
                    initial=""
                    label={t('internal.bookmarksFolderNamePrompt')}
                    onDone={(title) => {
                      setAdding(false);
                      if (title) addFolder({ title, parentId: BOOKMARKS_OTHER_FOLDER_ID });
                    }}
                  />
                </header>
              </section>
            ) : null}
            {views.map((f) => (
              <Folder
                key={f.id}
                folder={f}
                full={Boolean(needle)}
                expanded={open.has(f.id)}
                onToggle={() =>
                  setOpen((prev) => {
                    const next = new Set(prev);
                    if (!next.delete(f.id)) next.add(f.id);
                    return next;
                  })
                }
                renaming={renaming === `folder:${f.id}`}
                onRename={() => setRenaming(`folder:${f.id}`)}
                onRenamed={(title) => {
                  setRenaming(null);
                  if (title) updateFolder(f.id, { title });
                }}
                onRemove={() => {
                  if (
                    window.confirm(t('internal.bookmarksRemoveFolderConfirm', { title: f.title }))
                  )
                    removeFolder(f.id);
                }}
                onOpenAll={() => f.items.forEach((b) => onOpen(b.url, { newTab: true }))}
                row={(b) => (
                  <BookmarkRow
                    key={b.id}
                    bookmark={b}
                    renaming={renaming === b.id}
                    showHost={Boolean(needle)}
                    onOpen={(newTab) => onOpen(b.url, { newTab })}
                    onMenu={(at) => setMenu({ ...at, b })}
                    onRename={() => setRenaming(b.id)}
                    onRenamed={(title) => {
                      setRenaming(null);
                      if (title) updateBookmark(b.id, { title });
                    }}
                  />
                )}
              />
            ))}
          </div>
          {/* On the app root: inside the fading page `position: fixed` would be off by its offset. */}
          {createPortal(
            <DragOverlay dropAnimation={null}>
              {dragged ? (
                <div className="bmk-row bmk-ghost">
                  <span className="bmk-open">
                    <SiteIcon url={dragged.url} label={dragged.title} />
                    <span className="pg-ellipsis">{dragged.title}</span>
                  </span>
                </div>
              ) : null}
            </DragOverlay>,
            document.querySelector('.app') ?? document.body,
          )}
        </DndContext>
      )}

      <PointMenu at={menu} onClose={() => setMenu(null)}>
        {menu ? (
          <BookmarkMenu
            bookmark={menu.b}
            folders={folderViews(folders, [], t)}
            close={() => setMenu(null)}
            onOpen={(newTab) => onOpen(menu.b.url, { newTab })}
            onEdit={() => onEditBookmark(menu.b)}
            onRename={() => setRenaming(menu.b.id)}
            onMove={(folder) => move(menu.b.id, folder)}
            onRemove={() => removeBookmark(menu.b.id)}
          />
        ) : null}
      </PointMenu>
    </Page>
  );
}

function Folder({
  folder,
  full,
  expanded,
  onToggle,
  renaming,
  onRename,
  onRenamed,
  onRemove,
  onOpenAll,
  row,
}: {
  folder: FolderView;
  /** Search results: every match is listed. */
  full: boolean;
  expanded: boolean;
  onToggle: () => void;
  renaming: boolean;
  onRename: () => void;
  onRenamed: (title: string | null) => void;
  onRemove: () => void;
  onOpenAll: () => void;
  row: (b: Bm) => React.ReactNode;
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: `folder:${folder.id}` });
  const { items } = folder;
  const long = !full && items.length > PREVIEW + 1;
  const shown = long && !expanded ? items.slice(0, PREVIEW) : items;
  return (
    <section ref={setNodeRef} className={`bmk-folder${isOver ? ' over' : ''}`}>
      <header>
        {renaming ? (
          <NameField
            initial={folder.title}
            label={t('internal.bookmarksFolderNamePrompt')}
            onDone={onRenamed}
          />
        ) : (
          <>
            <h2 className="pg-ellipsis">{folder.title}</h2>
            <span className="pg-count">{items.length}</span>
            {items.length || !folder.fixed ? (
              <MenuButton
                className="pg-icon pg-on-hover"
                title={t('internal.bookmarksFolderOptions', { title: folder.title })}
                label={<MoreHorizontal size={16} strokeWidth={1.75} />}
              >
                {(close) => {
                  const run = (fn: () => void) => () => {
                    close();
                    fn();
                  };
                  return (
                    <>
                      <button type="button" disabled={!items.length} onClick={run(onOpenAll)}>
                        {t('internal.bookmarksOpenAll')}
                      </button>
                      {folder.fixed ? null : (
                        <>
                          <button type="button" onClick={run(onRename)}>
                            {t('internal.bookmarksRename')}
                          </button>
                          <hr />
                          <button type="button" className="danger-text" onClick={run(onRemove)}>
                            {t('internal.bookmarksRemoveFolder')}
                          </button>
                        </>
                      )}
                    </>
                  );
                }}
              </MenuButton>
            ) : null}
          </>
        )}
      </header>
      <SortableContext items={shown.map((b) => b.id)} strategy={verticalListSortingStrategy}>
        {shown.map(row)}
      </SortableContext>
      {!items.length ? <p className="bmk-none">{t('internal.bookmarksFolderEmpty')}</p> : null}
      {long ? (
        <button type="button" className="bmk-more pg-hover" onClick={onToggle}>
          {expanded
            ? t('internal.showLess')
            : t('internal.showMore', { n: items.length - PREVIEW })}
        </button>
      ) : null}
    </section>
  );
}

function BookmarkMenu({
  bookmark,
  folders,
  close,
  onOpen,
  onEdit,
  onRename,
  onMove,
  onRemove,
}: {
  bookmark: Bm;
  folders: FolderView[];
  close: () => void;
  onOpen: (newTab: boolean) => void;
  onEdit: () => void;
  onRename: () => void;
  onMove: (folderId: string) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [moving, setMoving] = useState(false);
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  if (moving) {
    return (
      <>
        {folders
          .filter((f) => f.id !== folderIdOf(bookmark))
          .map((f) => (
            <button key={f.id} type="button" onClick={run(() => onMove(f.id))}>
              {f.title}
            </button>
          ))}
      </>
    );
  }
  return (
    <>
      <button type="button" onClick={run(() => onOpen(false))}>
        {t('common.open')}
      </button>
      <button type="button" onClick={run(() => onOpen(true))}>
        {t('internal.openInNewTab')}
      </button>
      <button type="button" onClick={run(() => copyLinkWithToast(bookmark.url))}>
        {t('chrome.copyLink')}
      </button>
      <hr />
      <button type="button" onClick={run(onRename)}>
        {t('internal.bookmarksRename')}
        <kbd>F2</kbd>
      </button>
      <button type="button" onClick={run(onEdit)}>
        {t('internal.bookmarksEdit')}
      </button>
      <button type="button" onClick={() => setMoving(true)}>
        {t('internal.bookmarksMoveToFolder')}
      </button>
      <hr />
      <button type="button" className="danger-text" onClick={run(onRemove)}>
        {t('common.delete')}
      </button>
    </>
  );
}
