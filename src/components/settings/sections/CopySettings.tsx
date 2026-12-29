import { useEffect, useState, type FormEvent } from 'react';
import { useT } from '../../../i18n';
import { getUiLocale } from '../../../i18n/core';
import { installExtensions } from '../../../lib/browserImport';
import { toast } from '../../../lib/toast';
import { applySettings, ownSettings } from '../../../lib/vioCopy';
import { ErrorNote, LiveStrength, PasswordInput } from '../../passwords/shared';
import { FieldRow, Row, SettingsGroup, Toggle } from '../SettingsControls';

type Inside = Awaited<ReturnType<NonNullable<NonNullable<Window['shell']>['copyUnlock']>>>;
const PARTS = [
  'bookmarks',
  'passwords',
  'notes',
  'history',
  'settings',
  'protection',
  'extensions',
];

function MakeCopy() {
  const t = useT();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [withHistory, setWithHistory] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (password !== again) return setError(t('copy.differ'));
    setBusy(true);
    setError('');
    const res = await window.shell
      ?.copyCreate?.({ password, withHistory, settings: ownSettings() })
      .catch(() => null);
    setBusy(false);
    if (res?.canceled) return;
    if (!res?.ok) return setError(res?.error || t('copy.failed'));
    setPassword('');
    setAgain('');
    toast(t('copy.saved', { name: res.name ?? '' }), { id: 'vio-copy' });
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <SettingsGroup title={t('copy.title')}>
        <p className="snote">{t('copy.makeHint')}</p>
        <FieldRow label={t('copy.password')} desc={t('copy.lost')}>
          <div className="pw-stack">
            <PasswordInput
              autoComplete="new-password"
              aria-label={t('copy.password')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <LiveStrength password={password} />
          </div>
        </FieldRow>
        <FieldRow label={t('copy.repeat')}>
          <PasswordInput
            autoComplete="new-password"
            aria-label={t('copy.repeat')}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </FieldRow>
        <Toggle label={t('copy.history')} on={withHistory} onChange={setWithHistory} />
        <ErrorNote text={error} />
        <div className="pw-actions">
          <button type="submit" className="sbtn primary" disabled={busy || !password || !again}>
            {t('copy.save')}
          </button>
        </div>
      </SettingsGroup>
    </form>
  );
}

function RestoreCopy() {
  const t = useT();
  const [file, setFile] = useState('');
  const [password, setPassword] = useState('');
  const [inside, setInside] = useState<Inside | null>(null);
  const [want, setWant] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState(false);
  useEffect(() => void window.shell?.copyCanUndo?.().then((x) => setUndo(Boolean(x?.ok))), []);

  const has = (part: string) => {
    if (!inside) return false;
    if (part === 'settings' || part === 'protection') return Boolean(inside.settings);
    if (part === 'passwords') return inside.passwords != null;
    const x = inside[part as 'bookmarks' | 'notes' | 'history' | 'extensions'];
    return Array.isArray(x) ? x.length > 0 : Boolean(x);
  };
  const problem = (code?: string) =>
    t(code === 'password' ? 'copy.wrong' : code === 'newer' ? 'copy.newer' : 'copy.format');

  const pick = async () => {
    const res = await window.shell?.copyPick?.();
    if (!res || res.canceled) return;
    setInside(null);
    setPassword('');
    setNote('');
    setError(res.ok ? '' : problem(res.code));
    setFile(res.ok ? (res.name ?? '') : '');
  };

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const res = await window.shell?.copyUnlock?.(password).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError(problem(res?.code));
    setPassword('');
    setInside(res);
    setWant(Object.fromEntries(PARTS.map((p) => [p, p !== 'protection' && p !== 'history'])));
  };

  const run = async () => {
    if (!inside || busy) return;
    const chosen = Object.fromEntries(PARTS.map((p) => [p, Boolean(want[p] && has(p))]));
    setBusy(true);
    setError('');
    const res = await window.shell?.copyRestore?.(chosen, ownSettings()).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      return setError(t('copy.failed'));
    }
    applySettings(inside.settings, { settings: chosen.settings, protection: chosen.protection });
    setInside(null);
    setFile('');
    setUndo(true);
    setNote(t('copy.done'));
    if (chosen.extensions) {
      const { installed } = await installExtensions(inside.extensions ?? [], (name) =>
        setNote(name),
      );
      setNote(`${t('copy.done')} ${t('copy.doneExtensions', { n: installed })}`);
    }
    setBusy(false);
  };

  const takeBack = async () => {
    setError('');
    const res = await window.shell?.copyUndo?.().catch(() => null);
    if (!res?.ok) return setError(t('copy.failed'));
    applySettings(res.settings, { settings: true, protection: true });
    setUndo(false);
    setNote(t('copy.undone'));
  };

  return (
    <SettingsGroup title={t('copy.restore')}>
      <Row label={file || t('copy.restoreHint')}>
        <button type="button" className="sbtn" onClick={() => void pick()}>
          {t('copy.pick')}
        </button>
      </Row>
      {file && !inside ? (
        <form onSubmit={(e) => void unlock(e)}>
          <FieldRow label={t('copy.password')}>
            <PasswordInput
              autoComplete="off"
              aria-label={t('copy.password')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FieldRow>
          <div className="pw-actions">
            <button type="submit" className="sbtn primary" disabled={busy || !password}>
              {t('copy.open')}
            </button>
          </div>
        </form>
      ) : null}
      {inside ? (
        <>
          <p className="snote">
            {t('copy.madeOn', {
              date: new Date(inside.createdAt ?? 0).toLocaleDateString(getUiLocale()),
              version: inside.version ?? '',
            })}
            . {t('copy.replaces')}
          </p>
          {PARTS.filter(has).map((part) => {
            const x = inside[part as 'bookmarks'] as unknown;
            const n = Array.isArray(x) ? x.length : typeof x === 'number' ? x : 0;
            return (
              <Toggle
                key={part}
                label={t(`copy.${part === 'history' ? 'historyOf' : part}`, { n })}
                hint={part === 'protection' ? t('copy.protectionHint') : undefined}
                on={Boolean(want[part])}
                onChange={(v) => setWant((w) => ({ ...w, [part]: v }))}
              />
            );
          })}
          <div className="pw-actions">
            <button
              type="button"
              className="sbtn primary"
              disabled={busy || !PARTS.some((p) => want[p] && has(p))}
              onClick={() => void run()}
            >
              {t('copy.run')}
            </button>
          </div>
        </>
      ) : null}
      <ErrorNote text={error} />
      {note ? (
        <p className="snote" role="status">
          {note}
        </p>
      ) : null}
      {undo && !busy ? (
        <Row label={t('copy.undo')} desc={t('copy.undoHint')}>
          <button type="button" className="sbtn" onClick={() => void takeBack()}>
            {t('copy.undo')}
          </button>
        </Row>
      ) : null}
    </SettingsGroup>
  );
}

export const CopySettings = () => (
  <>
    <MakeCopy />
    <RestoreCopy />
  </>
);
