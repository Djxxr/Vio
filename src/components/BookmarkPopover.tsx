import { ask } from '../lib/ask';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n';
import { folderTitle, folderTitleById, suggestFolderByDomain } from '../lib/bookmarkFolderSuggest';
import { BOOKMARKS_BAR_FOLDER_ID, useStore } from '../store';
import { suggestDomainLabel } from '../lib/url-display';
import { Select } from './ui/Select';
import { addBookmarkWithToast } from '../lib/bookmarkToast';

type Props = {
  open: boolean;
  onClose: () => void;
  url: string;
  title: string;
  /** One given bookmark: the same page may be saved in many folders. */
  id?: string;
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** Where the bookmark is, when it is not the page behind the star. */
  at?: { x: number; y: number };
  /** Tor / private window, confirm before writing to disk */
  sensitiveSession?: boolean;
};

const POP_WIDTH = 300;

export function BookmarkPopover({
  open,
  onClose,
  url,
  title,
  id,
  anchorRef,
  at,
  sensitiveSession,
}: Props) {
  const t = useT();
  const popId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const folders = useStore((s) => s.bookmarkFolders);
  const bookmarks = useStore((s) => s.bookmarks);
  const existing = useStore((s) => s.bookmarks.find((b) => (id ? b.id === id : b.url === url)));
  const updateBookmark = useStore((s) => s.updateBookmark);
  const removeBookmark = useStore((s) => s.removeBookmark);

  const suggested = useMemo(
    () => suggestFolderByDomain(url, bookmarks, folders, BOOKMARKS_BAR_FOLDER_ID),
    [url, bookmarks, folders],
  );

  const [draftTitle, setDraftTitle] = useState(title);
  const [folderId, setFolderId] = useState<string | undefined>(BOOKMARKS_BAR_FOLDER_ID);

  useEffect(() => {
    if (!open) return;
    setDraftTitle(existing ? (existing.iconOnly ? '' : existing.title) : title);
    setFolderId(existing?.folderId ?? suggested ?? BOOKMARKS_BAR_FOLDER_ID);
  }, [open, existing, title, suggested]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const hintFolder =
    !existing && suggested && suggested !== BOOKMARKS_BAR_FOLDER_ID
      ? folderTitleById(folders, suggested)
      : '';

  const save = async () => {
    if (sensitiveSession && !existing) {
      const text = t('bookmarks.sensitiveConfirm');
      if (!(await ask({ text, yes: t('common.save') }))) return;
    }
    // Without a name the bar shows the icon alone. The lists still need some text.
    const name = draftTitle.trim();
    const nextTitle = name || suggestDomainLabel(url) || url;
    const iconOnly = !name;
    if (existing) {
      updateBookmark(existing.id, { title: nextTitle, folderId, iconOnly });
    } else {
      addBookmarkWithToast({ title: nextTitle, url, folderId, iconOnly });
    }
    onClose();
  };

  const remove = () => {
    if (existing) removeBookmark(existing.id);
    onClose();
  };

  const left = at && Math.max(8, Math.min(at.x, window.innerWidth - POP_WIDTH - 8));
  const panel = (
    <div
      className="bookmark-popover"
      ref={panelRef}
      role="dialog"
      aria-labelledby={popId}
      style={at && { position: 'fixed', left, top: at.y, right: 'auto', width: POP_WIDTH }}
    >
      <h2 id={popId}>{existing ? t('bookmarks.popEdit') : t('bookmarks.popAdd')}</h2>
      <label className="bookmark-field">
        <span>{t('bookmarks.popTitle')}</span>
        <input
          value={draftTitle}
          placeholder={t('bookmarks.noName')}
          onChange={(e) => setDraftTitle(e.target.value)}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            }
          }}
        />
      </label>
      <label className="bookmark-field">
        <span>{t('bookmarks.popFolder')}</span>
        <Select
          aria-label={t('bookmarks.popFolder')}
          value={folderId ?? ''}
          onChange={(v) => setFolderId(v || undefined)}
          options={folders.map((f) => ({ value: f.id, label: folderTitle(f) }))}
        />
      </label>
      {hintFolder ? (
        <p className="bookmark-pop-hint muted">
          {t('bookmarks.popDomainHint', { folder: hintFolder })}
        </p>
      ) : null}
      {sensitiveSession && !existing ? (
        <p className="bookmark-pop-hint muted">{t('bookmarks.sensitiveHint')}</p>
      ) : null}
      <p className="bookmark-pop-url muted" title={url}>
        {url}
      </p>
      <div className="bookmark-pop-actions">
        {existing ? (
          <button type="button" className="sbtn danger-text" onClick={remove}>
            {t('bookmarks.ctxDelete')}
          </button>
        ) : (
          <span />
        )}
        <div className="bookmark-pop-actions-right">
          <button type="button" className="sbtn ghost" onClick={onClose}>
            {t('bookmarks.popCancel')}
          </button>
          <button type="button" className="sbtn primary" onClick={save}>
            {existing ? t('bookmarks.popSave') : t('bookmarks.popAddBtn')}
          </button>
        </div>
      </div>
    </div>
  );
  // Outside the address bar: its blur would hold a fixed panel inside.
  return at ? createPortal(panel, document.querySelector('.app') ?? document.body) : panel;
}
