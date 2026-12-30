import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LayoutGrid } from 'lucide-react';
import { migrateHomeWidgets, normalizeHomeWidgets, useStore, type HomeWidget } from '../store';
import { homeBgCssUrl } from '../lib/homeBg';
import { WidgetStrip } from '../widgets/WidgetStrip';
import { useT } from '../i18n';

// Opened rarely, keep them out of the startup chunk; mounted on first open and kept mounted afterwards
// so their exit animations still run.
const PersonalizeSheet = lazy(() =>
  import('./personalize/PersonalizeSheet').then((m) => ({ default: m.PersonalizeSheet })),
);
const AddWidgetGallery = lazy(() =>
  import('../widgets/AddWidgetGallery').then((m) => ({ default: m.AddWidgetGallery })),
);

/** 30 seconds one way, at four steps a second. */
const DRIFT_STEPS = 120;
const STEPS_A_SECOND = 4;

export function HomeSearch({ onGo }: { onGo: (url: string, query?: string) => void }) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);

  const [customize, setCustomize] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const personalizeUsed = useRef(false);
  const galleryUsed = useRef(false);
  if (customize) personalizeUsed.current = true;
  if (galleryOpen) galleryUsed.current = true;

  const reduced =
    settings.perfReduceMotion ||
    !settings.uiMotion ||
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const drift = settings.bgStyle === 'soft' && !reduced && !settings.perfLowPowerClock;

  const widgets = useMemo(() => {
    if (Array.isArray(settings.homeWidgets) && settings.homeWidgets.length > 0) {
      return normalizeHomeWidgets(settings.homeWidgets);
    }
    return migrateHomeWidgets(settings);
  }, [settings]);

  const setWidgets = (next: HomeWidget[]) => {
    patchSettings({ homeWidgets: normalizeHomeWidgets(next) });
  };

  useEffect(() => {
    if (!customize && !editMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCustomize(false);
        setEditMode(false);
        setGalleryOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customize, editMode]);

  useEffect(() => {
    const app = document.querySelector('.app');
    if (!app) return;
    app.classList.toggle('home-drift', drift);
    if (!drift || !(app instanceof HTMLElement)) return () => app.classList.remove('home-drift');
    // The background is so soft that a step a second changes a pixel by two shades at most. Each step
    // paints the whole window, a CSS animation did it 60 times a second. It rests while Vio is in the
    // background and when nobody has touched the mouse or the keyboard for a minute.
    let turn = 0;
    let touched = Date.now();
    const touch = () => (touched = Date.now());
    window.addEventListener('pointermove', touch, { passive: true });
    window.addEventListener('keydown', touch);
    const move = () => {
      if (turn && (document.hidden || !document.hasFocus() || Date.now() - touched > 60_000))
        return;
      const at = (1 - Math.cos((Math.PI * turn) / DRIFT_STEPS)) / 2;
      turn += STEPS_A_SECOND;
      app.style.setProperty('--drift', at.toFixed(4));
    };
    move();
    const timer = window.setInterval(move, 1000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointermove', touch);
      window.removeEventListener('keydown', touch);
      app.classList.remove('home-drift');
      app.style.removeProperty('--drift');
    };
  }, [drift]);

  const bgFile = homeBgCssUrl(settings.homeBgImage);
  const bgVars: CSSProperties =
    settings.bgStyle === 'custom' && bgFile
      ? ({
          ['--home-bg-image' as string]: `url("${bgFile}")`,
          ['--home-bg-blur' as string]: `${settings.homeBgBlur}px`,
          ['--home-bg-dim' as string]: `${settings.homeBgDim}%`,
          ['--home-bg-fit' as string]: settings.homeBgFit,
          ['--home-bg-zoom' as string]: settings.homeBgZoom / 100,
        } as CSSProperties)
      : {};

  return (
    <div
      className={[
        'home',
        'home-ios',
        'home-widgets-root',
        `home-bg-${settings.bgStyle === 'custom' && !bgFile ? 'soft' : settings.bgStyle}`,
        `home-layout-${settings.homeLayout}`,
        drift ? 'home-drift' : '',
        `home-align-${settings.homeAlign}`,
        `home-density-${settings.homeDensity}`,
        settings.uiGlass ? 'home-glass' : '',
        customize ? 'is-customizing' : '',
        editMode ? 'is-editing-widgets' : '',
        settings.homeTextColor ? 'has-text-color' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          ...bgVars,
          ...(settings.homeTextColor ? { '--home-text': settings.homeTextColor } : {}),
          '--hw-radius': `22px`,
          '--hw-gap': `${settings.homeGridGap}px`,
        } as CSSProperties
      }
      data-hw-style={settings.homeWidgetStyle}
      onContextMenu={(e) => {
        const tEl = e.target as HTMLElement;
        if (
          tEl.closest(
            'input, textarea, button, a, .hw-card, .hw-frame, .home-fab, .hw-ios-edit-capsule',
          )
        )
          return;
        e.preventDefault();
        if (!settings.homeLayoutLock) setEditMode(true);
      }}
    >
      {settings.bgStyle === 'custom' && bgFile ? (
        <>
          <div className="home-bg-layer" aria-hidden />
          <div className="home-bg-dim" aria-hidden />
        </>
      ) : null}

      {!editMode && (
        <button
          type="button"
          className={`home-fab ${customize ? 'on' : ''}`}
          onClick={() => setCustomize(true)}
          title={t('home.customize')}
          aria-label={t('home.customize')}
          aria-expanded={customize}
        >
          <LayoutGrid size={15} strokeWidth={1.75} />
        </button>
      )}

      {editMode && !settings.homeLayoutLock && widgets.length === 0 && (
        <div className="hw-empty-cta">
          <p>{t('home.personalize.widgetsEmpty')}</p>
          <button type="button" className="hw-empty-cta-btn" onClick={() => setGalleryOpen(true)}>
            {t('home.personalize.addFirstWidget')}
          </button>
        </div>
      )}

      {personalizeUsed.current && (
        <Suspense fallback={null}>
          <PersonalizeSheet
            open={customize}
            onClose={() => setCustomize(false)}
            onEditOnPage={() => {
              setCustomize(false);
              setEditMode(true);
            }}
            reduced={reduced}
          />
        </Suspense>
      )}

      <div className="home-widgets-band">
        <WidgetStrip
          widgets={widgets}
          onChange={setWidgets}
          editMode={editMode && !settings.homeLayoutLock}
          onGo={onGo}
          reduced={reduced}
          widgetStyle={settings.homeWidgetStyle}
          radius={22}
          locked={settings.homeLayoutLock}
          onExitEdit={() => setEditMode(false)}
          onOpenGallery={() => setGalleryOpen(true)}
        />
      </div>

      {galleryUsed.current && (
        <Suspense fallback={null}>
          <AddWidgetGallery
            open={galleryOpen}
            onClose={() => setGalleryOpen(false)}
            widgets={widgets}
            onAdd={(w) => setWidgets([...widgets, w])}
            reduced={reduced}
          />
        </Suspense>
      )}
    </div>
  );
}
