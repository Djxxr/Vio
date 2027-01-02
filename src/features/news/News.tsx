import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useT } from '../../i18n';
import { getUiLocale } from '../../i18n/core';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';
import type { Release } from './notes';

const KEY = 'vio-news-seen';
const OPEN = 'vio-news-open';

/** The button in the settings, for anyone who closed the window too soon. */
export const openNews = () => window.dispatchEvent(new Event(OPEN));

/** What is new, once after every update, in the corner and without taking the keyboard. */
export function News() {
  const t = useT();
  const [found, setFound] = useState<Release[] | null>(null);
  const on = useStore((s) => s.settings.newsAfterUpdate !== false);
  const patchSettings = useStore((s) => s.patchSettings);

  useEffect(() => {
    if (getWindowMode() !== 'normal') return;
    let gone = false;
    // Someone who has just installed Vio has nothing to catch up on, however fast the welcome was closed.
    const welcome = useStore.getState().settings.onboardingDone === false;
    const show = async (asked: boolean) => {
      const version = (await window.shell?.appInfo?.())?.appVersion;
      if (!version || gone) return;
      const seen = localStorage.getItem(KEY) ?? '';
      if (!asked && seen === version) return;
      localStorage.setItem(KEY, version);
      if (!asked && (welcome || useStore.getState().settings.newsAfterUpdate === false)) return;
      const { releases } = await import('./notes');
      const list = releases(version, asked ? '' : seen, getUiLocale());
      if (!gone && list.length) setFound(list);
    };
    const timer = window.setTimeout(() => void show(false), 1500);
    const ask = () => void show(true);
    window.addEventListener(OPEN, ask);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      window.removeEventListener(OPEN, ask);
    };
  }, []);

  const close = () => setFound(null);
  return (
    <AnimatePresence>
      {found && (
        <motion.section
          className="news"
          aria-label={t('news.title')}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.22 }}
        >
          <header>
            <img src="./vio-256.png" alt="" width={44} height={44} />
            <div>
              <h2>{t('news.title')}</h2>
              <p>Vio {found[0].version}</p>
            </div>
            <button type="button" className="news-x" aria-label={t('common.close')} onClick={close}>
              <X size={16} strokeWidth={1.75} />
            </button>
          </header>
          <div className="news-list">
            {found.map((r, i) => (
              <div key={r.version}>
                {i > 0 && <h3>{r.version}</h3>}
                <ul>
                  {r.notes.map((n) => (
                    <li key={n.title + n.text}>
                      {n.title && <strong>{n.title}</strong>}
                      {n.text}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <footer>
            {on && (
              <button
                type="button"
                className="sbtn ghost"
                onClick={() => {
                  patchSettings({ newsAfterUpdate: false });
                  close();
                }}
              >
                {t('news.never')}
              </button>
            )}
            <button type="button" className="sbtn primary" onClick={close}>
              {t('news.ok')}
            </button>
          </footer>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
