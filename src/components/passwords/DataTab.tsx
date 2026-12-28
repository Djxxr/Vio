import { useEffect, useState, type FormEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import { FieldRow, Row, SettingsGroup, Toggle } from '../settings/SettingsControls';
import { errorOf, hostOf } from './helpers';
import { ConfirmMaster, ErrorNote, LiveStrength, PasswordInput } from './shared';
import type { PwStatus } from './types';

function MasterPassword({ status, onChange }: { status: PwStatus; onChange: () => Promise<void> }) {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askRemember, setAskRemember] = useState(false);

  const change = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (next !== again) return setError(t('settings.passwords.mismatch'));
    setBusy(true);
    const res = await window.shell?.passwordsChangeMaster?.(current, next);
    setBusy(false);
    const problem = errorOf(res, t('settings.passwords.statusIpcError'));
    setError(problem);
    if (problem) return;
    setCurrent('');
    setNext('');
    setAgain('');
    toast(t('settings.passwords.masterChanged'));
  };

  const setRemember = async (on: boolean) => {
    const res = await window.shell?.passwordsRemember?.(on);
    setAskRemember(res?.code === 'REAUTH');
    await onChange();
  };

  return (
    <SettingsGroup title={t('settings.passwords.masterPassword')}>
      {status.rememberAvailable ? (
        <Toggle
          label={t('settings.passwords.rememberDevice')}
          hint={t('settings.passwords.rememberHint')}
          on={status.remember}
          onChange={(v) => void setRemember(v)}
        />
      ) : null}
      {askRemember ? <ConfirmMaster onDone={() => void setRemember(true)} /> : null}
      <form onSubmit={(e) => void change(e)}>
        <FieldRow
          label={t('settings.passwords.changeMaster')}
          desc={t('settings.passwords.changeMasterHint')}
        >
          <div className="pw-stack">
            <PasswordInput
              autoComplete="current-password"
              aria-label={t('settings.passwords.currentMaster')}
              placeholder={t('settings.passwords.currentMaster')}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
            <PasswordInput
              autoComplete="new-password"
              aria-label={t('settings.passwords.newMaster')}
              placeholder={t('settings.passwords.newMaster')}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <LiveStrength password={next} />
            <PasswordInput
              autoComplete="new-password"
              aria-label={t('settings.passwords.repeatPassword')}
              placeholder={t('settings.passwords.repeatPassword')}
              value={again}
              onChange={(e) => setAgain(e.target.value)}
            />
          </div>
        </FieldRow>
        <ErrorNote text={error} />
        <div className="pw-actions">
          <button type="submit" className="sbtn" disabled={busy || !current || !next || !again}>
            {t('settings.passwords.change')}
          </button>
        </div>
      </form>
    </SettingsGroup>
  );
}

function ImportExport({ onChange }: { onChange: () => Promise<void> }) {
  const t = useT();
  const [master, setMaster] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  const importFile = async (file: File) => {
    setResult('');
    const res = await window.shell?.passwordsImport?.(await file.text());
    const problem = errorOf(res, t('settings.passwords.importFailed'));
    setError(problem);
    if (problem || !res) return;
    setResult(
      t('settings.passwords.importResult', {
        added: res.added ?? 0,
        updated: res.updated ?? 0,
        skipped: (res.skipped ?? 0) + (res.unchanged ?? 0),
      }),
    );
    await onChange();
  };

  const exportFile = async (e: FormEvent) => {
    e.preventDefault();
    const res = await window.shell?.passwordsExport?.(master);
    setMaster('');
    const problem = errorOf(res, t('settings.passwords.exportFailed'));
    setError(problem);
    if (problem || !res?.csv) return;
    const url = URL.createObjectURL(new Blob([res.csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vio-passwords.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <SettingsGroup title={t('settings.passwords.importExport')}>
      <Row label={t('settings.passwords.importCsv')} desc={t('settings.passwords.importHint')}>
        <label className="sbtn">
          <Upload size={14} strokeWidth={1.75} aria-hidden /> {t('settings.passwords.chooseFile')}
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </Row>
      {result ? <p className="snote">{result}</p> : null}
      <form onSubmit={(e) => void exportFile(e)}>
        <FieldRow
          label={t('settings.passwords.exportCsv')}
          desc={t('settings.passwords.exportHint')}
        >
          <div className="pw-line">
            <PasswordInput
              autoComplete="current-password"
              aria-label={t('settings.passwords.confirmMaster')}
              placeholder={t('settings.passwords.confirmMaster')}
              value={master}
              onChange={(e) => setMaster(e.target.value)}
            />
            <button type="submit" className="sbtn" disabled={!master}>
              <Download size={14} strokeWidth={1.75} aria-hidden /> {t('settings.passwords.export')}
            </button>
          </div>
        </FieldRow>
      </form>
      <ErrorNote text={error} />
    </SettingsGroup>
  );
}

function NeverSaved() {
  const t = useT();
  const [sites, setSites] = useState<string[]>([]);
  useEffect(() => {
    void window.shell?.passwordsNeverList?.().then((n) => Array.isArray(n) && setSites(n));
  }, []);
  if (!sites.length) return null;
  return (
    <SettingsGroup title={t('settings.passwords.neverSave')}>
      {sites.map((o) => (
        <div key={o} className="slist-row">
          <span className="grow">{hostOf(o)}</span>
          <button
            type="button"
            className="sbtn"
            onClick={() =>
              void window.shell
                ?.passwordsNeverRemove?.(o)
                .then(() => setSites((xs) => xs.filter((x) => x !== o)))
            }
          >
            {t('common.delete')}
          </button>
        </div>
      ))}
    </SettingsGroup>
  );
}

/** Master password, import and export, sites that are never saved. */
export function DataTab({ status, onChange }: { status: PwStatus; onChange: () => Promise<void> }) {
  return (
    <>
      <MasterPassword status={status} onChange={onChange} />
      <ImportExport onChange={onChange} />
      <NeverSaved />
    </>
  );
}
