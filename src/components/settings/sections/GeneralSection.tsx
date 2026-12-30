import { EVERY_SITE } from '../../../lib/pageHost';
import { useEffect, useState } from 'react';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { useT } from '../../../i18n';
import { useStore, type UiLocaleSetting } from '../../../store';
import { HOME_URL } from '../../../store/constants';
import { useDefaultBrowser } from '../../../features/default-browser';
import { TranslateSettings } from './TranslateSettings';
import { FieldRow, SettingsGroup, Toggle } from '../SettingsControls';

export function GeneralSection({
  part = 'general',
}: {
  part?: 'general' | 'downloads' | 'tabs' | 'search';
}) {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const t = useT();
  const { isDefault, makeDefault } = useDefaultBrowser();
  const isVioHome = !settings.homepage || settings.homepage === HOME_URL;
  const [atLogin, setAtLogin] = useState<{ supported: boolean; on: boolean } | null>(null);
  useEffect(() => void window.shell?.loginStartGet?.().then(setAtLogin), []);
  const [homeMode, setHomeMode] = useState<'vio' | 'custom'>(isVioHome ? 'vio' : 'custom');

  if (part === 'downloads') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.general.downloads')}>
          <Toggle
            label={t('settings.general.askWhere')}
            on={settings.downloadsAskWhere}
            onChange={(v) => patchSettings({ downloadsAskWhere: v })}
          />
          <FieldRow label={t('settings.general.downloadsFolder')}>
            <Input
              value={settings.downloadsFolder || ''}
              onChange={(e) => patchSettings({ downloadsFolder: e.target.value })}
              placeholder={t('settings.general.downloadsFolderUsual')}
            />
            <button
              type="button"
              className="sbtn"
              onClick={() =>
                void window.shell?.downloadsPickFolder?.().then((folder) => {
                  if (folder) patchSettings({ downloadsFolder: folder });
                })
              }
            >
              {t('settings.general.downloadsFolderPick')}
            </button>
          </FieldRow>
        </SettingsGroup>
      </div>
    );
  }

  if (part === 'tabs') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.tabs.behavior')}>
          <Toggle
            label={t('settings.tabs.closeWindowWithLastTab')}
            on={settings.closeWindowWithLastTab}
            onChange={(v) => patchSettings({ closeWindowWithLastTab: v })}
          />
          <Toggle
            label={t('settings.general.linkPreview')}
            on={settings.linkPreviewEnabled !== false}
            onChange={(v) => patchSettings({ linkPreviewEnabled: v })}
          />
          <Toggle
            label={t('settings.general.autoPip')}
            on={settings.autoPipOnTabSwitch}
            onChange={(v) => patchSettings({ autoPipOnTabSwitch: v })}
          />
        </SettingsGroup>
      </div>
    );
  }

  if (part === 'search') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.search.opening')}>
          <Toggle
            label={t('settings.general.newTabIsSearch')}
            on={settings.newTabIsSearch}
            onChange={(v) => patchSettings({ newTabIsSearch: v })}
          />
          <Toggle
            label={t('settings.general.openSearchInNewTab')}
            on={settings.openSearchInNewTab}
            onChange={(v) => patchSettings({ openSearchInNewTab: v })}
          />
        </SettingsGroup>
      </div>
    );
  }

  return (
    <div className="settings-stack">
      <SettingsGroup title={t('settings.general.app')}>
        <FieldRow label={t('settings.general.uiLocale')}>
          <Select
            aria-label={t('settings.general.uiLocale')}
            value={settings.uiLocale || 'auto'}
            onChange={(v) => patchSettings({ uiLocale: v as UiLocaleSetting })}
            options={[
              { value: 'auto', label: t('settings.general.localeAuto') },
              { value: 'pl', label: t('settings.general.localePl') },
              { value: 'en', label: t('settings.general.localeEn') },
            ]}
          />
        </FieldRow>
        {isDefault !== null ? (
          <FieldRow label={t('defaultBrowser.title')}>
            {isDefault ? (
              <span className="muted">{t('defaultBrowser.isVio')}</span>
            ) : (
              <button type="button" className="sbtn" onClick={() => void makeDefault()}>
                {t('defaultBrowser.set')}
              </button>
            )}
          </FieldRow>
        ) : null}
        <FieldRow label={t('settings.general.appName')}>
          <Input
            aria-label={t('settings.general.appName')}
            value={settings.appName}
            onChange={(e) => patchSettings({ appName: e.target.value })}
          />
        </FieldRow>
        <FieldRow label={t('settings.general.homepage')}>
          <Select
            aria-label={t('settings.general.homepage')}
            value={homeMode}
            onChange={(v) => {
              const mode = v as 'vio' | 'custom';
              setHomeMode(mode);
              if (mode === 'vio') patchSettings({ homepage: HOME_URL });
            }}
            options={[
              { value: 'vio', label: t('settings.general.homepageVio') },
              { value: 'custom', label: t('settings.general.homepageCustom') },
            ]}
          />
        </FieldRow>
        {homeMode === 'custom' && (
          <FieldRow label={t('settings.general.homepageUrl')}>
            <Input
              value={isVioHome ? '' : settings.homepage}
              onChange={(e) => patchSettings({ homepage: e.target.value.trim() || HOME_URL })}
              placeholder="https://"
              spellCheck={false}
            />
          </FieldRow>
        )}
        <FieldRow label={t('settings.general.zoom')}>
          <Select
            aria-label={t('settings.general.zoom')}
            value={String(settings.zoomFactors[EVERY_SITE] ?? 1)}
            onChange={(v) => {
              const { [EVERY_SITE]: _, ...own } = settings.zoomFactors;
              patchSettings({
                zoomFactors: v === '1' ? own : { ...own, [EVERY_SITE]: Number(v) },
              });
            }}
            options={[0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((x) => ({
              value: String(x),
              label: `${Math.round(x * 100)}%`,
            }))}
          />
        </FieldRow>
        <FieldRow
          label={t('settings.general.minFont')}
          desc={t('settings.general.minFontDesc')}
          of={['minFontSize']}
        >
          <Select
            aria-label={t('settings.general.minFont')}
            value={String(settings.minFontSize || 0)}
            onChange={(v) => patchSettings({ minFontSize: Number(v) })}
            options={[
              { value: '0', label: t('settings.general.minFontNone') },
              ...[10, 12, 14, 16, 18, 20].map((x) => ({ value: String(x), label: `${x} px` })),
            ]}
          />
        </FieldRow>
        <Toggle
          label={t('settings.perf.spellcheck')}
          on={settings.perfSpellcheck}
          onChange={(v) => patchSettings({ perfSpellcheck: v })}
        />
      </SettingsGroup>

      <TranslateSettings />

      <SettingsGroup title={t('settings.general.behavior')}>
        <FieldRow of={['startupMode']} label={t('settings.general.onStartup')}>
          <Select
            aria-label={t('settings.general.onStartup')}
            value={settings.startupMode || 'session'}
            onChange={(v) =>
              patchSettings({
                startupMode: v as 'session' | 'newtab' | 'pages',
              })
            }
            options={[
              { value: 'session', label: t('settings.general.startupSession') },
              { value: 'newtab', label: t('settings.general.startupNewtab') },
              { value: 'pages', label: t('settings.general.startupPages') },
            ]}
          />
        </FieldRow>
        {(settings.startupMode || 'session') === 'pages' && (
          <FieldRow
            label={t('settings.general.startupPagesLabel')}
            desc={t('settings.general.startupPagesDesc')}
          >
            <textarea
              rows={4}
              value={settings.startupPages || ''}
              onChange={(e) => patchSettings({ startupPages: e.target.value })}
              placeholder={'https://example.com\nhttps://wikipedia.org'}
            />
          </FieldRow>
        )}
        {atLogin?.supported && (
          <Toggle
            label={t('settings.general.loginStart')}
            on={atLogin.on}
            onChange={(on) => void window.shell?.loginStartSet?.(on).then(setAtLogin)}
          />
        )}
        <Toggle
          label={t('settings.general.openExternalInApp')}
          on={settings.openExternalInApp}
          onChange={(v) => patchSettings({ openExternalInApp: v })}
        />
        <Toggle
          label={t('settings.general.autofill')}
          hint={t('settings.general.autofillHint')}
          on={settings.passwordsAutofill}
          onChange={(v) => patchSettings({ passwordsAutofill: v })}
        />
      </SettingsGroup>
    </div>
  );
}
