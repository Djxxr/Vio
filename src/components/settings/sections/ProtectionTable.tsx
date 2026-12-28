import type { ReactNode } from 'react';
import { Select } from '../../ui/Select';
import { useT } from '../../../i18n';
import { useStore, type Settings } from '../../../store';
import { FieldRow, SettingsGroup, Toggle, useSettingsSearching } from '../SettingsControls';

type Preset = Settings['privacyPreset'];

const LEVELS = {
  standard: {
    privacyPreset: 'standard',
    adblockEnabled: true,
    adblockNetwork: true,
    adblockCosmetic: true,
    adblockTrackers: true,
    adblockUpdateLists: true,
    privacyStripTracking: true,
    privacySecGpc: true,
    privacyDnt: false,
    privacyReferrerPolicy: true,
    privacyThirdPartyCookies: 'trackers',
    privacyHttpsOnly: 'upgrade',
    privacyDoh: 'automatic',
    privacyChromeUa: true,
    privacyWebRtc: 'public_only',
    privacyFingerprint: false,
    privacyLocalNetwork: 'ask',
    privacySearchSuggest: true,
  },
  strict: {
    privacyPreset: 'strict',
    adblockEnabled: true,
    adblockNetwork: true,
    adblockCosmetic: true,
    adblockTrackers: true,
    adblockUpdateLists: true,
    privacyStripTracking: true,
    privacySecGpc: true,
    privacyDnt: true,
    privacyReferrerPolicy: true,
    privacyThirdPartyCookies: 'all',
    privacyHttpsOnly: 'block',
    privacyDoh: 'quad9',
    privacyChromeUa: true,
    privacyWebRtc: 'disable_udp',
    privacyFingerprint: true,
    privacyLocalNetwork: 'block',
    privacySearchSuggest: false,
  },
} as const satisfies Record<'standard' | 'strict', Partial<Settings>>;

type Key = Exclude<keyof (typeof LEVELS)['standard'], 'privacyPreset'>;
type Choice = { value: string | boolean; label: string };
type RowDef = { key: Key; label: string; hint?: string; choices: Choice[] };

const onOff = (on: string, off: string): Choice[] => [
  { value: true, label: on },
  { value: false, label: off },
];

const ROWS: RowDef[] = [
  { key: 'adblockEnabled', label: 'ads', choices: onOff('blocked', 'allowed') },
  {
    key: 'privacyThirdPartyCookies',
    label: 'cookies',
    choices: [
      { value: 'trackers', label: 'cookiesTrackers' },
      { value: 'all', label: 'cookiesAll' },
      { value: 'allow', label: 'cookiesAllow' },
    ],
  },
  {
    key: 'privacyStripTracking',
    label: 'links',
    hint: 'linksHint',
    choices: onOff('removed', 'kept'),
  },
  {
    key: 'privacyHttpsOnly',
    label: 'https',
    choices: [
      { value: 'upgrade', label: 'httpsUpgrade' },
      { value: 'block', label: 'httpsBlock' },
      { value: 'off', label: 'httpsOff' },
    ],
  },
  {
    key: 'privacyDoh',
    label: 'dns',
    choices: [
      { value: 'automatic', label: 'dnsAuto' },
      { value: 'quad9', label: 'dnsQuad9' },
      { value: 'cloudflare', label: 'dnsCloudflare' },
      { value: 'mullvad', label: 'dnsMullvad' },
      { value: 'nextdns', label: 'dnsNextdns' },
      { value: 'custom', label: 'dnsCustom' },
      { value: 'off', label: 'dnsOff' },
    ],
  },
  {
    key: 'privacyWebRtc',
    label: 'ip',
    choices: [
      { value: 'public_only', label: 'ipPublic' },
      { value: 'disable_udp', label: 'ipNoDirect' },
      { value: 'default', label: 'ipDefault' },
    ],
  },
  {
    key: 'privacyFingerprint',
    label: 'fingerprint',
    hint: 'fingerprintHint',
    choices: onOff('fingerprintOn', 'fingerprintOff'),
  },
  {
    key: 'privacyLocalNetwork',
    label: 'localNetwork',
    hint: 'localNetworkHint',
    choices: [
      { value: 'ask', label: 'localAsk' },
      { value: 'block', label: 'localBlock' },
      { value: 'off', label: 'localOff' },
    ],
  },
  { key: 'privacyReferrerPolicy', label: 'referrer', choices: onOff('shortened', 'full') },
  { key: 'privacyChromeUa', label: 'ua', choices: onOff('uaChrome', 'uaVio') },
  { key: 'privacySecGpc', label: 'gpc', choices: onOff('sent', 'notSent') },
  { key: 'privacyDnt', label: 'dnt', choices: onOff('sent', 'notSent') },
  { key: 'privacySearchSuggest', label: 'suggest', choices: onOff('fromEngine', 'fromHistory') },
];

const COLUMNS: { id: Preset; name: string; desc: string }[] = [
  { id: 'standard', name: 'presetStandard', desc: 'colStandard' },
  { id: 'strict', name: 'presetStrict', desc: 'colStrict' },
  { id: 'custom', name: 'presetCustom', desc: 'colCustom' },
];

export function ProtectionTable() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const searching = useSettingsSearching();
  const level = settings.privacyPreset;

  const name = (row: RowDef) => t(`settings.privacy.levels.${row.label}`);
  const text = (key: string) => t(`settings.privacy.levelText.${key}`);
  const labelOf = (row: RowDef, value: unknown) =>
    text(row.choices.find((c) => c.value === value)?.label ?? row.choices[0].label);
  const choose = (id: Preset) =>
    patchSettings(id === 'custom' ? { privacyPreset: 'custom' } : { ...LEVELS[id] });
  const set = (key: Key, value: string | boolean) =>
    patchSettings({ [key]: value } as Partial<Settings>);
  const select = (row: RowDef) => (
    <Select
      aria-label={name(row)}
      value={String(settings[row.key])}
      onChange={(v) => set(row.key, v)}
      options={row.choices.map((c) => ({ value: String(c.value), label: text(c.label) }))}
    />
  );

  if (searching) {
    return (
      <SettingsGroup title={t('settings.privacy.presetLevel')}>
        {ROWS.filter((r) => r.key !== 'adblockEnabled').map((r) =>
          typeof r.choices[0].value === 'boolean' ? (
            <Toggle
              key={r.key}
              label={name(r)}
              on={Boolean(settings[r.key])}
              onChange={(v) => set(r.key, v)}
            />
          ) : (
            <FieldRow key={r.key} label={name(r)}>
              {select(r)}
            </FieldRow>
          ),
        )}
      </SettingsGroup>
    );
  }

  const ownCell = (row: RowDef): ReactNode => {
    const value = settings[row.key];
    if (level !== 'custom') return labelOf(row, value);
    if (row.key === 'adblockEnabled') {
      return (
        <button
          type="button"
          className="lv-edit"
          aria-label={`${name(row)}: ${labelOf(row, value)}`}
          onClick={() => setSettingsTab('adblock')}
        >
          {labelOf(row, value)}
        </button>
      );
    }
    if (typeof value === 'boolean') {
      return (
        <button
          type="button"
          className="lv-edit"
          aria-label={`${name(row)}: ${labelOf(row, value)}`}
          onClick={() => set(row.key, !value)}
        >
          {labelOf(row, value)}
        </button>
      );
    }
    return select(row);
  };

  return (
    <div className="lv">
      <table>
        <thead>
          <tr>
            <th scope="col">{t('settings.privacy.presetLevel')}</th>
            {COLUMNS.map((c) => (
              <th key={c.id} scope="col">
                <button
                  type="button"
                  className="lv-head"
                  aria-pressed={level === c.id}
                  onClick={() => choose(c.id)}
                >
                  <strong>{t(`settings.privacy.${c.name}`)}</strong>
                  <span>{text(c.desc)}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                {name(row)}
                {row.hint ? <span>{text(row.hint)}</span> : null}
              </th>
              {COLUMNS.map((c) => (
                <td key={c.id} className={level === c.id ? 'on' : ''}>
                  {c.id === 'custom'
                    ? ownCell(row)
                    : labelOf(row, LEVELS[c.id as 'standard' | 'strict'][row.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lv-note">{text(level === 'custom' ? 'noteCustom' : 'noteReady')}</p>
    </div>
  );
}
