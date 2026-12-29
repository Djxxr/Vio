import { useEffect, useState } from 'react';
import { useT } from '../../../i18n';
import {
  importFrom,
  installExtensions,
  profileName,
  type BrowserProfile,
} from '../../../lib/browserImport';
import { openPage } from '../../pages/nav';
import { Select } from '../../ui/Select';
import { CopySettings } from './CopySettings';
import { FieldRow, Row, SettingsGroup, Toggle } from '../SettingsControls';

export function ImportSection() {
  const t = useT();
  const [profiles, setProfiles] = useState<BrowserProfile[] | null>(null);
  const [id, setId] = useState('');
  const [bookmarks, setBookmarks] = useState(true);
  const [history, setHistory] = useState(true);
  const [extensions, setExtensions] = useState(true);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<string[]>([]);

  useEffect(() => {
    void window.shell?.browserImportList?.().then((list) => {
      setProfiles(list);
      setId(list[0]?.id ?? '');
    });
  }, []);

  const picked = profiles?.find((p) => p.id === id);
  const withExtensions = extensions && Boolean(picked?.extensions);

  const run = async () => {
    if (!picked) return;
    setResult([]);
    setBusy(t('import.reading', { browser: picked.browser }));
    try {
      const res = await importFrom(id, { bookmarks, history, extensions: withExtensions });
      if (!res.ok) {
        const key = res.code === 'busy' ? 'import.busy' : 'import.failed';
        setResult([t(key, { browser: picked.browser })]);
        return;
      }
      const lines = [];
      if (bookmarks) lines.push(t('import.bookmarksAdded', { n: res.added }));
      if (history) lines.push(t('import.historyAdded', { n: res.history ?? 0 }));
      setResult(lines);
      const list = res.extensions ?? [];
      if (!withExtensions) return;
      const done = await installExtensions(list, (name, i) =>
        setBusy(t('import.extension', { name, i: i + 1, n: list.length })),
      );
      setResult([
        ...lines,
        t('import.extensionsAdded', { n: done.installed }),
        ...(done.failed.length
          ? [t('import.extensionsFailed', { names: done.failed.join(', ') })]
          : []),
      ]);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="settings-stack">
      <SettingsGroup title={t('import.title')}>
        {profiles && !profiles.length ? (
          <p className="snote">{t('import.none')}</p>
        ) : (
          <>
            <FieldRow label={t('import.browser')}>
              <Select
                aria-label={t('import.browser')}
                value={id}
                onChange={setId}
                options={(profiles ?? []).map((p) => ({ value: p.id, label: profileName(p) }))}
              />
            </FieldRow>
            <Toggle
              label={t('import.bookmarks')}
              hint={t('import.bookmarksHint')}
              on={bookmarks}
              onChange={setBookmarks}
            />
            <Toggle
              label={t('import.history')}
              hint={t('import.historyHint')}
              on={history}
              onChange={setHistory}
            />
            {picked?.extensions ? (
              <Toggle
                label={t('import.extensions')}
                hint={t('import.extensionsHint')}
                on={extensions}
                onChange={setExtensions}
              />
            ) : null}
            <div className="import-run">
              <button
                type="button"
                className="sbtn primary"
                disabled={Boolean(busy) || !picked || !(bookmarks || history || withExtensions)}
                onClick={() => void run()}
              >
                {t('import.run')}
              </button>
              <p aria-live="polite">{busy || result.join(' ')}</p>
            </div>
          </>
        )}
      </SettingsGroup>

      <SettingsGroup title={t('import.files')}>
        <Row label={t('import.passwords')} desc={t('import.passwordsHint')}>
          <button type="button" className="sbtn" onClick={() => openPage('passwords')}>
            {t('import.openPasswords')}
          </button>
        </Row>
        <Row label={t('import.htmlFile')} desc={t('import.htmlFileHint')}>
          <button type="button" className="sbtn" onClick={() => openPage('bookmarks')}>
            {t('import.openBookmarks')}
          </button>
        </Row>
      </SettingsGroup>

      <CopySettings />
    </div>
  );
}
