import type { CSSProperties, ReactNode } from 'react';
import { Check, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { ACCENT_SWATCHES, THEMES, useStore, type BgStyle, type ThemeId } from '../../store';
import { homeBgCssUrl } from '../../lib/homeBg';
import { textOn } from '../../lib/color';
import { ColorPicker, Segmented, Slider } from '../ui';
import { useT } from '../../i18n';

const THEME_ORDER: ThemeId[] = [
  'paper',
  'black',
  'midnight',
  'graphite',
  'slate',
  'ocean',
  'forest',
  'ember',
  'violet',
];

const BACKGROUNDS: { id: Exclude<BgStyle, 'custom'>; key: string }[] = [
  { id: 'solid', key: 'look.bgSolid' },
  { id: 'panel', key: 'look.bgPanel' },
  { id: 'soft', key: 'look.bgSoft' },
  { id: 'mesh', key: 'look.bgMesh' },
  { id: 'vignette', key: 'look.bgVignette' },
];

type Mode = 'light' | 'dark' | 'system';

const accentFor = (on: boolean, id: ThemeId) => (on ? { accent: THEMES[id].accent } : {});

/** A tiny window in the colors it is given: theme tiles and background tiles look like the result. */
function MiniWindow({ bg, style }: { bg: string; style?: CSSProperties }) {
  return (
    <span className={`look-mini look-bg bg-${bg}`} style={style} aria-hidden>
      <i className="look-mini-bar" />
      <i className="look-mini-search" />
    </span>
  );
}

function Tile({
  on,
  label,
  mark,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  mark?: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      className={`look-tile${on ? ' on' : ''}`}
      onClick={onClick}
    >
      <span className="look-tile-pic">
        {children}
        {on ? (
          <b className="look-tile-mark">{mark ?? <Check size={11} strokeWidth={3} />}</b>
        ) : null}
      </span>
      <span className="look-tile-name">{label}</span>
    </button>
  );
}

export function ModePicker() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const mode: Mode = settings.themeFollowSystem
    ? 'system'
    : settings.theme === 'paper'
      ? 'light'
      : 'dark';
  return (
    <Segmented
      value={mode}
      aria-label={t('look.mode')}
      options={[
        { id: 'light', label: t('look.modeLight') },
        { id: 'dark', label: t('look.modeDark') },
        { id: 'system', label: t('look.modeSystem') },
      ]}
      onChange={(m) => {
        if (m === 'system') return patchSettings({ themeFollowSystem: true });
        const id = m === 'light' ? 'paper' : settings.themeDarkPick || 'midnight';
        patchSettings({ theme: id, ...accentFor(settings.useThemeAccent, id) });
      }}
    />
  );
}

export function ThemePicker() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const system = settings.themeFollowSystem;
  const bg = settings.bgStyle === 'custom' ? 'solid' : settings.bgStyle;

  const pick = (id: ThemeId) => {
    // With the system: the light theme is for the day, and the choice here is for the night.
    if (system) {
      if (id !== 'paper') patchSettings({ themeDarkPick: id });
      return;
    }
    patchSettings({ theme: id, ...accentFor(settings.useThemeAccent, id) });
  };

  return (
    <div className="look-tiles" role="radiogroup" aria-label={t('look.theme')}>
      {THEME_ORDER.map((id) => {
        const th = THEMES[id];
        const night = system && settings.themeDarkPick === id;
        const day = system && id === 'paper';
        const accent = settings.useThemeAccent ? th.accent : settings.accent;
        return (
          <Tile
            key={id}
            label={th.label}
            on={system ? night || day : settings.theme === id}
            mark={
              day ? (
                <Sun size={11} strokeWidth={2.5} />
              ) : night ? (
                <Moon size={11} strokeWidth={2.5} />
              ) : undefined
            }
            onClick={() => pick(id)}
          >
            <MiniWindow
              bg={bg}
              style={
                {
                  '--bg': th.bg,
                  '--bg-elev': th.elev,
                  '--fg': th.fg,
                  '--accent': accent,
                } as CSSProperties
              }
            />
          </Tile>
        );
      })}
    </div>
  );
}

export function BackgroundPicker() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const image = homeBgCssUrl(settings.homeBgImage);
  const imageOn = settings.bgStyle === 'custom' && !!image;

  const pickImage = async () => {
    const res = await window.shell?.homeBgPick?.();
    if (!res?.ok || !res.path) return;
    patchSettings({
      bgStyle: 'custom',
      homeBgImage: res.path,
      homeBgBlur: 0,
      homeBgDim: 20,
      homeBgZoom: 100,
    });
  };
  const removeImage = async () => {
    await window.shell?.homeBgClear?.();
    patchSettings({ bgStyle: 'soft', homeBgImage: null });
  };

  return (
    <>
      <div className="look-tiles" role="radiogroup" aria-label={t('look.background')}>
        {BACKGROUNDS.map((b) => (
          <Tile
            key={b.id}
            label={t(b.key)}
            on={settings.bgStyle === b.id}
            onClick={() => patchSettings({ bgStyle: b.id })}
          >
            <MiniWindow bg={b.id} />
          </Tile>
        ))}
        <Tile
          label={t('look.bgImage')}
          on={imageOn}
          onClick={() => (image ? patchSettings({ bgStyle: 'custom' }) : void pickImage())}
        >
          <span
            className="look-mini look-mini-image"
            style={image ? { backgroundImage: `url("${image}")` } : undefined}
          >
            {image ? null : <Plus size={18} strokeWidth={1.75} />}
          </span>
        </Tile>
      </div>
      {imageOn ? (
        <div className="look-image">
          <div className="look-slider">
            <span>{t('look.fit')}</span>
            <Segmented
              value={settings.homeBgFit}
              aria-label={t('look.fit')}
              options={[
                { id: 'cover', label: t('look.fitCover') },
                { id: 'contain', label: t('look.fitContain') },
              ]}
              onChange={(v) => patchSettings({ homeBgFit: v as 'cover' | 'contain' })}
            />
          </div>
          <div className="look-slider">
            <span>{t('look.zoom')}</span>
            <Slider
              value={settings.homeBgZoom}
              min={25}
              max={300}
              onChange={(homeBgZoom) => patchSettings({ homeBgZoom })}
              aria-label={t('look.zoom')}
            />
          </div>
          <div className="look-slider">
            <span>{t('look.blur')}</span>
            <Slider
              value={settings.homeBgBlur}
              min={0}
              max={40}
              onChange={(homeBgBlur) => patchSettings({ homeBgBlur })}
              aria-label={t('look.blur')}
            />
          </div>
          <div className="look-slider">
            <span>{t('look.dim')}</span>
            <Slider
              value={settings.homeBgDim}
              min={0}
              max={80}
              onChange={(homeBgDim) => patchSettings({ homeBgDim })}
              aria-label={t('look.dim')}
            />
          </div>
          <div className="look-image-actions">
            <button type="button" className="look-btn" onClick={() => void pickImage()}>
              {t('look.changeImage')}
            </button>
            <button type="button" className="look-btn" onClick={() => void removeImage()}>
              <Trash2 size={14} strokeWidth={1.75} />
              {t('look.removeImage')}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Swatch({
  color,
  on,
  label,
  onClick,
}: {
  color: string;
  on: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={label}
      title={label}
      className={`look-swatch${on ? ' on' : ''}`}
      style={{ '--sw': color, color: textOn(color) } as CSSProperties}
      onClick={onClick}
    >
      {on ? <Check size={13} strokeWidth={3} /> : null}
    </button>
  );
}

export function AccentPicker() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const own = THEMES[settings.theme].accent;
  return (
    <div className="look-swatches" role="radiogroup" aria-label={t('look.accent')}>
      <Swatch
        color={own}
        on={settings.useThemeAccent}
        label={t('look.accentFromTheme')}
        onClick={() => patchSettings({ useThemeAccent: true, accent: own })}
      />
      <i className="look-swatches-gap" aria-hidden />
      {ACCENT_SWATCHES.map((s) => (
        <Swatch
          key={s.id}
          color={s.value}
          on={!settings.useThemeAccent && settings.accent === s.value}
          label={t('look.accentSwatch', { id: s.id })}
          onClick={() => patchSettings({ useThemeAccent: false, accent: s.value })}
        />
      ))}
      <ColorPicker
        value={settings.accent}
        empty={settings.useThemeAccent || ACCENT_SWATCHES.some((s) => s.value === settings.accent)}
        onChange={(accent) => patchSettings({ useThemeAccent: false, accent })}
        aria-label={t('look.accentCustom')}
      />
    </div>
  );
}

const TEXT_COLORS = ['#ffffff', '#1c1c1e', ...ACCENT_SWATCHES.slice(0, 6).map((s) => s.value)];

/** The clock, the date and the names of shortcuts on the start page. */
export function TextColorPicker() {
  const t = useT();
  const color = useStore((s) => s.settings.homeTextColor);
  const own = useStore((s) => THEMES[s.settings.theme].fg);
  const patchSettings = useStore((s) => s.patchSettings);
  return (
    <div className="look-swatches" role="radiogroup" aria-label={t('look.textColor')}>
      <Swatch
        color={own}
        on={!color}
        label={t('look.accentFromTheme')}
        onClick={() => patchSettings({ homeTextColor: '' })}
      />
      <i className="look-swatches-gap" aria-hidden />
      {TEXT_COLORS.map((value, i) => (
        <Swatch
          key={value}
          color={value}
          on={color === value}
          label={t('look.accentSwatch', { id: i + 1 })}
          onClick={() => patchSettings({ homeTextColor: value })}
        />
      ))}
      <ColorPicker
        value={color || own}
        empty={!color || TEXT_COLORS.includes(color)}
        onChange={(homeTextColor) => patchSettings({ homeTextColor })}
        aria-label={t('look.accentCustom')}
      />
    </div>
  );
}
