import { ask } from '../lib/ask';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Pin, Puzzle } from 'lucide-react';
import { useT } from '../i18n';
import { useStore } from '../store';
import { Page, PageEmpty } from './pages/PageParts';
import { MenuButton } from './pages/PopMenu';
import { Switch } from './ui/Switch';
import { toast } from '../lib/toast';
import { ExtensionDetails, ReachList, type ExtRow } from './ExtensionDetails';
import { extensionReach } from '../lib/extensionReach';

const WEBSTORE = 'https://chromewebstore.google.com/';

export function ExtensionsPage() {
  const t = useT();
  const activeId = useStore((s) => s.activeId);
  const updateTab = useStore((s) => s.updateTab);
  const [rows, setRows] = useState<ExtRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [storeInput, setStoreInput] = useState('');
  const [ready, setReady] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const addRef = useRef<HTMLDivElement | null>(null);

  const reload = useCallback(async () => {
    const res = await window.shell?.extensionsList?.();
    if (res?.ok && Array.isArray(res.extensions)) setRows(res.extensions as ExtRow[]);
    setReady(true);
  }, []);

  useEffect(() => {
    void reload();
    return window.shell?.onExtensionsChanged?.(() => void reload());
  }, [reload]);

  useEffect(() => {
    if (!addOpen) return;
    const onPtr = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!addRef.current?.contains(n)) setAddOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false);
    };
    window.addEventListener('pointerdown', onPtr, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPtr, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [addOpen]);

  const installFolder = async () => {
    setBusy(true);
    try {
      const res = await window.shell?.extensionsInstallFolder?.();
      if (res?.canceled) return;
      if (!res?.ok) toast(res?.error || t('internal.extInstallFailed'));
      await reload();
    } finally {
      setBusy(false);
      setAddOpen(false);
    }
  };

  const installStore = async () => {
    const input = storeInput.trim();
    if (!input) return;
    setBusy(true);
    try {
      const res = await window.shell?.extensionsInstallStore?.(input);
      if (!res?.ok) toast(res?.error || t('internal.extInstallStoreFailed'));
      else setStoreInput('');
      await reload();
    } finally {
      setBusy(false);
      setAddOpen(false);
    }
  };

  const updateOne = async (id: string, accept = false) => {
    setBusy(true);
    try {
      const res = await window.shell?.extensionsUpdate?.(id, accept);
      if (!res?.ok) toast(res?.error || t('internal.extUpdateFailed'));
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const displayName = (ext: ExtRow) => {
    if (!ext.name || ext.name.startsWith('__MSG_')) return ext.chromeId || ext.id;
    return ext.name;
  };

  const where = (ext: ExtRow) => {
    const { everywhere, sites } = extensionReach(ext.reach || []);
    const list = Array.isArray(ext.sites) ? ext.sites : sites;
    if (everywhere && !Array.isArray(ext.sites)) return t('internal.extWhereAll');
    if (!list.length) return Array.isArray(ext.sites) ? t('internal.extSitesNone') : '';
    const more = list.length > 3 ? '…' : '';
    return t('internal.extWhere', { sites: list.slice(0, 3).join(', ') + more });
  };

  const add = (
    <div className="ext-add-wrap" ref={addRef}>
      <button
        type="button"
        className="pg-btn"
        disabled={busy}
        aria-expanded={addOpen}
        onClick={() => setAddOpen((v) => !v)}
      >
        {t('internal.extAddCompact')}
      </button>
      {addOpen && (
        <form
          className="ext-add-pop"
          onSubmit={(e) => {
            e.preventDefault();
            void installStore();
          }}
        >
          <label htmlFor="ext-store-link">{t('internal.extStoreLabel')}</label>
          <div className="ext-add-link">
            <input
              id="ext-store-link"
              className="pg-field"
              type="text"
              value={storeInput}
              autoFocus
              spellCheck={false}
              placeholder={t('internal.extStorePlaceholder')}
              onChange={(e) => setStoreInput(e.target.value)}
              disabled={busy}
            />
            <button type="submit" className="pg-btn" disabled={busy || !storeInput.trim()}>
              {t('internal.extInstall')}
            </button>
          </div>
          <button
            type="button"
            className="pg-btn wide"
            disabled={busy}
            onClick={() => void installFolder()}
          >
            {t('internal.extFolderZip')}
          </button>
        </form>
      )}
    </div>
  );

  return (
    <Page
      className="exts"
      title={t('internal.extensions')}
      tools={
        <>
          <button
            type="button"
            className="pg-btn"
            onClick={() => {
              if (activeId) updateTab(activeId, { url: WEBSTORE, title: 'Chrome Web Store' });
            }}
          >
            {t('internal.extOpenWebStore')}
          </button>
          {add}
        </>
      }
    >
      {!ready ? null : !rows.length ? (
        <PageEmpty title={t('internal.extensionsEmpty')} hint={t('internal.extensionsHint')} />
      ) : (
        <ul className="exts-list">
          {rows.map((ext) => {
            const name = displayName(ext);
            const notes = (ext.warnings || []).map((code) => t(`internal.extNote.${code}`));
            if (!notes.length && ext.limitedSupport) notes.push(t('internal.extLimitedSupport'));
            const details = detailsId === ext.id;
            return (
              <li key={ext.id} className={ext.enabled ? '' : 'off'}>
                <div className="exts-row">
                  <span className="exts-ico" aria-hidden>
                    {ext.icon ? (
                      <img src={ext.icon} alt="" />
                    ) : (
                      <Puzzle size={22} strokeWidth={1.5} />
                    )}
                  </span>
                  <div className="exts-text">
                    <div className="exts-name">
                      <strong className="pg-ellipsis" title={name}>
                        {name}
                      </strong>
                      <span>{ext.version}</span>
                    </div>
                    <p>{notes[0] || where(ext)}</p>
                  </div>
                  <button
                    type="button"
                    className={`pg-icon${ext.pinned ? ' on' : ''}`}
                    title={ext.pinned ? t('chrome.unpinFromBar') : t('chrome.pinToBar')}
                    aria-label={ext.pinned ? t('chrome.unpinFromBar') : t('chrome.pinToBar')}
                    aria-pressed={Boolean(ext.pinned)}
                    disabled={!ext.enabled}
                    onClick={() => {
                      void window.shell
                        ?.extensionsSetPinned?.(ext.id, !ext.pinned)
                        .then(() => reload());
                    }}
                  >
                    <Pin size={16} strokeWidth={1.6} fill={ext.pinned ? 'currentColor' : 'none'} />
                  </button>
                  <MenuButton
                    className="pg-icon"
                    title={t('common.more')}
                    label={<MoreHorizontal size={16} strokeWidth={1.75} />}
                  >
                    {(close) => (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            close();
                            setDetailsId(details ? null : ext.id);
                          }}
                        >
                          {details ? t('internal.extHideDetails') : t('internal.extDetails')}
                        </button>
                        {ext.hasOptions ? (
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              void window.shell?.extensionsOpenOptions?.(ext.id).then((r) => {
                                if (r && !r.ok && r.error) toast(r.error);
                              });
                            }}
                          >
                            {t('internal.extOptions')}
                          </button>
                        ) : null}
                        {ext.canUpdate ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              close();
                              void updateOne(ext.id);
                            }}
                          >
                            {t('internal.extUpdate')}
                          </button>
                        ) : null}
                        <hr />
                        <button
                          type="button"
                          className="danger-text"
                          onClick={async () => {
                            close();
                            const text = t('internal.extRemoveConfirm', { name });
                            if (!(await ask({ text, yes: t('common.delete'), danger: true })))
                              return;
                            void window.shell?.extensionsRemove?.(ext.id).then(() => reload());
                          }}
                        >
                          {t('common.delete')}
                        </button>
                      </>
                    )}
                  </MenuButton>
                  <Switch
                    on={ext.enabled}
                    onChange={(on) => {
                      void window.shell?.extensionsSetEnabled?.(ext.id, on).then(() => reload());
                    }}
                    aria-label={
                      ext.enabled
                        ? t('chrome.disableExtension', { name })
                        : t('chrome.enableExtension', { name })
                    }
                  />
                </div>
                {ext.waiting ? (
                  <div className="exts-waiting">
                    <p>{t('internal.extWaiting', { version: ext.waiting.version })}</p>
                    <ReachList reach={ext.waiting.permissions} />
                    <button
                      type="button"
                      className="pg-btn"
                      disabled={busy}
                      onClick={() => void updateOne(ext.id, true)}
                    >
                      {t('internal.extWaitingAccept')}
                    </button>
                  </div>
                ) : null}
                {details ? (
                  <ExtensionDetails ext={ext} notes={notes.slice(1)} reload={reload} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
