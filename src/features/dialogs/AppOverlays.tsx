import { Suspense, type Dispatch, type SetStateAction } from 'react';
import { Puzzle, TriangleAlert } from 'lucide-react';
import { FindBar } from '../../components/FindBar';
import { Switch } from '../../components/ui/Switch';
import type { CertWarn, ExtInstallAsk, HttpsWarn, PermAsk } from '../../hooks/useIpcEvents';
import { useT } from '../../i18n';
import { AnimatePresence } from 'motion/react';
import { PermissionPrompt } from './PermissionPrompt';
import { ScreenPicker } from './ScreenPicker';
import type { SaveOffer } from '../tabs';
import { SaveOfferBar } from '../passwords';
import { DefaultBrowserBar } from '../default-browser';
import { News } from '../news';
import { LoginPrompt } from './LoginPrompt';
import { UpdateBar } from '../update';
import { DrivenPageBar } from './DrivenPageBar';
import { GuardPrompt } from './GuardPrompt';
import { HidePicker } from '../hide/HidePicker';
import { useReader } from '../reader/state';
import { AboutDialog, ClearDataDialog, QrShareDialog, ReaderView } from './lazy';

export type AboutInfo = {
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
};

export type ChromeOverlaysProps = {
  findOpen: boolean;
  findQuery: string;
  findActive: number;
  findTotal: number;
  setFindQuery: Dispatch<SetStateAction<string>>;
  runFind: (q: string, backward?: boolean) => void;
  closeFind: () => void;
  htmlFullscreen: boolean;
  certWarn: CertWarn | null;
  setCertWarn: Dispatch<SetStateAction<CertWarn | null>>;
  certRemember: boolean;
  setCertRemember: Dispatch<SetStateAction<boolean>>;
  qrOpen: boolean;
  setQrOpen: Dispatch<SetStateAction<boolean>>;
  pageUrlForShare: string;
  clearDataOpen: boolean;
  setClearDataOpen: Dispatch<SetStateAction<boolean>>;
  aboutInfo: AboutInfo | null;
  setAboutInfo: Dispatch<SetStateAction<AboutInfo | null>>;
};

export function ChromeOverlays({
  findOpen,
  findQuery,
  findActive,
  findTotal,
  setFindQuery,
  runFind,
  closeFind,
  htmlFullscreen,
  certWarn,
  setCertWarn,
  certRemember,
  setCertRemember,
  qrOpen,
  setQrOpen,
  pageUrlForShare,
  clearDataOpen,
  setClearDataOpen,
  aboutInfo,
  setAboutInfo,
}: ChromeOverlaysProps) {
  const t = useT();
  const certHost = certWarn?.host || t('chrome.thisDomain');
  return (
    <>
      <AnimatePresence>
        {findOpen && (
          <FindBar
            query={findQuery}
            activeMatch={findActive}
            matchCount={findTotal}
            onQueryChange={(q) => {
              setFindQuery(q);
              runFind(q);
            }}
            onClose={closeFind}
            onNext={(backward) => runFind(findQuery, backward)}
          />
        )}
      </AnimatePresence>
      {certWarn && (
        <div className="cert-warn-overlay" role="alertdialog">
          <div className="cert-warn-card">
            <TriangleAlert size={28} strokeWidth={1.6} />
            <h2>{t('chrome.certWarnTitle')}</h2>
            <p>
              {t('chrome.certWarnBody', {
                error: certWarn.error || t('chrome.certErrorFallback'),
              })}
              {certWarn.tor ? t('chrome.certWarnTor') : ''}
            </p>
            {certWarn.issuer ? (
              <p className="muted">{t('chrome.certWarnIssuer', { issuer: certWarn.issuer })}</p>
            ) : null}
            <code className="cert-warn-url">{certWarn.url}</code>
            {!certWarn.tor ? (
              <label className="perm-remember">
                <Switch
                  on={certRemember}
                  onChange={setCertRemember}
                  aria-label={t('chrome.certWarnRememberAria', { host: certHost })}
                />
                {t('chrome.certWarnRemember', { host: certHost })}
              </label>
            ) : null}
            <div className="cert-warn-actions">
              <button
                type="button"
                className="sbtn ghost"
                onClick={() => {
                  void window.shell?.certificateRespond?.(certWarn.webContentsId, false, false);
                  setCertWarn(null);
                }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="sbtn danger-text"
                onClick={() => {
                  void window.shell?.certificateRespond?.(
                    certWarn.webContentsId,
                    true,
                    certRemember && !certWarn.tor,
                  );
                  setCertWarn(null);
                }}
              >
                {t('chrome.certWarnProceed')}
              </button>
            </div>
          </div>
        </div>
      )}
      {qrOpen && pageUrlForShare && (
        <Suspense fallback={null}>
          <QrShareDialog url={pageUrlForShare} onClose={() => setQrOpen(false)} />
        </Suspense>
      )}
      {clearDataOpen && (
        <Suspense fallback={null}>
          <ClearDataDialog onClose={() => setClearDataOpen(false)} />
        </Suspense>
      )}
      {aboutInfo && (
        <Suspense fallback={null}>
          <AboutDialog info={aboutInfo} onClose={() => setAboutInfo(null)} />
        </Suspense>
      )}
    </>
  );
}

export type CrashRestoreOfferProps = {
  crashOffer: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export function CrashRestoreOffer({ crashOffer, onAccept, onDecline }: CrashRestoreOfferProps) {
  const t = useT();
  if (!crashOffer) return null;
  return (
    <div className="session-crash-banner" role="alertdialog">
      <div className="session-crash-text">
        <strong>{t('dialogs.crashRestoreClosed')}</strong>
        <span> {t('dialogs.crashRestoreQuestion')}</span>
      </div>
      <div className="session-crash-actions">
        <button type="button" className="sbtn" onClick={onAccept}>
          {t('dialogs.crashRestoreYes')}
        </button>
        <button type="button" className="sbtn danger-text" onClick={onDecline}>
          {t('dialogs.crashRestoreNo')}
        </button>
      </div>
    </div>
  );
}

export type HttpsWarnOverlayProps = {
  httpsWarn: HttpsWarn | null;
  setHttpsWarn: Dispatch<SetStateAction<HttpsWarn | null>>;
  navigateActive: (url: string, query?: string, opts?: { typed?: boolean }) => void;
};

export function HttpsWarnOverlay({
  httpsWarn,
  setHttpsWarn,
  navigateActive,
}: HttpsWarnOverlayProps) {
  const t = useT();
  if (!httpsWarn) return null;
  return (
    <div className="https-warn-overlay" role="alertdialog" aria-label={t('dialogs.httpsWarnAria')}>
      <div className="https-warn-card">
        <TriangleAlert size={28} strokeWidth={1.6} />
        <h2>{t('dialogs.httpsWarnTitle')}</h2>
        <p>{t('dialogs.httpsWarnDesc')}</p>
        <code className="https-warn-url">{httpsWarn.httpUrl}</code>
        <div className="https-warn-actions">
          <button type="button" className="sbtn ghost" onClick={() => setHttpsWarn(null)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="sbtn"
            onClick={() => {
              const u = httpsWarn.httpUrl;
              setHttpsWarn(null);
              navigateActive(u);
            }}
          >
            {t('dialogs.httpsWarnProceed')}
          </button>
        </div>
      </div>
    </div>
  );
}

export type StageOverlaysProps = {
  /** The question about the tabs of last time is open: it goes first, at the same place. */
  crashOffer: boolean;
  permAsk: PermAsk | null;
  dismissPermAsk: (askId: string) => void;
  extInstallAsk: ExtInstallAsk | null;
  setExtInstallAsk: Dispatch<SetStateAction<ExtInstallAsk | null>>;
  saveOffer: SaveOffer | null;
  setSaveOffer: Dispatch<SetStateAction<SaveOffer | null>>;
  activeId: string;
  activeIsTor: boolean;
  activeWcId?: number;
  onReaderLink: (url: string, newTab: boolean) => void;
};

export function StageOverlays({
  crashOffer,
  permAsk,
  dismissPermAsk,
  extInstallAsk,
  setExtInstallAsk,
  saveOffer,
  setSaveOffer,
  activeId,
  activeIsTor,
  activeWcId,
  onReaderLink,
}: StageOverlaysProps) {
  const t = useT();
  const readerOpen = useReader((s) => Boolean(s.open[activeId]));
  return (
    <>
      {extInstallAsk && (
        <div className="perm-bar ext-install-bar" role="alertdialog">
          <Puzzle size={16} strokeWidth={1.75} aria-hidden />
          <span>
            {extInstallAsk.name
              ? t('dialogs.extInstallNamed', { name: extInstallAsk.name })
              : t('dialogs.extInstallUnnamed')}
          </span>
          <div className="pw-save-actions">
            <button
              type="button"
              className="sbtn primary"
              onClick={() => {
                void window.shell?.extensionsInstallRespond?.(extInstallAsk.askId, true);
                setExtInstallAsk(null);
              }}
            >
              {t('dialogs.extInstallConfirm')}
            </button>
            <button
              type="button"
              className="sbtn ghost"
              onClick={() => {
                void window.shell?.extensionsInstallRespond?.(extInstallAsk.askId, false);
                setExtInstallAsk(null);
              }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {readerOpen && (
        <Suspense fallback={null}>
          <ReaderView key={activeId} tabId={activeId} onOpen={onReaderLink} />
        </Suspense>
      )}
      <News />
      <LoginPrompt />
      <ScreenPicker />
      <DrivenPageBar webContentsId={activeWcId} />
      <GuardPrompt />
      <HidePicker />
      <PermissionPrompt ask={permAsk} onDone={dismissPermAsk} />
      {saveOffer && saveOffer.tabId === activeId && !activeIsTor ? (
        <SaveOfferBar key={saveOffer.token} offer={saveOffer} onDone={() => setSaveOffer(null)} />
      ) : (
        !crashOffer && (
          <>
            <UpdateBar />
            <DefaultBrowserBar />
          </>
        )
      )}
    </>
  );
}
