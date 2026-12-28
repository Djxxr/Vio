import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useT } from '../../i18n';
import { useStore } from '../../store';
import { sectionTransition } from '../../lib/motionPresets';
import { SETTINGS_SEARCH_EVENT, takePendingSettingsSearch } from '../../lib/settingsJump';
import { useMotionOff } from '../../hooks/useMotionOff';
import { AboutDetails } from '../AboutPage';
import { PasswordsPanel } from '../passwords/PasswordsPanel';
import { ResourcesPanel } from '../metrics/ResourcesPanel';
import { LIBRARY, SETTINGS, pageForTab, type PageId } from '../pages/nav';
import { Page, PageSearch } from '../pages/PageParts';
import { SettingsGroup, SettingsSearchProvider } from './SettingsControls';
import { AdblockSection } from './sections/AdblockSection';
import { AdvancedSection } from './sections/AdvancedSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { GeneralSection } from './sections/GeneralSection';
import { HomeSection } from './sections/HomeSection';
import { PerformanceSection } from './sections/PerformanceSection';
import { PrivacySection } from './sections/PrivacySection';
import { SearchSection } from './sections/SearchSection';
import { ShortcutsSection } from './sections/ShortcutsSection';
import { SidebarSection } from './sections/SidebarSection';

type Category = {
  render: () => ReactNode;
  /** Rendered in search results (live panels are left out). */
  search?: () => ReactNode;
};

function Anchor({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="settings-anchor" data-settings-anchor={id}>
      {children}
    </div>
  );
}

export function SettingsPage() {
  const settingsTab = useStore((s) => s.settingsTab);
  const t = useT();
  const motionOff = useMotionOff();
  const sectionMotion = sectionTransition(motionOff);
  // The command palette can open Settings already filtered to one option.
  const [query, setQuery] = useState(() => takePendingSettingsSearch() ?? '');
  useEffect(() => {
    const on = (e: Event) => {
      takePendingSettingsSearch();
      setQuery(String((e as CustomEvent<string>).detail ?? ''));
    };
    window.addEventListener(SETTINGS_SEARCH_EVENT, on);
    return () => window.removeEventListener(SETTINGS_SEARCH_EVENT, on);
  }, []);
  const bodyRef = useRef<HTMLDivElement>(null);

  const categories = useMemo(
    (): Partial<Record<PageId, Category>> => ({
      passwords: { render: () => <PasswordsPanel />, search: () => null },
      general: { render: () => <GeneralSection part="general" /> },
      look: {
        render: () => (
          <AppearanceSection
            sidebar={
              <Anchor id="sidebar">
                <SidebarSection />
              </Anchor>
            }
          />
        ),
      },
      home: {
        render: () => (
          <>
            <HomeSection />
            <Anchor id="shortcuts">
              <ShortcutsSection />
            </Anchor>
          </>
        ),
      },
      search: {
        render: () => (
          <>
            <SearchSection part="search" />
            <GeneralSection part="search" />
          </>
        ),
      },
      tabs: {
        render: () => (
          <>
            <GeneralSection part="tabs" />
            <PerformanceSection part="tabs" />
          </>
        ),
      },
      'downloads-settings': { render: () => <GeneralSection part="downloads" /> },
      privacy: {
        render: () => (
          <>
            <PrivacySection />
            <SearchSection part="tor" />
          </>
        ),
      },
      adblock: { render: () => <AdblockSection /> },
      advanced: {
        render: () => (
          <>
            <Anchor id="performance">
              <PerformanceSection part="advanced" />
            </Anchor>
            <AdvancedSection part="advanced" />
            <Anchor id="resources">
              <div className="settings-stack">
                <SettingsGroup title={t('settings.nav.resources')}>
                  <ResourcesPanel active />
                </SettingsGroup>
              </div>
            </Anchor>
          </>
        ),
        search: () => (
          <>
            <PerformanceSection part="advanced" />
            <AdvancedSection part="advanced" />
          </>
        ),
      },
      about: {
        render: () => (
          <>
            <AdvancedSection part="about" />
            <AboutDetails />
          </>
        ),
        search: () => null,
      },
    }),
    [t],
  );

  const target = pageForTab(settingsTab);
  const current: PageId = categories[target.page] ? target.page : 'general';
  const entry = [...LIBRARY, ...SETTINGS].find((x) => x.id === current);
  const searching = query.trim().length > 0;

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [current, searching]);

  // Opened via an old tab id → scroll to the group the options moved to.
  useEffect(() => {
    if (!target.anchor || searching) return;
    const id = requestAnimationFrame(() => {
      bodyRef.current
        ?.querySelector(`[data-settings-anchor="${target.anchor}"]`)
        ?.scrollIntoView({ block: 'start', behavior: motionOff ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [target.anchor, searching, motionOff]);

  return (
    <Page
      className="settings-page"
      title={searching ? t('settings.searchTitle') : t(entry?.label ?? 'settings.brand')}
      tools={
        <PageSearch
          value={query}
          onChange={setQuery}
          placeholder={t('settings.searchPlaceholder')}
        />
      }
      bodyRef={bodyRef}
    >
      {searching ? (
        <SettingsSearchProvider query={query}>
          <div className="settings-search-results">
            {SETTINGS.map((c) => {
              const cat = categories[c.id];
              return cat ? (
                <section key={c.id} className="settings-search-cat">
                  <h2 className="settings-search-cat-title">{t(c.label)}</h2>
                  {(cat.search ?? cat.render)()}
                </section>
              ) : null;
            })}
          </div>
          <p className="settings-search-empty">{t('settings.searchEmpty')}</p>
        </SettingsSearchProvider>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={current}
            className="settings-section-fade"
            data-page={current}
            initial={sectionMotion.initial}
            animate={sectionMotion.animate}
            exit={sectionMotion.exit}
            transition={sectionMotion.transition}
          >
            {categories[current]?.render()}
          </motion.div>
        </AnimatePresence>
      )}
    </Page>
  );
}
