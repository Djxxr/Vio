import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useT } from '../../i18n';
import { Row, SettingsDisclosure, SettingsGroup } from '../settings/SettingsControls';
import { errorOf, hostOf } from './helpers';
import { ErrorNote, SiteIcon } from './shared';
import type { PwPublicEntry } from './types';

type Item = PwPublicEntry & { count?: number; strength?: string };
type Audit = { total: number; weak: Item[]; reused: Item[]; old: Item[] };

export function AuditTab({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const [audit, setAudit] = useState<Audit | null>(null);
  const [leaked, setLeaked] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await window.shell?.passwordsAudit?.();
    if (res && 'total' in res) setAudit(res);
  }, []);
  useEffect(() => void load(), [load]);

  const checkLeaks = async () => {
    setBusy(true);
    setError('');
    const res = await window.shell?.passwordsLeaks?.();
    setBusy(false);
    setError(errorOf(res, t('settings.passwords.statusIpcError')));
    if (res?.ok && res.leaked) setLeaked(res.leaked);
  };

  const section = (key: string, hint: string, items: Item[], detail?: (e: Item) => string) =>
    items.length ? (
      <SettingsDisclosure
        title={t(`settings.passwords.${key}`)}
        summary={t(`settings.passwords.${hint}`)}
        badge={items.length}
        defaultOpen={key === 'leaked'}
      >
        <ul className="pw-list">
          {items.map((e) => (
            <li key={e.id}>
              <button type="button" className="pw-row-main" onClick={() => onOpen(e.id)}>
                <SiteIcon origin={e.origin} />
                <span>
                  <strong>{hostOf(e.origin)}</strong>
                  <em>{[e.username, detail?.(e)].filter(Boolean).join(' · ')}</em>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </SettingsDisclosure>
    ) : null;

  const problems = audit ? audit.weak.length + audit.reused.length + audit.old.length : 0;

  return (
    <SettingsGroup title={t('settings.passwords.auditTitle')}>
      <Row label={t('settings.passwords.leaks')} desc={t('settings.passwords.leaksHint')}>
        <button
          type="button"
          className="sbtn"
          disabled={busy || !audit?.total}
          onClick={() => void checkLeaks()}
        >
          {busy ? t('settings.passwords.checking') : t('settings.passwords.checkLeaks')}
        </button>
      </Row>
      <ErrorNote text={error} />
      {leaked?.length === 0 ? <p className="snote">{t('settings.passwords.noLeaks')}</p> : null}
      {leaked
        ? section('leaked', 'leakedHint', leaked, (e) =>
            t('settings.passwords.leakCount', { n: e.count ?? 0 }),
          )
        : null}
      {audit ? section('weak', 'weakHint', audit.weak, (e) => e.strength ?? '') : null}
      {audit ? section('reused', 'reusedHint', audit.reused) : null}
      {audit ? section('olderThanYear', 'oldHint', audit.old) : null}
      {audit && !problems ? (
        <p className="snote">
          <ShieldCheck size={14} strokeWidth={1.75} aria-hidden />{' '}
          {audit.total ? t('settings.passwords.auditClean') : t('settings.passwords.empty')}
        </p>
      ) : null}
    </SettingsGroup>
  );
}
