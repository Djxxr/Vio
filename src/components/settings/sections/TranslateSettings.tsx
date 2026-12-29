import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useT } from '../../../i18n';
import { getUiLocale } from '../../../i18n/core';
import { useStore } from '../../../store';
import { Row, SettingsGroup, Toggle } from '../SettingsControls';

type Model = { key: string; bytes: number };

const nameOf = (code: string) =>
  new Intl.DisplayNames([getUiLocale()], { type: 'language' }).of(code.replace('_', '-')) || code;

function Chips({
  items,
  label,
  onRemove,
}: {
  items: string[];
  label: string;
  onRemove: (x: string) => void;
}) {
  const t = useT();
  if (!items.length) return null;
  return (
    <Row label={label}>
      <span className="chip-list">
        {items.map((x) => (
          <button
            key={x}
            type="button"
            className="sbtn"
            title={t('common.delete')}
            onClick={() => onRemove(x)}
          >
            {/^[a-z]{2,3}$/.test(x) ? nameOf(x) : x} <X size={12} strokeWidth={2} />
          </button>
        ))}
      </span>
    </Row>
  );
}

export function TranslateSettings() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const [models, setModels] = useState<Model[]>([]);
  const refresh = () => void window.shell?.translateList?.().then((x) => setModels(x || []));
  useEffect(refresh, []);

  const without = (list: string[], x: string) => list.filter((y) => y !== x);
  return (
    <SettingsGroup title={t('translate.settings')}>
      <Toggle
        label={t('translate.settingsOffer')}
        hint={t('translate.settingsHint')}
        on={settings.translateOffer}
        onChange={(v) => patchSettings({ translateOffer: v })}
      />
      <Chips
        items={settings.translateAlways}
        label={t('translate.settingsAlways')}
        onRemove={(x) => patchSettings({ translateAlways: without(settings.translateAlways, x) })}
      />
      <Chips
        items={settings.translateNever}
        label={t('translate.settingsNever')}
        onRemove={(x) => patchSettings({ translateNever: without(settings.translateNever, x) })}
      />
      {models.map((m) => {
        const [from, to] = m.key.split('-');
        return (
          <Row
            key={m.key}
            label={t('translate.pair', { from: nameOf(from), to: nameOf(to) })}
            desc={t('translate.settingsSize', { size: Math.round(m.bytes / 1e6) })}
          >
            <button
              type="button"
              className="sbtn danger-text"
              onClick={() => void window.shell?.translateRemove?.(m.key).then(refresh)}
            >
              {t('common.delete')}
            </button>
          </Row>
        );
      })}
    </SettingsGroup>
  );
}
