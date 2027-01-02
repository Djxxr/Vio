import { ask } from '../lib/ask';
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
import { formatUrlPlain, suggestDomainLabel, namelessTitle } from '../lib/url-display';
import { exportNetscapeBookmarksHtml, parseNetscapeBookmarksHtml } from '../lib/bookmarksHtml';
import { parseChromeBookmarksJson } from '../lib/bookmarksChrome';
import { childFolders, folderIdOf, isInside, parentIdOf } from '../lib/bookmarkTree';
import { addImportedBookmarks } from '../lib/browserImport';
import { forgetSiteIcons } from '../lib/siteIcons';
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
import { Switch } from './ui';
import { Page, PageEmpty, PageSearch } from './pages/PageParts';
import { openPage } from './pages/nav';
import { MenuButton, PointMenu } from './pages/PopMenu';
import { SiteIcon } from './pages/SiteIcon';

type Props = {
  onOpen: (url: string, opts?: { newTab?: boolean }) => void;
  onEditBookmark: (b: Bm) => void;
};

type FolderView = { id: string; title: string; path: string; fixed: boolean; items: Bm[] };

/** Rows a folder shows before "N more". One extra row is shown rather than "1 more". */
const PREVIEW = 8;

function folderViews(
  folders: BookmarkFolder[],
  bookmarks: Bm[],
  t: (key: string) => string,
): FolderView[] {
  const byFolder = new Map<string, Bm[]>();
  const known = new Set(folders.map((f) => f.id));
  for (const b of bookmarks) {
    const id = known.has(folderIdOf(b)) ? folderIdOf(b) : BOOKMARKS_OTHER_FOLDER_ID;
    const list = byFolder.get(id);
    if (list) list.push(b);
    else byFolder.set(id, [b]);
  }
  const out: Omit<FolderView, 'items'>[] = [];
  const seen = new Set<string>();
  const add = (parentId: string, path: string) => {
    for (const f of childFolders(folders, parentId)) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      out.push({ id: f.id, title: f.title, path, fixed: false });
      add(f.id, path ? `${path} / ${f.title}` : f.title);
    }
  };
  out.push({
    id: BOOKMARKS_BAR_FOLDER_ID,
    title: t('folders.bookmarksBar'),
    path: '',
    fixed: true,
  });
  add(BOOKMARKS_BAR_FOLDER_ID, '');
  add(BOOKMARKS_OTHER_FOLDER_ID, '');
  for (const f of folders)
    if (!seen.has(f.id) && !known.has(f.parentId ?? '')) add(f.parentId ?? '', '');
  out.push({
    id: BOOKMARKS_OTHER_FOLDER_ID,
    title: t('folders.otherBookmarks'),
    path: '',
    fixed: true,
  });
  return out.map((f) => ({ ...f, items: byFolder.get(f.id) ?? [] }));
}

function NameField({
  initial,
  label,
  emptyHint,
  onDone,
}: {
  initial: string;
  label: string;
  /** Set where an empty name can be saved: `onDone` then gets ''. */
  emptyHint?: string;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v === null ? null : v.trim() || (emptyHint ? '' : null));
  };
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      className="pg-field bmk-name"
      value={value}
      aria-label={label}
      placeholder={emptyHint ?? label}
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
          emptyHint={t('bookmarks.noName')}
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
        <span className="pg-ellipsis">{bookmark.title.trim() || namelessTitle(bookmark.url)}</span>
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

const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const rows = hits.filter((h) => !String(h.id).startsWith('folder:'));
  if (rows.length) return rows;
  return hits.length ? hits : closestCenter(args);
};

export function BookmarksPage({ onOpen, onEditBookmark }: Props) {
  const t = useT();
  const bookmarks = useStore((s) => s.bookmarks);
  const barAlways = useStore((s) => s.settings.bookmarksBarMode === 'always');
  const patchSettings = useStore((s) => s.patchSettings);
  const folders = useStore((s) => s.bookmarkFolders);
  const addFolder = useStore((s) => s.addBookmarkFolder);
  const updateFolder = useStore((s) => s.updateBookmarkFolder);
  const removeFolder = useStore((s) => s.removeBookmarkFolder);
  const removeBookmark = useStore((s) => s.removeBookmark);
  const updateBookmark = useStore((s) => s.updateBookmark);
  const reorder = useStore((s) => s.reorderBookmarks);
  const move = useStore((s) => s.moveBookmark);
  const placeEntry = useStore((s) => s.placeBookmarkEntry);

  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; b: Bm } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  /** Folders that the folder `id` can go into: not itself, its own content or where it is now. */
  const targetsFor = (id: string) => {
    const self = folders.find((f) => f.id === id);
    if (!self) return [];
    return folderViews(folders, [], t).filter(
      (f) => f.id !== parentIdOf(self) && !isInside(folders, f.id, id),
    );
  };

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
    const html = json ? null : parseNetscapeBookmarksHtml(text);
    const data = html ?? parseChromeBookmarksJson(text);
    if (!data.bookmarks.length) {
      toast(t('internal.bookmarksImportNone'));
      return;
    }
    toast(t('import.bookmarksAdded', { n: addImportedBookmarks(data) }));
    const icons = html?.icons;
    if (!icons?.size) return;
    // The icons are saved per bookmark, so the list has to reach the disk first.
    window.setTimeout(async () => {
      for (const [url, icon] of icons) await window.shell?.faviconCachePut?.(url, icon);
      forgetSiteIcons();
    }, 800);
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
          openPage('import');
        }}
      >
        {t('import.fromBrowser')}
      </button>
      <button
        type="button"
        onClick={() => {
          close();
          fileRef.current?.click();
        }}
      >
        {t('internal.bookmarksImportHtml')}
      </button>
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
            <label className="bmk-bar-switch">
              <Switch
                on={barAlways}
                onChange={(on) =>
                  patchSettings({
                    bookmarksBarMode: on ? 'always' : 'newtab',
                    showBookmarksBar: true,
                  })
                }
                aria-label={t('internal.barAlways')}
              />
              <span>{t('internal.barAlways')}</span>
            </label>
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
                onRemove={async () => {
                  const text = t('internal.bookmarksRemoveFolderConfirm', { title: f.title });
                  if (await ask({ text, yes: t('common.delete'), danger: true }))
                    removeFolder(f.id);
                }}
                targets={targetsFor(f.id)}
                onMove={(id) => placeEntry(f.id, id, null)}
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
                      if (title === null) return;
                      updateBookmark(
                        b.id,
                        title
                          ? { title, iconOnly: false }
                          : { title: namelessTitle(b.url), iconOnly: true },
                      );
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
                    <span className="pg-ellipsis">
                      {dragged.title.trim() || namelessTitle(dragged.url)}
                    </span>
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
  targets,
  onMove,
  onOpenAll,
  row,
}: {
  folder: FolderView;
  full: boolean;
  expanded: boolean;
  onToggle: () => void;
  renaming: boolean;
  onRename: () => void;
  onRenamed: (title: string | null) => void;
  onRemove: () => void;
  targets: FolderView[];
  onMove: (folderId: string) => void;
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
            <h2 className="pg-ellipsis" title={folder.path || undefined}>
              {folder.path ? <span className="bmk-path">{folder.path} / </span> : null}
              {folder.title}
            </h2>
            <span className="pg-count">{items.length}</span>
            {items.length || !folder.fixed ? (
              <MenuButton
                className="pg-icon pg-on-hover"
                title={t('internal.bookmarksFolderOptions', { title: folder.title })}
                label={<MoreHorizontal size={16} strokeWidth={1.75} />}
              >
                {(close) => (
                  <FolderOptions
                    folder={folder}
                    targets={targets}
                    close={close}
                    onOpenAll={onOpenAll}
                    onRename={onRename}
                    onMove={onMove}
                    onRemove={onRemove}
                  />
                )}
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

function FolderOptions({
  folder,
  targets,
  close,
  onOpenAll,
  onRename,
  onMove,
  onRemove,
}: {
  folder: FolderView;
  targets: FolderView[];
  close: () => void;
  onOpenAll: () => void;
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
  if (moving) return <FolderChoice folders={targets} onPick={(id) => run(() => onMove(id))()} />;
  return (
    <>
      <button type="button" disabled={!folder.items.length} onClick={run(onOpenAll)}>
        {t('internal.bookmarksOpenAll')}
      </button>
      {folder.fixed ? null : (
        <>
          <button type="button" onClick={run(onRename)}>
            {t('internal.bookmarksRename')}
          </button>
          <button type="button" onClick={() => setMoving(true)}>
            {t('internal.bookmarksMoveToFolder')}
          </button>
          <hr />
          <button type="button" className="danger-text" onClick={run(onRemove)}>
            {t('internal.bookmarksRemoveFolder')}
          </button>
        </>
      )}
    </>
  );
}

function FolderChoice({
  folders,
  onPick,
}: {
  folders: FolderView[];
  onPick: (id: string) => void;
}) {
  return (
    <>
      {folders.map((f) => (
        <button key={f.id} type="button" onClick={() => onPick(f.id)}>
          {f.path ? `${f.path} / ${f.title}` : f.title}
        </button>
      ))}
    </>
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
      <FolderChoice
        folders={folders.filter((f) => f.id !== folderIdOf(bookmark))}
        onPick={(id) => run(() => onMove(id))()}
      />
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
