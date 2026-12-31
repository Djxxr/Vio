import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { useT } from '../i18n';
import { toast } from '../lib/toast';
import { extensionReach, shortcutFromEvent } from '../lib/extensionReach';

export type ExtRow = {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  pinned?: boolean;
  electronId?: string | null;
  chromeId?: string;
  icon?: string | null;
  limitedSupport?: boolean;
  warnings?: string[];
  canUpdate?: boolean;
  hasOptions?: boolean;
  allSites?: boolean;
  sites?: string[] | null;
  reach?: string[];
  waiting?: { version: string; permissions: string[] };
  commands?: { name: string; description: string; shortcut: string }[];
  errors?: { text: string; count: number }[];
  /** It may drive pages, the way Claude does. */
  drives?: boolean;
};

/** What it reaches with the sites the user chose. */
const reachNow = (ext: ExtRow) =>
  Array.isArray(ext.sites)
    ? [
        ...(ext.reach || []).filter((p) => p !== '<all_urls>' && !/^[^:]+:\/\/\*\//.test(p)),
        ...ext.sites.map((s) => `*://*.${s}/*`),
      ]
    : ext.reach || [];

/** What an extension may do, in plain sentences. */
export function ReachList({ reach }: { reach: string[] }) {
  const t = useT();
  const { everywhere, sites, permissions } = extensionReach(reach);
  const rows = [
    everywhere ? t('internal.extPerm.allSites') : '',
    !everywhere && sites.length
      ? t('internal.extPerm.sites', {
          sites: sites.slice(0, 8).join(', ') + (sites.length > 8 ? '…' : ''),
        })
      : '',
    ...permissions.map((p) => t(`internal.extPerm.${p}`)),
  ].filter(Boolean);
  if (!rows.length) return <p>{t('internal.extPerm.none')}</p>;
  return (
    <ul className="exts-reach">
      {rows.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}

function SiteAccess({ ext, reload }: { ext: ExtRow; reload: () => Promise<void> }) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const only = Array.isArray(ext.sites);
  const sites = ext.sites || [];
  const save = async (next: string[] | null) => {
    await window.shell?.extensionsSetSites?.(ext.id, next);
    await reload();
  };
  return (
    <>
      <h3>{t('internal.extSites')}</h3>
      <div className="exts-choice" role="radiogroup" aria-label={t('internal.extSites')}>
        <label>
          <input type="radio" checked={!only} onChange={() => void save(null)} />
          {t('internal.extSitesAll')}
        </label>
        <label>
          <input type="radio" checked={only} onChange={() => void save([])} />
          {t('internal.extSitesChosen')}
        </label>
      </div>
      {only ? (
        <>
          {sites.length ? (
            <ul className="exts-sites">
              {sites.map((s) => (
                <li key={s}>
                  {s}
                  <button
                    type="button"
                    className="pg-icon"
                    aria-label={t('internal.extSiteRemove', { site: s })}
                    title={t('internal.extSiteRemove', { site: s })}
                    onClick={() => void save(sites.filter((x) => x !== s))}
                  >
                    <X size={14} strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('internal.extSitesNone')}</p>
          )}
          <form
            className="ext-add-link"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              void save([...sites, draft.trim()]).then(() => setDraft(''));
            }}
          >
            <input
              className="pg-field"
              type="text"
              value={draft}
              spellCheck={false}
              placeholder={t('internal.extSitePlaceholder')}
              aria-label={t('internal.extSiteAdd')}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="pg-btn" disabled={!draft.trim()}>
              {t('internal.extSiteAdd')}
            </button>
          </form>
        </>
      ) : null}
    </>
  );
}

function Shortcuts({ ext, reload }: { ext: ExtRow; reload: () => Promise<void> }) {
  const t = useT();
  const save = async (name: string, shortcut: string) => {
    const res = await window.shell?.extensionsSetShortcut?.(ext.id, name, shortcut);
    if (res && !res.ok && res.error) toast(res.error);
    await reload();
  };
  const press = (e: KeyboardEvent<HTMLInputElement>, name: string) => {
    if (e.key === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Backspace' || e.key === 'Delete') {
      void save(name, '');
      return;
    }
    const shortcut = shortcutFromEvent(e.nativeEvent);
    if (shortcut) void save(name, shortcut);
  };
  return (
    <>
      <h3>{t('internal.extShortcuts')}</h3>
      <ul className="exts-keys">
        {ext.commands?.map((c) => (
          <li key={c.name}>
            <label>
              <span>
                {c.name.startsWith('_execute_')
                  ? t('internal.extShortcutOpen')
                  : c.description && !c.description.startsWith('__MSG_')
                    ? c.description
                    : c.name}
              </span>
              <input
                className="pg-field"
                readOnly
                value={c.shortcut}
                placeholder={t('internal.extShortcutNone')}
                title={t('internal.extShortcutHint')}
                onKeyDown={(e) => press(e, c.name)}
              />
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

type Guarded = Awaited<ReturnType<NonNullable<Window['shell']>['extensionsGuardInfo']>>;

/** Where an extension may drive pages without asking, and what it did today. */
function GuardInfo({ id }: { id: string }) {
  const t = useT();
  const [info, setInfo] = useState<Guarded | null>(null);
  const load = useCallback(async () => {
    setInfo((await window.shell?.extensionsGuardInfo?.(id)) ?? null);
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!info) return null;
  const forget = (site?: string) =>
    void window.shell?.extensionsGuardForget?.(id, site).then(() => load());
  const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  return (
    <>
      <h3>{t('guard.title')}</h3>
      <p>{t(info.sites.length ? 'guard.sites' : 'guard.noSites')}</p>
      {info.sites.length ? (
        <ul className="exts-sites">
          {info.sites.map((site) => (
            <li key={site}>
              {site}
              <button
                type="button"
                className="pg-icon"
                aria-label={t('guard.remove', { site })}
                title={t('guard.remove', { site })}
                onClick={() => forget(site)}
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <h3>{t('guard.actions')}</h3>
      {info.actions.length ? (
        <>
          <ul className="exts-actions">
            {[...info.actions].reverse().map((a) => (
              <li key={`${a.time} ${a.action} ${a.site}`}>
                <time>{clock.format(a.time)}</time>
                <span>{a.site}</span>
                <span>
                  {t(`guard.act.${a.action}`)}
                  {a.count > 1 ? ` × ${a.count}` : ''}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className="pg-btn" onClick={() => forget()}>
            {t('guard.clear')}
          </button>
        </>
      ) : (
        <p>{t('guard.noActions')}</p>
      )}
    </>
  );
}

export function ExtensionDetails({
  ext,
  notes,
  reload,
}: {
  ext: ExtRow;
  notes: string[];
  reload: () => Promise<void>;
}) {
  const t = useT();
  return (
    <div className="exts-details">
      {notes.map((n) => (
        <p key={n}>{n}</p>
      ))}
      <h3>{t('internal.extCan')}</h3>
      <ReachList reach={reachNow(ext)} />
      {ext.allSites ? <SiteAccess ext={ext} reload={reload} /> : null}
      {ext.drives ? <GuardInfo id={ext.id} /> : null}
      {ext.enabled && ext.commands?.length ? <Shortcuts ext={ext} reload={reload} /> : null}
      {ext.errors?.length ? (
        <>
          <h3>{t('internal.extErrors')}</h3>
          <ul className="exts-errors">
            {ext.errors.map((e) => (
              <li key={e.text}>
                <code>{e.text}</code>
                {e.count > 1 ? <span>× {e.count}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="exts-foot">{t('internal.extNotPrivate')}</p>
    </div>
  );
}
