import type { Bookmark, BookmarkFolder } from '../store/types';
import { BOOKMARKS_BAR_FOLDER_ID, BOOKMARKS_OTHER_FOLDER_ID } from '../store/constants';

export type BookmarkEntry =
  { kind: 'bookmark'; bookmark: Bookmark } | { kind: 'folder'; folder: BookmarkFolder };

export const folderIdOf = (b: Pick<Bookmark, 'folderId'>) =>
  b.folderId ?? BOOKMARKS_OTHER_FOLDER_ID;

export const parentIdOf = (f: BookmarkFolder) => f.parentId ?? BOOKMARKS_OTHER_FOLDER_ID;

const isRoot = (f: BookmarkFolder) =>
  f.id === BOOKMARKS_BAR_FOLDER_ID || f.id === BOOKMARKS_OTHER_FOLDER_ID;

export function childFolders(folders: BookmarkFolder[], parentId: string): BookmarkFolder[] {
  return folders.filter((f) => !isRoot(f) && parentIdOf(f) === parentId);
}

/** What a folder holds, in the order the user sees it: folders stand between the bookmarks. */
export function folderEntries(
  folders: BookmarkFolder[],
  bookmarks: Bookmark[],
  folderId: string,
): BookmarkEntry[] {
  const items = bookmarks.filter((b) => folderIdOf(b) === folderId);
  const subs = childFolders(folders, folderId);
  const placeOf = (f: BookmarkFolder) => Math.min(f.at ?? items.length, items.length);
  const out: BookmarkEntry[] = [];
  for (let i = 0; i <= items.length; i++) {
    for (const folder of subs) if (placeOf(folder) === i) out.push({ kind: 'folder', folder });
    if (i < items.length) out.push({ kind: 'bookmark', bookmark: items[i] });
  }
  return out;
}

const keyOf = (e: BookmarkEntry) => (e.kind === 'folder' ? e.folder.id : e.bookmark.id);

/** Folders keep their place between the bookmarks when the bookmark `id` goes away. */
export function foldersWithout(
  folders: BookmarkFolder[],
  bookmarks: Bookmark[],
  id: string,
): BookmarkFolder[] {
  const gone = bookmarks.find((b) => b.id === id);
  if (!gone) return folders;
  const parentId = folderIdOf(gone);
  const place = bookmarks.filter((b) => folderIdOf(b) === parentId).indexOf(gone);
  return folders.map((f) =>
    !isRoot(f) && parentIdOf(f) === parentId && f.at !== undefined && f.at > place
      ? { ...f, at: f.at - 1 }
      : f,
  );
}

/** Is `id` the folder itself or anywhere inside it? */
export function isInside(folders: BookmarkFolder[], id: string, folderId: string): boolean {
  const seen = new Set<string>();
  for (let at: string | undefined = id; at && !seen.has(at);) {
    if (at === folderId) return true;
    seen.add(at);
    const next: string = at;
    at = folders.find((f) => f.id === next)?.parentId;
  }
  return false;
}

/**
 * Puts a bookmark or a folder into `parentId`: in front of the entry `before`, or last when it is
 * null. Returns null when nothing can move (a folder into itself).
 */
export function placeEntry(
  state: { folders: BookmarkFolder[]; bookmarks: Bookmark[] },
  id: string,
  parentId: string,
  before: string | null,
): { folders: BookmarkFolder[]; bookmarks: Bookmark[] } | null {
  const folder = state.folders.find((f) => f.id === id);
  const bookmark = state.bookmarks.find((b) => b.id === id);
  if ((!folder && !bookmark) || before === id) return null;
  if (folder && (isRoot(folder) || isInside(state.folders, parentId, id))) return null;
  const from = folder ? parentIdOf(folder) : folderIdOf(bookmark!);

  const lists = new Map<string, BookmarkEntry[]>();
  for (const parent of new Set([from, parentId])) {
    lists.set(
      parent,
      folderEntries(state.folders, state.bookmarks, parent).filter((e) => keyOf(e) !== id),
    );
  }
  const target = lists.get(parentId)!;
  const found = before === null ? -1 : target.findIndex((e) => keyOf(e) === before);
  target.splice(
    found < 0 ? target.length : found,
    0,
    folder ? { kind: 'folder', folder } : { kind: 'bookmark', bookmark: bookmark! },
  );

  const touched = new Set<string>();
  const folders: BookmarkFolder[] = [];
  const bookmarks: Bookmark[] = [];
  for (const [parent, entries] of lists) {
    let at = 0;
    for (const e of entries) {
      touched.add(keyOf(e));
      if (e.kind === 'folder') folders.push({ ...e.folder, parentId: parent, at });
      else {
        bookmarks.push(
          e.bookmark.folderId === parent ? e.bookmark : { ...e.bookmark, folderId: parent },
        );
        at += 1;
      }
    }
  }
  return {
    folders: [...state.folders.filter((f) => !touched.has(f.id)), ...folders],
    bookmarks: [...state.bookmarks.filter((b) => !touched.has(b.id)), ...bookmarks],
  };
}

export type ImportedBookmarks = {
  folders: BookmarkFolder[];
  bookmarks: Omit<Bookmark, 'id'>[];
};

/**
 * Adds imported bookmarks. Folders and names stay as they were in the other browser, and the same
 * import done twice adds nothing. Older versions lost the folder of imported items (`folderId`
 * undefined): those are moved to their place instead of being added again.
 */
export function mergeBookmarks(
  state: { folders: BookmarkFolder[]; bookmarks: Bookmark[] },
  imported: ImportedBookmarks,
  roots: string[],
  newId: () => string,
): { folders: BookmarkFolder[]; bookmarks: Bookmark[]; added: number } {
  const folders = state.folders.map((f) => ({ ...f }));
  const before = new Map<string, number>();
  for (const b of state.bookmarks) {
    before.set(folderIdOf(b), (before.get(folderIdOf(b)) ?? 0) + 1);
  }
  const idOf = new Map(roots.map((id) => [id, id]));
  const used = new Set<string>();
  for (const f of imported.folders) {
    if (roots.includes(f.id)) continue;
    const parentId = idOf.get(f.parentId ?? '') ?? BOOKMARKS_OTHER_FOLDER_ID;
    const free = folders.filter((x) => x.title === f.title && !used.has(x.id));
    const same =
      free.find((x) => !roots.includes(x.id) && x.parentId === parentId) ??
      free.find((x) => !roots.includes(x.id) && x.parentId === undefined);
    const id = same?.id ?? newId();
    if (!same || same.parentId === undefined) {
      const place = f.at === undefined ? {} : { at: f.at + (before.get(parentId) ?? 0) };
      if (same) Object.assign(same, { parentId, ...place });
      else folders.push({ id, title: f.title, parentId, ...place });
    }
    idOf.set(f.id, id);
    used.add(id);
  }

  let kept = [...state.bookmarks];
  const taken = new Set<string>();
  const added: Bookmark[] = [];
  let count = 0;
  for (const b of imported.bookmarks) {
    const folderId = idOf.get(b.folderId ?? '') ?? BOOKMARKS_OTHER_FOLDER_ID;
    const twins = kept.filter((x) => x.url === b.url && !taken.has(x.id));
    const same = twins.find((x) => folderIdOf(x) === folderId && x.folderId !== undefined);
    if (same) {
      taken.add(same.id);
      continue;
    }
    const lost = twins.find((x) => x.folderId === undefined);
    if (lost) kept = kept.filter((x) => x !== lost);
    else count += 1;
    added.push({ ...b, id: lost?.id ?? newId(), folderId });
  }
  return { folders, bookmarks: [...kept, ...added], added: count };
}
