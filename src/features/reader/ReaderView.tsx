import {
  createElement,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { ALargeSmall, MoveHorizontal, Pause, Play, Square, X } from 'lucide-react';
import { useT } from '../../i18n';
import { isLightChromeTheme } from '../../lib/page-scrollbars';
import { useStore, type ReaderLook } from '../../store';
import { closeReader, keepScroll, useReader, type ReaderNode } from './state';
import { useReadAloud } from './useReadAloud';
import '../../styles/reader.css';

const WORDS_A_MINUTE = 220;
const SIZES = [15, 17, 19, 21, 24, 28, 32];
const RATES = [0.75, 1, 1.25, 1.5, 2];
const WIDTHS = ['narrow', 'normal', 'wide'] as const;
const PAPERS = ['light', 'sepia', 'dark'] as const;
/** The tree comes from a page. Only these become elements, and only with the attributes named below. */
const TAGS = new Set(
  'p h1 h2 h3 h4 h5 h6 ul ol li blockquote pre code em strong b i u s del ins sub sup a img figure figcaption br hr table caption thead tbody tfoot tr td th dl dt dd small mark abbr time q kbd samp var cite div'.split(
    ' ',
  ),
);

function Picture({
  webContentsId,
  src,
  alt,
  width,
  height,
}: {
  webContentsId: number;
  src: string;
  alt: string;
  width?: number;
  height?: number;
}) {
  const [url, setUrl] = useState('');
  const [gone, setGone] = useState(false);
  const box = useRef<HTMLImageElement>(null);

  useEffect(() => {
    let made = '';
    let left = false;
    const load = async () => {
      const got = await window.shell?.readerImage?.(webContentsId, src);
      if (left) return;
      if (!got) return setGone(true);
      made = URL.createObjectURL(new Blob([got.bytes], { type: got.type }));
      setUrl(made);
    };
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        void load();
      },
      { rootMargin: '1200px' },
    );
    if (box.current) seen.observe(box.current);
    return () => {
      left = true;
      seen.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [webContentsId, src]);

  // Dots for counting and spacing are not pictures to look at.
  if (gone || (width && height && width < 24 && height < 24)) return null;
  return (
    <img
      ref={box}
      src={url || undefined}
      alt={alt}
      width={width}
      height={height}
      onError={() => url && setGone(true)}
    />
  );
}

const textOf = (node: ReaderNode): string =>
  (typeof node === 'string' ? node : (node.c || []).map(textOf).join(''))
    .replace(/\s+/g, ' ')
    .trim();

const Body = memo(function Body({
  nodes,
  webContentsId,
  title,
}: {
  nodes: ReaderNode[];
  webContentsId: number;
  title: string;
}) {
  const draw = (node: ReaderNode, key: number): ReactNode => {
    if (typeof node === 'string') return node;
    if (!TAGS.has(node.t)) return null;
    if (node.t === 'img')
      return node.src ? (
        <Picture
          key={key}
          webContentsId={webContentsId}
          src={node.src}
          alt={node.alt || ''}
          width={node.width}
          height={node.height}
        />
      ) : null;
    // The title is already above the text.
    if (/^h[12]$/.test(node.t) && textOf(node) === title) return null;
    const tag = node.t === 'h1' ? 'h2' : node.t;
    const props: Record<string, unknown> = { key };
    if (node.t === 'a' && /^https?:/i.test(node.href || '')) props.href = node.href;
    if (node.colspan) props.colSpan = node.colspan;
    if (node.rowspan) props.rowSpan = node.rowspan;
    if (tag === 'br' || tag === 'hr') return createElement(tag, props);
    return createElement(tag, props, ...(node.c || []).map(draw));
  };
  return <>{nodes.map(draw)}</>;
});

export function ReaderView({
  tabId,
  onOpen,
}: {
  tabId: string;
  onOpen: (url: string, newTab: boolean) => void;
}) {
  const t = useT();
  const article = useReader((s) => s.open[tabId]);
  const saved = useStore((s) => s.settings.reader);
  const theme = useStore((s) => s.settings.theme);
  const patchSettings = useStore((s) => s.patchSettings);
  const scroller = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLElement>(null);
  const look = { ...saved, paper: saved.paper ?? (isLightChromeTheme(theme) ? 'light' : 'dark') };
  const change = (part: Partial<ReaderLook>) =>
    patchSettings({ reader: { ...useStore.getState().settings.reader, ...part } });
  const lang = article?.lang || document.documentElement.lang;
  const voice = useReadAloud(text, lang, look.rate);
  const url = article?.url;

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!url || !box) return;
    box.scrollTop = useReader.getState().open[tabId]?.scroll ?? 0;
    box.focus({ preventScroll: true });
    return () => keepScroll(tabId, box.scrollTop);
  }, [tabId, url]);

  useEffect(() => {
    if (!url) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], dialog[open], .cmdk-panel')) return;
      e.preventDefault();
      e.stopPropagation();
      closeReader(tabId);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tabId, url]);

  const minutes = useMemo(
    () => Math.max(1, Math.round((article?.words ?? 0) / WORDS_A_MINUTE)),
    [article?.words],
  );
  if (!article) return null;

  const onLink = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest('a');
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute('href');
    if (href) onOpen(href, e.ctrlKey || e.metaKey || e.button === 1);
  };
  const at = SIZES.indexOf(look.size);
  const size = (step: number) =>
    change({ size: SIZES[Math.min(SIZES.length - 1, Math.max(0, (at < 0 ? 2 : at) + step))] });
  const nextOf = <T,>(all: readonly T[], now: T) => all[(all.indexOf(now) + 1) % all.length];

  return (
    <section
      className={`reader is-${look.paper} is-${look.width} is-${look.font}`}
      aria-label={t('reader.title')}
    >
      <div className="reader-bar">
        <button
          type="button"
          onClick={voice.toggle}
          title={t(voice.state === 'playing' ? 'reader.pause' : 'reader.listen')}
          aria-label={t(voice.state === 'playing' ? 'reader.pause' : 'reader.listen')}
        >
          {voice.state === 'playing' ? <Pause size={16} /> : <Play size={16} />}
          {voice.state === 'off' && <span>{t('reader.listen')}</span>}
        </button>
        {(voice.state === 'playing' || voice.state === 'paused') && (
          <>
            <button
              type="button"
              onClick={voice.stop}
              title={t('reader.stop')}
              aria-label={t('reader.stop')}
            >
              <Square size={14} />
            </button>
            <button
              type="button"
              onClick={() => change({ rate: nextOf(RATES, look.rate) })}
              title={t('reader.speed')}
              aria-label={`${t('reader.speed')}: ${look.rate}×`}
            >
              {look.rate}×
            </button>
          </>
        )}
        <span className="reader-bar-gap" />
        <button
          type="button"
          className="reader-smaller"
          disabled={at === 0}
          onClick={() => size(-1)}
          title={t('reader.smaller')}
          aria-label={t('reader.smaller')}
        >
          A
        </button>
        <button
          type="button"
          className="reader-bigger"
          disabled={at === SIZES.length - 1}
          onClick={() => size(1)}
          title={t('reader.bigger')}
          aria-label={t('reader.bigger')}
        >
          A
        </button>
        <button
          type="button"
          onClick={() => change({ font: look.font === 'serif' ? 'sans' : 'serif' })}
          title={t('reader.font')}
          aria-label={t('reader.font')}
        >
          <ALargeSmall size={17} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => change({ width: nextOf(WIDTHS, look.width) })}
          title={t('reader.width')}
          aria-label={t('reader.width')}
        >
          <MoveHorizontal size={16} strokeWidth={1.75} />
        </button>
        <span className="reader-papers" role="group" aria-label={t('reader.paper')}>
          {PAPERS.map((paper) => (
            <button
              key={paper}
              type="button"
              className={`reader-paper is-${paper}`}
              aria-pressed={look.paper === paper}
              title={t(`reader.papers.${paper}`)}
              aria-label={t(`reader.papers.${paper}`)}
              onClick={() => change({ paper })}
            />
          ))}
        </span>
        <button
          type="button"
          onClick={() => closeReader(tabId)}
          title={t('reader.close')}
          aria-label={t('reader.close')}
        >
          <X size={17} strokeWidth={1.75} />
        </button>
      </div>
      <div className="reader-scroll" ref={scroller} tabIndex={-1}>
        <article
          ref={text}
          lang={article.lang || undefined}
          style={{ fontSize: look.size }}
          onClick={onLink}
          onAuxClick={onLink}
        >
          {voice.state === 'no-voice' && (
            <p className="reader-note" role="status">
              {t('reader.noVoice')}
            </p>
          )}
          <header>
            <span className="reader-site">
              {article.site}
              {article.byline ? `, ${article.byline}` : ''}
            </span>
            <h1>{article.title}</h1>
            <span className="reader-time">{t('reader.minutes', { n: minutes })}</span>
          </header>
          <Body nodes={article.body} webContentsId={article.webContentsId} title={article.title} />
        </article>
      </div>
    </section>
  );
}
