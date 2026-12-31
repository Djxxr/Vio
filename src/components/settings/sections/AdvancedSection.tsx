import { ask } from '../../../lib/ask';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../../i18n';
import { useStore } from '../../../store';
import { openNews } from '../../../features/news';
import { useUpdate } from '../../../features/update';
import { useAppInfo } from '../../../hooks/useAppInfo';
import { Row, SettingsGroup, Toggle } from '../SettingsControls';

type DevSyncCommit = { hash: string; author: string; subject: string };
type DevSyncCheck = {
  ok: boolean;
  error?: string;
  dirty?: boolean;
  behind?: number;
  ahead?: number;
  canFastForward?: boolean;
  message?: string;
  commits?: DevSyncCommit[];
};

export function AdvancedSection({ part = 'advanced' }: { part?: 'advanced' | 'about' } = {}) {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const resetSettings = useStore((s) => s.resetSettings);
  const t = useT();

  const [devSyncOn, setDevSyncOn] = useState(false);
  const [devBusy, setDevBusy] = useState(false);
  const [devMsg, setDevMsg] = useState<string | null>(null);
  const [devCheck, setDevCheck] = useState<DevSyncCheck | null>(null);

  const [updBusy, setUpdBusy] = useState(false);
  const [updMsg, setUpdMsg] = useState<string | null>(null);
  const upd = useUpdate();
  const updPct = upd.status === 'downloading' ? (upd.percent ?? 0) : null;
  const appInfo = useAppInfo();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const info = await window.shell?.appInfo?.();
      const av = await window.shell?.devSyncAvailable?.();
      if (cancelled) return;
      setDevSyncOn(Boolean(av?.available) && info?.packaged === false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onDevCheck = useCallback(async () => {
    setDevBusy(true);
    setDevMsg(null);
    try {
      const r = (await window.shell?.devSyncCheck?.()) as DevSyncCheck;
      setDevCheck(r || null);
      setDevMsg(r?.error || r?.message || null);
    } finally {
      setDevBusy(false);
    }
  }, []);

  const onDevApply = useCallback(async () => {
    if (!devCheck?.canFastForward) return;
    const n = devCheck.behind || 0;
    const authorsList = [...new Set((devCheck.commits || []).map((c) => c.author))].join(', ');
    const authors = authorsList
      ? t('settings.advanced.devPullAuthors', { authors: authorsList })
      : '';
    const text = t('settings.advanced.devPullConfirm', { n, authors });
    if (!(await ask({ text, yes: t('settings.adblock.update') }))) return;
    setDevBusy(true);
    setDevMsg(null);
    try {
      const r = await window.shell?.devSyncApply?.();
      setDevMsg(r?.error || r?.message || null);
      if (!r?.ok) setDevBusy(false);
    } catch (err) {
      setDevMsg(String((err as Error)?.message || err));
      setDevBusy(false);
    }
  }, [devCheck, t]);

  const updText = {
    downloading: t('settings.advanced.updateDownloading'),
    downloaded: upd.flatpak ? t('update.readyFlatpak') : t('update.ready'),
    available: t('update.ask', { v: upd.version ?? '' }),
    'not-available': t('settings.advanced.updateNotAvailable'),
    error: t('settings.advanced.updateCheckFail'),
  }[upd.status];

  const runUpdate = useCallback(async () => {
    setUpdBusy(true);
    setUpdMsg(null);
    try {
      if (upd.status === 'downloaded') {
        const r = await window.shell?.updateInstall?.();
        if (!r?.ok) setUpdMsg(r?.error || t('settings.advanced.updateInstallFail'));
      } else if (upd.status === 'available') {
        await window.shell?.updateDownload?.();
      } else {
        const r = await window.shell?.updateCheck?.();
        if (!r?.ok) setUpdMsg(t('settings.advanced.updateCheckFail'));
      }
    } finally {
      setUpdBusy(false);
    }
  }, [t, upd.status]);

  return (
    <div className="settings-stack">
      {part === 'about' && (
        <div className="about-vio">
          <img className="about-vio-icon" src="./vio-256.png" alt="" width={96} height={96} />
          <div>
            <h2>{settings.appName?.trim() || 'Vio'}</h2>
            <p>{appInfo ? t('settings.advanced.versionLabel', { v: appInfo.appVersion }) : ' '}</p>
          </div>
          <button
            type="button"
            className={
              upd.status === 'available' || upd.status === 'downloaded' ? 'sbtn primary' : 'sbtn'
            }
            disabled={updBusy || updPct != null}
            onClick={() => void runUpdate()}
          >
            {upd.status === 'downloaded'
              ? upd.flatpak
                ? t('update.open')
                : t('settings.advanced.restartToInstall')
              : upd.status === 'available'
                ? t('update.yes')
                : t('settings.advanced.checkUpdatesBtn')}
          </button>
          {updPct != null && (
            <div
              className="about-vio-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(updPct)}
            >
              <i style={{ transform: `scaleX(${updPct / 100})` }} />
            </div>
          )}
          <p className="about-vio-status" aria-live="polite">
            {updMsg || updText || ' '}
          </p>
        </div>
      )}
      {part === 'about' && (
        <SettingsGroup title={t('news.title')}>
          <Toggle
            label={t('news.setting')}
            on={settings.newsAfterUpdate}
            onChange={(v) => patchSettings({ newsAfterUpdate: v })}
          />
          <Row label={t('news.this')}>
            <button type="button" className="sbtn" onClick={openNews}>
              {t('news.show')}
            </button>
          </Row>
        </SettingsGroup>
      )}
      {part === 'advanced' && (
        <SettingsGroup title={t('settings.advanced.devtools')}>
          <Toggle
            label={t('settings.advanced.allowInspect')}
            hint={t('settings.advanced.allowInspectHint')}
            on={settings.allowInspect}
            onChange={(v) => patchSettings({ allowInspect: v })}
          />
        </SettingsGroup>
      )}

      {part === 'advanced' && devSyncOn && (
        <SettingsGroup title={t('settings.advanced.devCollab')}>
          <Row label={t('settings.advanced.checkRemote')}>
            <button
              type="button"
              className="sbtn"
              disabled={devBusy}
              onClick={() => void onDevCheck()}
            >
              {t('settings.advanced.checkChanges')}
            </button>
          </Row>
          {devCheck?.commits && devCheck.commits.length > 0 && (
            <ul className="snote" style={{ margin: '0.5rem 0', paddingLeft: '1.2rem' }}>
              {devCheck.commits.map((c) => (
                <li key={c.hash}>
                  <code>{c.hash}</code> · {c.author} — {c.subject}
                </li>
              ))}
            </ul>
          )}
          <Row label={t('settings.advanced.downloadChanges')}>
            <button
              type="button"
              className="sbtn"
              disabled={devBusy || !devCheck?.canFastForward}
              onClick={() => void onDevApply()}
            >
              {t('settings.advanced.fetchChanges')}
            </button>
          </Row>
          {devMsg && <p className="snote">{devMsg}</p>}
        </SettingsGroup>
      )}

      {part === 'advanced' && (
        <SettingsGroup title={t('settings.advanced.reset')}>
          <Row label={t('settings.advanced.resetAllLabel')}>
            <button
              type="button"
              className="sbtn danger-text"
              onClick={async () => {
                const text = t('settings.advanced.resetAllConfirm');
                if (await ask({ text, yes: t('common.restore'), danger: true })) resetSettings();
              }}
            >
              {t('settings.advanced.resetAll')}
            </button>
          </Row>
        </SettingsGroup>
      )}
    </div>
  );
}
