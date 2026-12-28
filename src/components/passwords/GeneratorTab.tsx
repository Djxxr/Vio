import { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { useT } from '../../i18n';
import { useStore, type PasswordGeneratorOptions } from '../../store';
import { Row, SettingsGroup, SliderRow, Toggle } from '../settings/SettingsControls';
import { Segmented } from '../ui';
import { useCopySecret } from './helpers';
import { StrengthMeter } from './shared';

const SEPARATORS = ['-', '.', '_', ' '];

/** Digits and symbols in their own color: easier to read when typing the password elsewhere. */
function Colored({ text }: { text: string }) {
  return (
    <output className="pw-out">
      {[...text].map((c, i) => (
        <span key={i} className={/\d/.test(c) ? 'digit' : /[a-z\s]/i.test(c) ? '' : 'symbol'}>
          {c}
        </span>
      ))}
    </output>
  );
}

export function GeneratorTab() {
  const t = useT();
  const opts = useStore((s) => s.settings.passwordsGenerator);
  const patchSettings = useStore((s) => s.patchSettings);
  const copy = useCopySecret();
  const [out, setOut] = useState<{
    password: string;
    score: number;
    label: string;
    bits: number;
  } | null>(null);

  const patch = (p: Partial<PasswordGeneratorOptions>) =>
    patchSettings({ passwordsGenerator: { ...opts, ...p } });

  const generate = useCallback(async () => {
    const res = await window.shell?.passwordsGenerate?.(opts);
    if (res?.password) setOut(res);
  }, [opts]);
  useEffect(() => void generate(), [generate]);

  const kinds = ['upper', 'lower', 'digits', 'symbols'] as const;
  const chosen = kinds.filter((k) => opts[k]);

  return (
    <SettingsGroup title={t('settings.passwords.generator')}>
      <div className="pw-gen">
        <Colored text={out?.password ?? ''} />
        <div className="pw-line">
          {out ? (
            <StrengthMeter
              score={out.score}
              label={t('settings.passwords.bits', { label: out.label, n: out.bits })}
            />
          ) : null}
          <button type="button" className="sbtn" onClick={() => void generate()}>
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden /> {t('settings.passwords.another')}
          </button>
          <button
            type="button"
            className="sbtn primary"
            disabled={!out}
            onClick={() => out && void copy(out.password)}
          >
            <Copy size={14} strokeWidth={1.75} aria-hidden /> {t('common.copy')}
          </button>
        </div>
      </div>
      <Row label={t('settings.passwords.kind')}>
        <Segmented
          size="sm"
          aria-label={t('settings.passwords.kind')}
          value={opts.passphrase ? 'words' : 'chars'}
          options={[
            { id: 'chars', label: t('settings.passwords.kindChars') },
            { id: 'words', label: t('settings.passwords.kindWords') },
          ]}
          onChange={(id) => patch({ passphrase: id === 'words' })}
        />
      </Row>
      {opts.passphrase ? (
        <>
          <SliderRow
            label={t('settings.passwords.words')}
            desc={t('settings.passwords.wordsHint')}
            min={4}
            max={12}
            valueNum={opts.words}
            value={String(opts.words)}
            onChange={(n) => patch({ words: n })}
          />
          <Row label={t('settings.passwords.separator')}>
            <Segmented
              size="sm"
              aria-label={t('settings.passwords.separator')}
              value={opts.separator}
              options={SEPARATORS.map((s) => ({
                id: s,
                label: s === ' ' ? t('settings.passwords.space') : s,
              }))}
              onChange={(id) => patch({ separator: id })}
            />
          </Row>
          <Toggle
            label={t('settings.passwords.capitalize')}
            on={opts.capitalize}
            onChange={(v) => patch({ capitalize: v })}
          />
          <Toggle
            label={t('settings.passwords.addNumber')}
            on={opts.number}
            onChange={(v) => patch({ number: v })}
          />
        </>
      ) : (
        <>
          <SliderRow
            label={t('settings.passwords.length')}
            min={8}
            max={64}
            valueNum={opts.length}
            value={String(opts.length)}
            onChange={(n) => patch({ length: n })}
          />
          {kinds.map((k) => (
            <Toggle
              key={k}
              label={t(`settings.passwords.${k}`)}
              on={opts[k]}
              // At least one kind has to stay on.
              onChange={(v) => (v || chosen.length > 1) && patch({ [k]: v })}
            />
          ))}
          <Toggle
            label={t('settings.passwords.ambiguous')}
            hint={t('settings.passwords.ambiguousHint')}
            on={!opts.ambiguous}
            onChange={(v) => patch({ ambiguous: !v })}
          />
        </>
      )}
    </SettingsGroup>
  );
}
