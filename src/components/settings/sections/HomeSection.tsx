import { Segmented } from '../../ui';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { useT } from '../../../i18n';
import {
  migrateHomeWidgets,
  normalizeHomeWidgets,
  useStore,
  type HomeAlign,
  type HomeLayout,
  type Settings,
} from '../../../store';
import { FieldRow, Row, SettingsGroup, Toggle, useSettingsSearching } from '../SettingsControls';

const PARTS = [
  ['homeShowClock', 'showClock'],
  ['homeShowDate', 'showDate'],
  ['homeShowGreeting', 'showGreeting'],
  ['homeShowApps', 'showApps'],
  ['homeShowEngine', 'showEngine'],
  ['homeShowBrand', 'showBrand'],
] as const satisfies readonly (readonly [keyof Settings, string])[];

const WIDGETS = [
  ['recent', 'homeShowRecent', 'widgetRecent'],
  ['notes', 'homeShowNotes', 'widgetNotes'],
  ['resources', 'homeShowStats', 'widgetResources'],
] as const satisfies readonly (readonly [string, keyof Settings, string])[];

export function HomeSection() {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const searching = useSettingsSearching();
  const t = useT();
  const name = (key: string) => t(`settings.home.${key}`);

  const setWidget = (type: (typeof WIDGETS)[number][0], flag: keyof Settings, on: boolean) => {
    const rest = (
      settings.homeWidgets.length
        ? normalizeHomeWidgets(settings.homeWidgets)
        : migrateHomeWidgets(settings)
    ).filter((w) => w.type !== type);
    const added = {
      id: `w-${Date.now().toString(36)}`,
      type,
      size: 'M' as const,
      anchor: 'center' as const,
      x: 0,
      y: 2,
      settings: {},
    };
    patchSettings({ [flag]: on, homeWidgets: on ? [...rest, added] : rest });
  };

  const parts = [
    ...PARTS.map(([key, label]) => ({
      label: name(label),
      on: Boolean(settings[key]),
      set: (on: boolean) => patchSettings({ [key]: on }),
    })),
    ...WIDGETS.map(([type, flag, label]) => ({
      label: name(label),
      on: settings.homeWidgets.some((w) => w.type === type),
      set: (on: boolean) => setWidget(type, flag, on),
    })),
  ];

  return (
    <div className="settings-stack">
      <SettingsGroup title={name('elements')}>
        {searching ? (
          parts.map((p) => <Toggle key={p.label} label={p.label} on={p.on} onChange={p.set} />)
        ) : (
          <div className="schips" role="group" aria-label={name('elements')}>
            {parts.map((p) => (
              <button
                key={p.label}
                type="button"
                className="schip"
                aria-pressed={p.on}
                onClick={() => p.set(!p.on)}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        {(settings.homeShowClock || searching) && (
          <Toggle
            label={name('clock24h')}
            on={settings.clock24h}
            onChange={(v) => patchSettings({ clock24h: v })}
          />
        )}
        {(settings.homeShowGreeting ||
          settings.homeHeadline ||
          settings.homeSubline ||
          searching) && (
          <>
            <FieldRow label={name('headline')} desc={name('headlineDesc')}>
              <Input
                value={settings.homeHeadline}
                onChange={(e) => patchSettings({ homeHeadline: e.target.value })}
                placeholder={name('headlinePlaceholder')}
              />
            </FieldRow>
            <FieldRow label={name('subline')}>
              <Input
                value={settings.homeSubline}
                onChange={(e) => patchSettings({ homeSubline: e.target.value })}
                placeholder={name('sublinePlaceholder')}
              />
            </FieldRow>
          </>
        )}
      </SettingsGroup>

      <SettingsGroup title={name('layoutGroup')}>
        <Row of={['homeLayout']} label={name('layout')}>
          <Select
            aria-label={name('layout')}
            value={settings.homeLayout}
            onChange={(v) => patchSettings({ homeLayout: v as HomeLayout })}
            options={[
              { value: 'dashboard', label: name('layoutDashboard') },
              { value: 'minimal', label: name('layoutMinimal') },
              { value: 'stack', label: name('layoutStack') },
              { value: 'split', label: name('layoutSplit') },
            ]}
          />
        </Row>
        <Row of={['homeAlign']} label={name('align')}>
          <Segmented
            value={settings.homeAlign}
            options={[
              { id: 'left', label: name('alignLeft') },
              { id: 'center', label: name('alignCenter') },
            ]}
            onChange={(v) => patchSettings({ homeAlign: v as HomeAlign })}
          />
        </Row>
      </SettingsGroup>
    </div>
  );
}
