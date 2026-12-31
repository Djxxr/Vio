import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Globe, Laptop, RefreshCw, Search } from 'lucide-react';
import { useT } from '../i18n';

export type TorStatusInfo = {
  ok?: boolean;
  active?: boolean;
  isTor?: boolean;
  partition?: string | null;
  exitIp?: string | null;
  exitCountry?: string | null;
  proxyUrl?: string;
  error?: string | null;
  dnsNote?: string;
  embeddedTorNote?: string;
  embedded?: boolean;
  lastCheck?: number | null;
};

type CircuitHop = { fingerprint: string; nickname: string | null };
type Circuit = { id: string; status: string; path: CircuitHop[] };

export function TorLanding({
  info,
  busy,
  error,
  progress,
  onStartBrowse,
  onRefresh,
  onRetry,
  onDismissDisclaimer,
  showDisclaimer,
}: {
  info: TorStatusInfo | null;
  busy?: boolean;
  error?: string | null;
  progress?: string | null;
  onStartBrowse: (url: string) => void;
  onRefresh: () => void;
  onRetry: () => void;
  onDismissDisclaimer: () => void;
  showDisclaimer: boolean;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const [circuits, setCircuits] = useState<Circuit[]>([]);
  const [circuitNote, setCircuitNote] = useState<string | null>(null);

  useEffect(() => {
    if (!info?.active) {
      setCircuits([]);
      return;
    }
    let cancelled = false;
    void window.shell?.torCircuit?.().then((r) => {
      if (cancelled) return;
      if (r?.circuits) setCircuits(r.circuits.slice(0, 3));
      if (r?.limitation) setCircuitNote(r.limitation);
    });
    return () => {
      cancelled = true;
    };
  }, [info?.active, info?.exitIp, info?.lastCheck]);

  const bootMatch = progress?.match(/(\d+)\s*%/);
  const bootPct = bootMatch ? Number(bootMatch[1]) : null;
  const failed = error || info?.error;
  const on = Boolean(info?.active) && !busy && !failed;

  // An external Tor does not tell its relays, but there are always three.
  const relays = circuits[0]?.path ?? [];
  const stops = [
    { role: t('tor.hopGuard'), relay: relays[0] },
    { role: t('tor.hopMiddle'), relay: relays.length > 2 ? relays[1] : undefined },
    { role: t('tor.hopExit'), relay: relays.length > 1 ? relays[relays.length - 1] : undefined },
  ];

  return (
    <div className="tor-landing">
      <div className="tor-landing-inner">
        <header className="tor-head">
          <h1>{failed ? t('tor.titleFailed') : on ? t('tor.titleOn') : t('tor.titleStarting')}</h1>
          <p>{on ? t('tor.leadOn') : t('tor.leadStarting')}</p>
        </header>

        {failed && (
          <div className="tor-error" role="alert">
            <span>{failed}</span>
            <button type="button" disabled={busy} onClick={onRetry}>
              {t('tor.retry')}
            </button>
          </div>
        )}

        {progress && (
          <div className="tor-boot" role="status">
            <div className="tor-boot-msg">{progress}</div>
            {bootPct != null && (
              <div className="tor-boot-bar" aria-valuenow={bootPct}>
                <i style={{ width: `${bootPct}%` }} />
              </div>
            )}
          </div>
        )}

        <form
          className="tor-search"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = q.trim();
            if (!raw || !on) return;
            if (/^https?:\/\//i.test(raw) || raw.endsWith('.onion')) {
              const url = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
              onStartBrowse(url);
              return;
            }
            onStartBrowse(`https://duckduckgo.com/?q=${encodeURIComponent(raw)}`);
          }}
        >
          <Search size={18} strokeWidth={1.75} aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('tor.searchPlaceholder')}
            aria-label={t('tor.searchPlaceholder')}
            spellCheck={false}
            autoFocus
          />
          <button type="submit" disabled={!on || !q.trim()} title={t('tor.go')}>
            <ArrowRight size={18} strokeWidth={1.75} />
          </button>
        </form>

        <section className={`tor-route ${on ? 'is-on' : ''}`} aria-label={t('tor.circuit')}>
          <ol>
            <li>
              <span className="tor-stop is-end">
                <Laptop size={17} strokeWidth={1.75} aria-hidden />
              </span>
              <strong>{t('tor.you')}</strong>
            </li>
            {stops.map((stop) => (
              <li key={stop.role}>
                <span className="tor-stop" />
                <strong>{stop.role}</strong>
                {stop.relay && (
                  <em title={stop.relay.fingerprint}>
                    {stop.relay.nickname || stop.relay.fingerprint.slice(0, 8)}
                  </em>
                )}
              </li>
            ))}
            <li>
              <span className="tor-stop is-end">
                <Globe size={17} strokeWidth={1.75} aria-hidden />
              </span>
              <strong>{t('tor.site')}</strong>
            </li>
          </ol>
          <div className="tor-seen">
            <p>
              {info?.exitIp ? (
                <>
                  {t('tor.sitesSee')} <strong>{info.exitIp}</strong>
                  {info.exitCountry ? ` (${info.exitCountry})` : ''}
                </>
              ) : (
                t('tor.sitesSeeNothing')
              )}
            </p>
            <button type="button" onClick={onRefresh} disabled={busy} title={t('tor.refresh')}>
              <RefreshCw size={15} strokeWidth={1.75} />
            </button>
          </div>
        </section>

        <details className="tor-limits" open={showDisclaimer}>
          <summary>
            {t('tor.limits')}
            <ChevronDown size={15} strokeWidth={1.75} aria-hidden />
          </summary>
          <p>{t('tor.disclaimer1')}</p>
          <p>
            <strong>{t('tor.notTorBrowser')}</strong> {t('tor.disclaimer2')}
          </p>
          <p>{t('tor.fineprint')}</p>
          {circuitNote && <p>{circuitNote}</p>}
          <div className="tor-limits-foot">
            <button
              type="button"
              disabled={!on}
              onClick={() => onStartBrowse('https://check.torproject.org/')}
            >
              {t('tor.check')}
            </button>
            {showDisclaimer && (
              <button type="button" className="is-main" onClick={onDismissDisclaimer}>
                {t('tor.understand')}
              </button>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
