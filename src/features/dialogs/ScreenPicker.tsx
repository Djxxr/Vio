import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppWindow, Monitor } from 'lucide-react';
import { useT } from '../../i18n';

type Source = { id: string; name: string; screen: boolean; picture: string; icon: string };
type Ask = { askId: string; origin: string; sources: Source[] };

/** Which window or screen a page may see. Asked each time and never remembered. */
export function ScreenPicker() {
  const t = useT();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [picked, setPicked] = useState('');
  const [audio, setAudio] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      window.shell?.onScreenAsk?.((msg) => {
        if (msg.cancel) {
          setAsk((cur) => (cur?.askId === msg.askId ? null : cur));
          return;
        }
        setPicked('');
        setAudio(false);
        setAsk(msg as Ask);
      }),
    [],
  );
  useEffect(() => ref.current?.focus(), [ask]);

  if (!ask) return null;
  const answer = (choice: { id: string; audio: boolean } | null) => {
    void window.shell?.screenRespond?.(ask.askId, choice);
    setAsk(null);
  };
  const group = (title: string, list: Source[]) =>
    list.length ? (
      <section>
        <h3>{title}</h3>
        <div className="screen-grid">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              className={picked === s.id ? 'on' : ''}
              aria-pressed={picked === s.id}
              onClick={() => setPicked(s.id)}
              onDoubleClick={() => answer({ id: s.id, audio })}
            >
              <span className="screen-shot">
                {s.picture ? (
                  <img src={s.picture} alt="" />
                ) : s.screen ? (
                  <Monitor size={28} strokeWidth={1.4} />
                ) : (
                  <AppWindow size={28} strokeWidth={1.4} />
                )}
              </span>
              <span className="screen-name">
                {s.icon ? <img src={s.icon} alt="" width={14} height={14} /> : null}
                <span>{s.name}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    ) : null;

  return createPortal(
    <div className="screen-back" onMouseDown={(e) => e.target === e.currentTarget && answer(null)}>
      <div
        ref={ref}
        tabIndex={-1}
        className="screen-pick"
        role="dialog"
        aria-modal
        aria-label={t('screenShare.title')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') answer(null);
        }}
      >
        <h2>{t('screenShare.title')}</h2>
        <p>{t('screenShare.text', { host: ask.origin.replace(/^https?:\/\//, '') })}</p>
        <div className="screen-list">
          {group(
            t('screenShare.screens'),
            ask.sources.filter((s) => s.screen),
          )}
          {group(
            t('screenShare.windows'),
            ask.sources.filter((s) => !s.screen),
          )}
        </div>
        <footer>
          {navigator.platform.startsWith('Win') ? (
            <label>
              <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} />
              {t('screenShare.sound')}
            </label>
          ) : null}
          <button type="button" className="sbtn ghost" onClick={() => answer(null)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="sbtn primary"
            disabled={!picked}
            onClick={() => answer({ id: picked, audio })}
          >
            {t('screenShare.share')}
          </button>
        </footer>
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}
