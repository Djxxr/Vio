/**
 * Sync Zustand bookmarks ↔ electron/bookmarks.cjs (djxxr-bookmarks.json).
 * Call once after store rehydrate; mutations debounce-flush to disk.
 */
import { useStore, type Bookmark, type BookmarkFolder } from '../store';

let wired = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** True while bookmarks come from disk or another window (nothing to save back). */
let applying = false;

function flushNow() {
  if (!flushTimer) return;
  clearTimeout(flushTimer);
  flushTimer = null;
  const { bookmarks, bookmarkFolders } = useStore.getState();
  void window.shell?.bookmarksReplace?.({ bookmarks, folders: bookmarkFolders }).catch(() => {
    /* */
  });
}

function scheduleFlush() {
  if (applying) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flushNow, 280);
}

function apply(data: { bookmarks?: unknown; folders?: unknown } | null | undefined) {
  if (!Array.isArray(data?.bookmarks) || !Array.isArray(data?.folders)) return false;
  applying = true;
  useStore.setState({
    bookmarks: data.bookmarks as Bookmark[],
    bookmarkFolders: data.folders as BookmarkFolder[],
  });
  applying = false;
  return true;
}

export async function initBookmarksDiskSync(): Promise<void> {
  if (wired) return;
  wired = true;

  const state = useStore.getState();
  try {
    const mig = await window.shell?.bookmarksMigrate?.({
      bookmarks: state.bookmarks,
      folders: state.bookmarkFolders,
    });
    if (!mig?.ok || !apply(mig)) apply(await window.shell?.bookmarksGet?.());
  } catch {
    /* */
  }

  useStore.subscribe((s, prev) => {
    if (s.bookmarks === prev.bookmarks && s.bookmarkFolders === prev.bookmarkFolders) return;
    scheduleFlush();
  });
  // Unit tests load the store without a browser window.
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.shell?.onBookmarksChanged?.(apply);
  // Closing the window right after a change must not lose it.
  window.addEventListener('pagehide', flushNow);
}
