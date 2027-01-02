import { ask } from '../../../lib/ask';
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { useT } from '../../../i18n';
import { useStore } from '../../../store';
import { setForgetSite } from '../../../features/forget/useForgetSites';
import { DevicesSettings } from './DevicesSettings';
import { ProtectionTable } from './ProtectionTable';
import { FieldRow, Row, SettingsDisclosure, SettingsGroup, Toggle } from '../SettingsControls';

const KNOWN = new Set([
  'camera',
  'microphone',
  'geolocation',
  'notifications',
  'clipboard',
  'midi',
  'local-network',
  'downloads',
]);

function SitePermissionsSection() {
  const t = useT();
  const [list, setList] = useState<Record<string, Record<string, string>>>({});

  const refresh = () => {
    void window.shell?.permissionsList?.().then((l) => {
      if (l && typeof l === 'object') setList(l as Record<string, Record<string, string>>);
    });
  };

  useEffect(() => {
    refresh();
  }, []);

  const name = (key: string) =>
    key.startsWith('external:')
      ? t('site.perm.external', { kind: key.slice(9) })
      : KNOWN.has(key)
        ? t(`site.perm.${key}`)
        : key;
  const entries = Object.entries(list).sort();
  return (
    <SettingsGroup title={t('settings.privacy.sitePermissions')}>
      {entries.length === 0 && <p className="snote">{t('settings.privacy.noStoredPermissions')}</p>}
      {entries.map(([origin, perms]) =>
        Object.entries(perms).map(([key, answer]) => (
          <div key={`${origin} ${key}`} className="slist-row">
            <span className="grow">
              {origin.replace(/^https:\/\//, '')}
              <span className="site-perm-what">
                {name(key)}: {t(answer === 'allow' ? 'site.permAllowed' : 'site.permBlocked')}
              </span>
            </span>
            <button
              type="button"
              className="sbtn ghost"
              aria-label={`${t('settings.privacy.revoke')}: ${origin}, ${name(key)}`}
              onClick={() => void window.shell?.permissionsRevoke?.(origin, key).then(refresh)}
            >
              {t('settings.privacy.revoke')}
            </button>
          </div>
        )),
      )}
    </SettingsGroup>
  );
}

export function PrivacySection() {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const clearHistory = useStore((s) => s.clearHistory);
  const resetSettings = useStore((s) => s.resetSettings);
  const t = useT();

  const [queryCount, setQueryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void window.shell?.historyStatus?.().then((st) => {
        if (!cancelled && typeof st?.queries === 'number') setQueryCount(st.queries);
      });
    };
    refresh();
    const t = window.setInterval(refresh, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  return (
    <div className="settings-stack">
      <ProtectionTable />

      <SettingsGroup title={t('settings.privacy.onQuit')}>
        <Toggle
          label={t('settings.privacy.clearOnQuit')}
          hint={t('settings.privacy.clearOnQuitHint')}
          on={settings.privacyClearOnQuit}
          onChange={(v) => patchSettings({ privacyClearOnQuit: v })}
        />
        {settings.privacyClearOnQuit && (
          <FieldRow
            label={t('settings.privacy.clearOnQuitKeep')}
            desc={t('settings.privacy.clearOnQuitKeepDesc')}
          >
            <textarea
              className="stextarea"
              rows={3}
              value={(settings.privacyClearOnQuitKeep || []).join('\n')}
              onChange={(e) =>
                patchSettings({
                  privacyClearOnQuitKeep: e.target.value
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean),
                })
              }
              spellCheck={false}
              placeholder="accounts.google.com"
            />
          </FieldRow>
        )}
      </SettingsGroup>

      {settings.forgetSites.length > 0 && (
        <SettingsGroup title={t('forget.title')}>
          {settings.forgetSites.map((site) => (
            <div key={site} className="slist-row">
              <span className="grow">{site}</span>
              <button
                type="button"
                className="icon-btn sm"
                title={t('forget.remove', { site })}
                aria-label={t('forget.remove', { site })}
                onClick={() => setForgetSite(site, false)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup title={t('settings.privacy.network')}>
        {settings.privacyDoh === 'custom' && (
          <FieldRow label={t('settings.privacy.dohCustomUrl')}>
            <Input
              value={settings.privacyDohCustom}
              onChange={(e) => patchSettings({ privacyDohCustom: e.target.value })}
              placeholder="https://dns.example/dns-query"
            />
          </FieldRow>
        )}
        <Toggle
          label={t('settings.privacy.allowAppNetwork')}
          on={settings.privacyAllowAppNetwork}
          onChange={(v) => patchSettings({ privacyAllowAppNetwork: v })}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.privacy.exceptions')}>
        <SettingsDisclosure
          title={t('settings.privacy.exceptionsNoShield')}
          summary={t('settings.privacy.exceptionsNoShieldSummary')}
          badge={settings.privacySiteExceptions?.length ?? 0}
          defaultOpen={(settings.privacySiteExceptions?.length ?? 0) > 0}
        >
          <div className="sdense">
            {(settings.privacySiteExceptions || []).map((d) => (
              <div key={d} className="sdense-row">
                <span className="sdense-label mono truncate grow">{d}</span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={t('settings.privacy.removeExceptionAria', { domain: d })}
                  onClick={() => {
                    patchSettings({
                      privacySiteExceptions: settings.privacySiteExceptions.filter((x) => x !== d),
                    });
                    void window.shell?.privacyExceptionRemove?.(d);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {!settings.privacySiteExceptions?.length ? (
              <p className="snote">{t('settings.privacy.noExceptions')}</p>
            ) : null}
          </div>
        </SettingsDisclosure>
      </SettingsGroup>

      <SettingsGroup title={t('settings.privacy.history')}>
        <Row of={['historyRetention']} label={t('settings.privacy.historyRetention')}>
          <Select
            aria-label={t('settings.privacy.historyRetention')}
            value={settings.historyRetention || '90'}
            onChange={(v) =>
              patchSettings({
                historyRetention: v as '7' | '30' | '90' | 'always' | 'off',
              })
            }
            options={[
              { value: '7', label: t('settings.privacy.retention7') },
              { value: '30', label: t('settings.privacy.retention30') },
              { value: '90', label: t('settings.privacy.retention90') },
              { value: 'always', label: t('settings.privacy.retentionAlways') },
              { value: 'off', label: t('settings.privacy.retentionOff') },
            ]}
          />
        </Row>
        <Row label={t('settings.privacy.savedQueries')}>
          <span className="sr-value">{queryCount}</span>
        </Row>
        <Row label={t('settings.privacy.openHistory')}>
          <button
            type="button"
            className="sbtn"
            onClick={() => {
              const st = useStore.getState();
              const tab = st.tabs.find((t) => t.id === st.activeId);
              if (tab?.mode === 'tor') {
                st.newTab('about:history');
                st.setView('browser');
                return;
              }
              st.updateTab(st.activeId, {
                url: 'about:history',
                title: t('internal.history'),
              });
              st.setView('browser');
            }}
          >
            {t('common.open')}
          </button>
        </Row>
        <Row label={t('settings.privacy.clearDataRow')}>
          <button
            type="button"
            className="sbtn danger-text"
            onClick={async () => {
              const text = t('settings.privacy.clearHistoryConfirm');
              if (!(await ask({ text, yes: t('common.clear'), danger: true }))) return;
              clearHistory();
              setQueryCount(0);
            }}
          >
            {t('settings.privacy.clearHistory')}
          </button>
        </Row>
        <Row
          label={t('settings.privacy.secondAccount')}
          desc={t('settings.privacy.secondAccountDesc')}
        >
          <button
            type="button"
            className="sbtn danger-text"
            onClick={async () => {
              const text = t('settings.privacy.secondAccountConfirm');
              const yes = t('settings.privacy.secondAccountClear');
              if (!(await ask({ text, yes, danger: true }))) return;
              void window.shell?.secondAccountClear?.().then(() => {
                for (const tab of useStore.getState().tabs.filter((x) => x.second)) {
                  const page = document.querySelector(
                    `webview[data-tab-id="${CSS.escape(tab.id)}"]`,
                  );
                  (page as unknown as { reload?: () => void } | null)?.reload?.();
                }
              });
            }}
          >
            {t('settings.privacy.secondAccountClear')}
          </button>
        </Row>
      </SettingsGroup>

      <DevicesSettings />

      <SitePermissionsSection />

      <SettingsGroup title={t('settings.privacy.reset')}>
        <Row label={t('settings.privacy.resetSettingsLabel')}>
          <button
            type="button"
            className="sbtn"
            onClick={async () => {
              const text = t('settings.privacy.resetSettingsConfirm');
              if (await ask({ text, yes: t('common.restore'), danger: true })) resetSettings();
            }}
          >
            {t('settings.privacy.resetSettings')}
          </button>
        </Row>
      </SettingsGroup>
    </div>
  );
}
