import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../store';
import { useT } from '../../i18n';
import { SettingsGroup, Toggle, Row } from '../settings/SettingsControls';
import { Segmented } from '../ui';
import { AccountsTab } from './AccountsTab';
import { AuditTab } from './AuditTab';
import { DataTab } from './DataTab';
import { GeneratorTab } from './GeneratorTab';
import { VaultGate } from './VaultGate';
import type { PwStatus } from './types';

type Tab = 'list' | 'generator' | 'audit' | 'data' | 'options';
const IDLE_MINUTES = [5, 15, 30, 60];

export function PasswordsPanel() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const [status, setStatus] = useState<PwStatus | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('list');
  const [openEntry, setOpenEntry] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const st = await window.shell?.passwordsStatus?.();
    if (st && 'setup' in st) {
      setStatus(st);
      setError('');
    } else {
      setError(
        (st as { error?: string } | undefined)?.error || t('settings.passwords.statusReadFailed'),
      );
    }
  }, [t]);

  useEffect(() => {
    void refresh();
    return window.shell?.onPasswordsLocked?.(() => {
      setOpenEntry(null);
      void refresh();
    });
  }, [refresh]);

  const title = t('settings.passwords.vault');
  if (!status) {
    return (
      <SettingsGroup title={title} anchor="passwords">
        <p className="snote" role={error ? 'alert' : undefined}>
          {error || t('settings.passwords.loading')}
        </p>
      </SettingsGroup>
    );
  }
  if (!status.unlocked) return <VaultGate title={title} status={status} onChange={refresh} />;

  return (
    <>
      <div className="pw-tabs">
        <Segmented
          aria-label={t('settings.nav.passwords')}
          value={tab}
          options={[
            { id: 'list', label: `${t('settings.passwords.tabAccounts')} (${status.entryCount})` },
            { id: 'generator', label: t('settings.passwords.tabGenerator') },
            { id: 'audit', label: t('settings.passwords.tabAudit') },
            { id: 'data', label: t('settings.passwords.tabData') },
            { id: 'options', label: t('settings.brand') },
          ]}
          onChange={(id) => setTab(id as Tab)}
        />
        <button type="button" className="sbtn" onClick={() => void window.shell?.passwordsLock?.()}>
          {t('settings.passwords.lockNow')}
        </button>
      </div>

      {tab === 'list' && (
        <AccountsTab openId={openEntry} onOpen={setOpenEntry} onChange={refresh} />
      )}
      {tab === 'generator' && <GeneratorTab />}
      {tab === 'audit' && (
        <AuditTab
          onOpen={(id) => {
            setOpenEntry(id);
            setTab('list');
          }}
        />
      )}
      {tab === 'data' && <DataTab status={status} onChange={refresh} />}
      {tab === 'options' && (
        <SettingsGroup title={t('settings.brand')} anchor="passwords">
          <Toggle
            label={t('settings.passwords.manager')}
            hint={t('settings.passwords.managerHint')}
            on={settings.passwordsEnabled}
            onChange={(v) => patchSettings({ passwordsEnabled: v })}
          />
          <Toggle
            label={t('settings.passwords.autofill')}
            hint={t('settings.passwords.autofillHint')}
            on={settings.passwordsAutofill}
            onChange={(v) => patchSettings({ passwordsAutofill: v })}
          />
          <Toggle
            label={t('settings.passwords.offerSave')}
            hint={t('settings.passwords.offerSaveHint')}
            on={settings.passwordsOfferSave}
            onChange={(v) => patchSettings({ passwordsOfferSave: v })}
          />
          <Row label={t('settings.passwords.autoLock')} desc={t('settings.passwords.autoLockHint')}>
            <Segmented
              size="sm"
              aria-label={t('settings.passwords.autoLock')}
              value={String(settings.passwordsIdleMinutes)}
              options={IDLE_MINUTES.map((n) => ({
                id: String(n),
                label: t('settings.passwords.idleMin', { n }),
              }))}
              onChange={(id) => patchSettings({ passwordsIdleMinutes: Number(id) })}
            />
          </Row>
        </SettingsGroup>
      )}
    </>
  );
}
