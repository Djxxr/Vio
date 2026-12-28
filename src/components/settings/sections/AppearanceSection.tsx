import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { playSample } from '../../../hooks/useUiSounds';
import { configureSounds } from '../../../utils/soundEffects';
import { ColorPicker, Segmented } from '../../ui';
import {
  THEMES,
  useStore,
  type BookmarksBarMode,
  type PageColorScheme,
  type Settings,
  type SoundProfile,
  type ThemeId,
  type UiDensity,
} from '../../../store';
import { LookPreview } from '../LookPreview';
import { Row, SettingsGroup, SliderRow, Toggle } from '../SettingsControls';

const SWATCHES = [
  '#6b9eff',
  '#e8eaef',
  '#7dcea0',
  '#e7a067',
  '#c39bd3',
  '#5dade2',
  '#f1948a',
  '#85929e',
  '#4db6e2',
  '#b388ff',
];

function configureSoundsForPreview(settings: Settings) {
  configureSounds({
    profile: (settings.soundProfile || 'ios') as SoundProfile,
    volume: typeof settings.soundVolume === 'number' ? settings.soundVolume : 55,
    typing: true,
    tabs: true,
    ui: true,
    downloads: true,
  });
}

export function AppearanceSection({ sidebar }: { sidebar?: ReactNode }) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);

  return (
    <div className="look-split">
      <div className="settings-stack">
        <SettingsGroup title={t('settings.look.theme')}>
          <div className="stheme-grid" role="radiogroup" aria-label={t('settings.look.theme')}>
            {(Object.keys(THEMES) as ThemeId[]).map((id) => {
              const theme = THEMES[id];
              const on = settings.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`stheme${on ? ' on' : ''}`}
                  onClick={() =>
                    patchSettings({
                      theme: id,
                      ...(settings.useThemeAccent ? { accent: theme.accent } : {}),
                    })
                  }
                >
                  <span className="stheme-chip" style={{ background: theme.bg }} aria-hidden>
                    <i style={{ background: theme.accent }} />
                  </span>
                  {theme.label}
                </button>
              );
            })}
          </div>
          <Toggle
            label={t('settings.look.themeAccent')}
            on={settings.useThemeAccent}
            onChange={(v) => {
              const theme = THEMES[settings.theme];
              patchSettings({ useThemeAccent: v, ...(v ? { accent: theme.accent } : {}) });
            }}
          />
          {!settings.useThemeAccent && (
            <Row label={t('settings.look.accentColor')}>
              <div className="sswatches">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`sswatch ${settings.accent === c ? 'on' : ''}`}
                    style={{ background: c }}
                    onClick={() => patchSettings({ accent: c })}
                  />
                ))}
                <ColorPicker
                  value={settings.accent}
                  empty={SWATCHES.includes(settings.accent)}
                  onChange={(accent) => patchSettings({ accent })}
                  aria-label={t('settings.look.customAccentAria')}
                />
              </div>
            </Row>
          )}
        </SettingsGroup>

        <SettingsGroup title={t('settings.look.bookmarksBar')}>
          <Row
            of={['bookmarksBarMode', 'showBookmarksBar']}
            label={t('settings.look.bookmarksBarMode')}
          >
            <Segmented
              value={settings.bookmarksBarMode || 'never'}
              options={[
                { id: 'always', label: t('settings.look.bookmarksBarAlways') },
                { id: 'newtab', label: t('settings.look.bookmarksBarNewtab') },
                { id: 'never', label: t('settings.look.bookmarksBarNever') },
              ]}
              onChange={(v) =>
                patchSettings({
                  bookmarksBarMode: v as BookmarksBarMode,
                  showBookmarksBar: v !== 'never',
                })
              }
            />
          </Row>
        </SettingsGroup>

        <SettingsGroup title={t('settings.look.sidebar')}>
          <Row of={['sidebarMode']} label={t('settings.look.sidebarMode')}>
            <Segmented
              value={settings.sidebarMode}
              options={[
                { id: 'on', label: t('settings.look.sidebarOn') },
                { id: 'auto', label: t('settings.look.sidebarAuto') },
                { id: 'off', label: t('settings.look.sidebarOff') },
              ]}
              onChange={(v) => patchSettings({ sidebarMode: v as Settings['sidebarMode'] })}
            />
          </Row>
          {settings.sidebarMode === 'auto' && (
            <>
              <Toggle
                label={t('settings.look.sidebarPush')}
                on={!!settings.sidebarPush}
                onChange={(v) => patchSettings({ sidebarPush: v })}
              />
              <SliderRow
                label={t('settings.look.sidebarOpacity')}
                value={`${settings.sidebarOpacity ?? 100}%`}
                valueNum={settings.sidebarOpacity ?? 100}
                min={40}
                max={100}
                onChange={(v) => patchSettings({ sidebarOpacity: v })}
              />
            </>
          )}
        </SettingsGroup>

        <SettingsGroup title={t('settings.look.pages')}>
          <Row
            of={['pageColorScheme']}
            label={t('settings.look.pageAppearance')}
            desc={t('settings.look.pageAppearanceDesc')}
          >
            <Segmented
              value={settings.pageColorScheme || 'system'}
              options={[
                { id: 'system', label: t('settings.look.system') },
                { id: 'light', label: t('settings.look.light') },
                { id: 'dark', label: t('settings.look.dark') },
              ]}
              onChange={(v) => patchSettings({ pageColorScheme: v as PageColorScheme })}
            />
          </Row>
          <Toggle
            label={t('settings.look.darkScrollbars')}
            on={settings.darkPageScrollbars}
            onChange={(v) => patchSettings({ darkPageScrollbars: v })}
          />
          <Toggle
            label={t('settings.look.youtubeGlow')}
            on={!!settings.youtubeGlow}
            onChange={(v) => patchSettings({ youtubeGlow: v })}
          />
        </SettingsGroup>

        <SettingsGroup title={t('settings.look.sounds')}>
          <Toggle
            label={t('settings.look.soundsEnable')}
            on={!!settings.uiSoundsEnabled}
            onChange={(v) => patchSettings({ uiSoundsEnabled: v })}
          />
          <Row of={['soundProfile']} label={t('settings.look.soundProfile')}>
            <Segmented
              value={settings.soundProfile || 'ios'}
              options={[
                { id: 'ios', label: t('settings.look.soundIos') },
                { id: 'tactile', label: t('settings.look.soundTactile') },
                { id: 'minimal', label: t('settings.look.soundMinimal') },
              ]}
              onChange={(v) => patchSettings({ soundProfile: v as SoundProfile })}
            />
          </Row>
          <Row label={t('settings.look.soundPreview')}>
            <button
              type="button"
              className="sbtn"
              onClick={() => {
                configureSoundsForPreview(settings);
                playSample();
              }}
            >
              {t('settings.look.soundPreviewBtn')}
            </button>
          </Row>
          <SliderRow
            of={['soundVolume']}
            label={t('settings.look.soundVolume')}
            value={`${Math.round(settings.soundVolume ?? 55)}%`}
            min={0}
            max={100}
            valueNum={Math.round(settings.soundVolume ?? 55)}
            disabled={!settings.uiSoundsEnabled}
            onChange={(n) => patchSettings({ soundVolume: n })}
          />
          <Toggle
            label={t('settings.look.soundTyping')}
            on={settings.soundTyping !== false}
            onChange={(v) => patchSettings({ soundTyping: v })}
          />
          <Toggle
            label={t('settings.look.soundTabs')}
            on={settings.soundTabs !== false}
            onChange={(v) => patchSettings({ soundTabs: v })}
          />
          <Toggle
            label={t('settings.look.soundUi')}
            on={settings.soundUi !== false}
            onChange={(v) => patchSettings({ soundUi: v })}
          />
          <Toggle
            label={t('settings.look.soundDownloads')}
            on={settings.soundDownloads !== false}
            onChange={(v) => patchSettings({ soundDownloads: v })}
          />
        </SettingsGroup>

        <SettingsGroup title={t('settings.look.glassUi')}>
          <Toggle
            label={t('settings.look.glassEffect')}
            on={settings.uiGlass}
            onChange={(v) => patchSettings({ uiGlass: v })}
          />
          <SliderRow
            of={['glassBlur']}
            label={t('settings.look.glassBlur')}
            value={`${settings.glassBlur} px`}
            min={8}
            max={32}
            valueNum={settings.glassBlur}
            disabled={!settings.uiGlass}
            onChange={(n) => patchSettings({ glassBlur: n })}
          />
          <SliderRow
            of={['glassOpacity']}
            label={t('settings.look.glassOpacity')}
            value={`${Math.round(settings.glassOpacity * 100)}%`}
            min={25}
            max={85}
            valueNum={Math.round(settings.glassOpacity * 100)}
            disabled={!settings.uiGlass}
            onChange={(n) => patchSettings({ glassOpacity: n / 100 })}
          />
          <Toggle
            label={t('settings.look.uiMotion')}
            on={settings.uiMotion}
            onChange={(v) => patchSettings({ uiMotion: v, perfReduceMotion: !v })}
          />
          <Row of={['uiDensity']} label={t('settings.look.uiDensity')}>
            <Segmented
              value={settings.uiDensity}
              options={[
                { id: 'comfortable', label: t('settings.look.uiDensityComfortable') },
                { id: 'compact', label: t('settings.look.uiDensityCompact') },
              ]}
              onChange={(v) => patchSettings({ uiDensity: v as UiDensity })}
            />
          </Row>
        </SettingsGroup>
        {sidebar}
      </div>
      <LookPreview />
    </div>
  );
}
