import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Volume2 } from 'lucide-react';
import { useT } from '../../../i18n';
import { playSample } from '../../../hooks/useUiSounds';
import { configureSounds } from '../../../utils/soundEffects';
import {
  AccentPicker,
  BackgroundPicker,
  ModePicker,
  TextColorPicker,
  ThemePicker,
} from '../../look/pickers';
import { LookPreview, type LookPart } from '../../look/LookPreview';
import { Segmented } from '../../ui';
import {
  THEMES,
  useStore,
  type BookmarksBarMode,
  type PageColorScheme,
  type Settings,
  type SoundProfile,
  type UiDensity,
} from '../../../store';
import {
  CompactToggle,
  Row,
  SettingsGroup,
  SliderRow,
  Toggle,
  useSettingsSearching,
} from '../SettingsControls';
import { SideAppsGroup } from './SideAppsGroup';

type LookTab = 'colors' | 'window' | 'effects' | 'sounds';
const TABS: LookTab[] = ['colors', 'window', 'effects', 'sounds'];

/** Where each part of the preview is changed: the tab, and the group or row to show. */
const PLACE: Record<LookPart, [LookTab, string]> = {
  window: ['window', 'density'],
  bookmarks: ['window', 'bookmarks'],
  sidebar: ['window', 'sidebar'],
  background: ['colors', 'background'],
  accent: ['colors', 'accent'],
  menu: ['effects', 'glass'],
};

/** What "Undo" brings back. The picture itself is a file, so it stays as it is. */
const LOOK: (keyof Settings)[] = [
  'theme',
  'themeDarkPick',
  'themeFollowSystem',
  'useThemeAccent',
  'accent',
  'bgStyle',
  'homeBgBlur',
  'homeBgDim',
  'homeBgFit',
  'homeBgZoom',
  'homeTextColor',
  'pageColorScheme',
  'bookmarksBarMode',
  'showBookmarksBar',
  'tabsPlace',
  'sidebarMode',
  'sidebarPush',
  'sidebarOpacity',
  'sidePanelWidth',
  'uiDensity',
  'uiGlass',
  'glassBlur',
  'glassOpacity',
  'uiMotion',
  'perfReduceMotion',
  'darkPageScrollbars',
  'youtubeGlow',
];

let lastTab: LookTab = 'colors';

export function AppearanceSection() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const forSidebar = useStore((s) => s.settingsTab === 'sidebar');
  const searching = useSettingsSearching();
  const [tab, setTab] = useState<LookTab>(forSidebar ? 'window' : lastTab);
  const [atOpen] = useState(settings);
  const rootRef = useRef<HTMLDivElement>(null);

  const open = (next: LookTab) => {
    lastTab = next;
    setTab(next);
  };
  useEffect(() => {
    if (forSidebar) setTab('window');
  }, [forSidebar]);

  const show = (part: LookPart) => {
    const [next, place] = PLACE[part];
    open(next);
    requestAnimationFrame(() => {
      const el = rootRef.current?.querySelector(`[data-look="${place}"]`);
      el?.scrollIntoView({ block: 'nearest', behavior: settings.uiMotion ? 'smooth' : 'auto' });
      rootRef.current?.querySelector('.look-shown')?.classList.remove('look-shown');
      requestAnimationFrame(() => el?.classList.add('look-shown'));
      el?.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"], button')?.focus(
        { preventScroll: true },
      );
    });
  };

  const samePicture = atOpen.homeBgImage === settings.homeBgImage;
  const undoable = LOOK.filter((k) => {
    if (!samePicture && k === 'bgStyle') return false;
    // With the system the theme changes by itself.
    if (atOpen.themeFollowSystem && settings.themeFollowSystem && (k === 'theme' || k === 'accent'))
      return false;
    return atOpen[k] !== settings[k];
  });

  const sidebarOn = settings.sidebarMode !== 'off';
  const volume = Math.round(settings.soundVolume ?? 55);
  const profile = (settings.soundProfile || 'ios') as SoundProfile;

  const panes: Record<LookTab, ReactNode> = {
    colors: (
      <>
        <SettingsGroup title={t('look.theme')} find={t('look.findTheme')}>
          <Row
            label={t('look.mode')}
            find={t('look.findMode')}
            desc={
              settings.themeFollowSystem
                ? t('look.modeSystemDesc', {
                    day: THEMES.paper.label,
                    night: THEMES[settings.themeDarkPick].label,
                  })
                : undefined
            }
          >
            <ModePicker />
          </Row>
          <ThemePicker />
        </SettingsGroup>
        <SettingsGroup
          place="background"
          title={t('look.background')}
          find={t('look.findBackground')}
        >
          <BackgroundPicker />
        </SettingsGroup>
        <SettingsGroup place="accent" title={t('look.accent')} find={t('look.findAccent')}>
          <AccentPicker />
        </SettingsGroup>
        <SettingsGroup title={t('look.textColor')} find={t('look.findText')}>
          <TextColorPicker />
        </SettingsGroup>
        <SettingsGroup title={t('settings.look.pages')}>
          <Row
            of={['pageColorScheme']}
            label={t('settings.look.pageAppearance')}
            desc={t('settings.look.pageAppearanceDesc')}
          >
            <Segmented
              value={settings.pageColorScheme || 'system'}
              aria-label={t('settings.look.pageAppearance')}
              options={[
                { id: 'system', label: t('settings.look.system') },
                { id: 'light', label: t('settings.look.light') },
                { id: 'dark', label: t('settings.look.dark') },
              ]}
              onChange={(v) => patchSettings({ pageColorScheme: v as PageColorScheme })}
            />
          </Row>
        </SettingsGroup>
      </>
    ),
    window: (
      <>
        <SettingsGroup title={t('look.bars')}>
          <Row
            place="bookmarks"
            of={['bookmarksBarMode', 'showBookmarksBar']}
            label={t('settings.look.bookmarksBar')}
          >
            <Segmented
              value={settings.bookmarksBarMode || 'never'}
              aria-label={t('settings.look.bookmarksBar')}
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
          <Row of={['tabsPlace']} label={t('settings.look.tabsPlace')}>
            <Segmented
              value={settings.tabsPlace}
              aria-label={t('settings.look.tabsPlace')}
              options={[
                { id: 'top', label: t('settings.look.tabsTop') },
                { id: 'side', label: t('settings.look.tabsSide') },
              ]}
              onChange={(v) => patchSettings({ tabsPlace: v as Settings['tabsPlace'] })}
            />
          </Row>
          <Row
            place="sidebar"
            of={['sidebarMode']}
            label={t('settings.look.sidebar')}
            desc={t('look.sidebarDesc')}
          >
            <Segmented
              value={settings.sidebarMode}
              aria-label={t('settings.look.sidebar')}
              options={[
                { id: 'on', label: t('settings.look.sidebarOn') },
                { id: 'auto', label: t('settings.look.sidebarAuto') },
                { id: 'off', label: t('settings.look.sidebarOff') },
              ]}
              onChange={(v) =>
                patchSettings({
                  sidebarMode: v as Settings['sidebarMode'],
                  ...(v === 'off' ? { sidePanelOpen: false } : {}),
                })
              }
            />
          </Row>
          {settings.sidebarMode === 'auto' || searching ? (
            <>
              <Toggle
                label={t('settings.look.sidebarPush')}
                on={!!settings.sidebarPush}
                onChange={(v) => patchSettings({ sidebarPush: v })}
              />
              <SliderRow
                of={['sidebarOpacity']}
                label={t('settings.look.sidebarOpacity')}
                value={`${settings.sidebarOpacity ?? 100}%`}
                valueNum={settings.sidebarOpacity ?? 100}
                min={40}
                max={100}
                onChange={(v) => patchSettings({ sidebarOpacity: v })}
              />
            </>
          ) : null}
          {sidebarOn || searching ? (
            <SliderRow
              of={['sidePanelWidth']}
              label={t('settings.sidebar.panelWidth')}
              value={`${settings.sidePanelWidth} px`}
              min={280}
              max={720}
              valueNum={settings.sidePanelWidth}
              onChange={(n) => patchSettings({ sidePanelWidth: n })}
            />
          ) : null}
          <Row
            place="density"
            of={['uiDensity']}
            label={t('settings.look.uiDensity')}
            desc={t('look.densityDesc')}
          >
            <Segmented
              value={settings.uiDensity}
              aria-label={t('settings.look.uiDensity')}
              options={[
                { id: 'comfortable', label: t('settings.look.uiDensityComfortable') },
                { id: 'compact', label: t('settings.look.uiDensityCompact') },
              ]}
              onChange={(v) => patchSettings({ uiDensity: v as UiDensity })}
            />
          </Row>
        </SettingsGroup>
        <SideAppsGroup />
      </>
    ),
    effects: (
      <>
        <SettingsGroup place="glass" title={t('look.inVio')}>
          <Toggle
            label={t('settings.look.glassEffect')}
            hint={t('look.glassDesc')}
            on={settings.uiGlass}
            onChange={(v) => patchSettings({ uiGlass: v })}
          />
          {settings.uiGlass || searching ? (
            <>
              <SliderRow
                of={['glassBlur']}
                label={t('settings.look.glassBlur')}
                value={`${settings.glassBlur} px`}
                min={8}
                max={32}
                valueNum={settings.glassBlur}
                onChange={(n) => patchSettings({ glassBlur: n })}
              />
              <SliderRow
                of={['glassOpacity']}
                label={t('settings.look.glassOpacity')}
                value={`${Math.round(settings.glassOpacity * 100)}%`}
                min={25}
                max={85}
                valueNum={Math.round(settings.glassOpacity * 100)}
                onChange={(n) => patchSettings({ glassOpacity: n / 100 })}
              />
            </>
          ) : null}
          <Toggle
            label={t('settings.look.uiMotion')}
            hint={t('look.motionDesc')}
            on={settings.uiMotion}
            onChange={(v) => patchSettings({ uiMotion: v, perfReduceMotion: !v })}
          />
        </SettingsGroup>
        <SettingsGroup title={t('look.onPages')}>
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
      </>
    ),
    sounds: (
      <SettingsGroup title={t('settings.look.sounds')}>
        <Toggle
          label={t('look.soundsOn')}
          hint={t('look.soundsDesc')}
          on={!!settings.uiSoundsEnabled}
          onChange={(v) => patchSettings({ uiSoundsEnabled: v })}
        />
        {settings.uiSoundsEnabled || searching ? (
          <>
            <Row of={['soundProfile']} label={t('settings.look.soundProfile')}>
              <Segmented
                value={profile}
                aria-label={t('settings.look.soundProfile')}
                options={[
                  { id: 'ios', label: t('settings.look.soundIos') },
                  { id: 'tactile', label: t('settings.look.soundTactile') },
                  { id: 'minimal', label: t('settings.look.soundMinimal') },
                ]}
                onChange={(v) => patchSettings({ soundProfile: v as SoundProfile })}
              />
              <button
                type="button"
                className="sbtn"
                onClick={() => {
                  configureSounds({
                    profile,
                    volume,
                    typing: true,
                    tabs: true,
                    ui: true,
                    downloads: true,
                  });
                  playSample();
                }}
              >
                <Volume2 size={15} strokeWidth={1.75} />
                {t('look.listen')}
              </button>
            </Row>
            <SliderRow
              of={['soundVolume']}
              label={t('settings.look.soundVolume')}
              value={`${volume}%`}
              min={0}
              max={100}
              valueNum={volume}
              onChange={(n) => patchSettings({ soundVolume: n })}
            />
            <CompactToggle
              label={t('settings.look.soundTyping')}
              on={settings.soundTyping !== false}
              onChange={(v) => patchSettings({ soundTyping: v })}
            />
            <CompactToggle
              label={t('settings.look.soundTabs')}
              on={settings.soundTabs !== false}
              onChange={(v) => patchSettings({ soundTabs: v })}
            />
            <CompactToggle
              label={t('settings.look.soundUi')}
              on={settings.soundUi !== false}
              onChange={(v) => patchSettings({ soundUi: v })}
            />
            <CompactToggle
              label={t('settings.look.soundDownloads')}
              on={settings.soundDownloads !== false}
              onChange={(v) => patchSettings({ soundDownloads: v })}
            />
          </>
        ) : null}
      </SettingsGroup>
    ),
  };

  if (searching) {
    return (
      <div className="settings-stack">
        {TABS.map((id) => (
          <div key={id} className="look-pane">
            {panes[id]}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="look-split" ref={rootRef}>
      <div className="look-controls">
        <Segmented
          value={tab}
          aria-label={t('look.tabs')}
          options={TABS.map((id) => ({ id, label: t(`look.tab.${id}`) }))}
          onChange={(id) => open(id as LookTab)}
        />
        <div key={tab} className="look-pane">
          {panes[tab]}
        </div>
      </div>
      <LookPreview
        menu={tab === 'effects'}
        onPart={show}
        onUndo={
          undoable.length
            ? () =>
                patchSettings(
                  Object.fromEntries(undoable.map((k) => [k, atOpen[k]])) as Partial<Settings>,
                )
            : undefined
        }
      />
    </div>
  );
}
