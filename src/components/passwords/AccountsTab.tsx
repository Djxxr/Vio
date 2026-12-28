import { useCallback, useEffect, useState } from 'react';
import { Copy, Plus, Search, UserRound } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import { SettingsGroup } from '../settings/SettingsControls';
import { EntryEditor } from './EntryEditor';
import { errorOf, hostOf } from './helpers';
import { SiteIcon } from './shared';
import type { PwPublicEntry } from './types';

const NEW = 'new';

export function AccountsTab({
  openId,
  onOpen,
  onChange,
}: {
  openId: string | null;
  onOpen: (id: string | null) => void;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<PwPublicEntry[] | null>(null);

  const load = useCallback(async () => {
    const list = await window.shell?.passwordsList?.(query);
    setEntries(Array.isArray(list) ? list : []);
  }, [query]);
  useEffect(() => void load(), [load]);

  const done = async () => {
    onOpen(null);
    await load();
    await onChange();
  };

  const copyPassword = async (e: PwPublicEntry) => {
    const res = await window.shell?.passwordsCopy?.(e.id);
    // Not confirmed yet: opening the entry asks for the master password.
    if (res?.code === 'REAUTH') onOpen(e.id);
    else toast(errorOf(res, '') || t('settings.passwords.copied'));
  };

  return (
    <SettingsGroup title={t('settings.passwords.savedAccountsTitle')}>
      <div className="pw-toolbar">
        <label className="pw-search">
          <Search size={14} strokeWidth={1.75} aria-hidden />
          <input
            type="search"
            value={query}
            aria-label={t('settings.passwords.searchPlaceholder')}
            placeholder={t('settings.passwords.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button type="button" className="sbtn" onClick={() => onOpen(NEW)}>
          <Plus size={14} strokeWidth={1.75} aria-hidden /> {t('common.add')}
        </button>
      </div>
      {openId === NEW ? (
        <EntryEditor id={null} onDone={done} onCancel={() => onOpen(null)} />
      ) : null}
      {entries?.length === 0 && openId !== NEW ? (
        <p className="snote">
          {query ? t('settings.passwords.noMatch') : t('settings.passwords.empty')}
        </p>
      ) : null}
      <ul className="pw-list">
        {entries?.map((e) => (
          <li key={e.id} className={openId === e.id ? 'open' : ''}>
            <div className="pw-row">
              <button
                type="button"
                className="pw-row-main"
                aria-expanded={openId === e.id}
                onClick={() => onOpen(openId === e.id ? null : e.id)}
              >
                <SiteIcon origin={e.origin} />
                <span>
                  <strong>{hostOf(e.origin)}</strong>
                  <em>{e.username || t('passwords.noUsername')}</em>
                </span>
              </button>
              {e.username ? (
                <button
                  type="button"
                  className="pw-icon"
                  title={t('settings.passwords.copyUsername')}
                  aria-label={t('settings.passwords.copyUsername')}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(e.username)
                      .then(() => toast(t('settings.passwords.usernameCopied')))
                  }
                >
                  <UserRound size={15} strokeWidth={1.75} />
                </button>
              ) : null}
              <button
                type="button"
                className="pw-icon"
                title={t('settings.passwords.copyPassword')}
                aria-label={t('settings.passwords.copyPassword')}
                onClick={() => void copyPassword(e)}
              >
                <Copy size={15} strokeWidth={1.75} />
              </button>
            </div>
            {openId === e.id ? (
              <EntryEditor id={e.id} onDone={done} onCancel={() => onOpen(null)} />
            ) : null}
          </li>
        ))}
      </ul>
    </SettingsGroup>
  );
}
