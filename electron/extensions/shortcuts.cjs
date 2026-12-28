'use strict';

const { isGuestChromeShortcut } = require('../windows/shortcuts-guest.cjs');

// Shortcuts of Vio that work only while its own window has the focus; the rest is in shortcuts-guest.cjs.
const VIO_ONLY = [
  'Ctrl+Shift+O',
  'Ctrl+Shift+B',
  'Ctrl+Comma',
  'Ctrl+B',
  'Ctrl+K',
  'Ctrl+Shift+P',
  'Ctrl+Shift+U',
];
// Editing text must work whatever an extension would like.
const EDITING = [
  'Ctrl+A',
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+X',
  'Ctrl+Y',
  'Ctrl+Z',
  'Ctrl+Shift+Z',
  'Ctrl+Shift+V',
];

const NAMED = {
  Comma: 'Comma',
  Period: 'Period',
  Space: 'Space',
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

function keyName(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  return NAMED[code] || null;
}

/** "Ctrl+Shift+Y" for a pressed key, null when it cannot be a shortcut. */
function fromInput(input) {
  const key = keyName(String(input.code || ''));
  if (!key) return null;
  const ctrl = Boolean(input.control ?? input.ctrl);
  const alt = Boolean(input.alt);
  if (!ctrl && !alt && !input.meta && !/^F\d/.test(key)) return null;
  // The right Alt of many keyboards types letters (ą, €) and arrives as Ctrl+Alt.
  if (ctrl && alt) return null;
  return [ctrl && 'Ctrl', alt && 'Alt', input.shift && 'Shift', input.meta && 'Meta', key]
    .filter(Boolean)
    .join('+');
}

function normalize(text) {
  const parts = String(text || '')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const key = parts.pop();
  if (!key) return '';
  const has = (name) => parts.some((p) => p.toLowerCase() === name);
  const mods = [
    (has('ctrl') || has('macctrl')) && 'Ctrl',
    has('alt') && 'Alt',
    has('shift') && 'Shift',
    (has('command') || has('meta')) && 'Meta',
  ];
  return [...mods.filter(Boolean), key.length === 1 ? key.toUpperCase() : key].join('+');
}

/** Whether Vio itself, or editing, needs this shortcut. */
function isTaken(shortcut) {
  if (VIO_ONLY.includes(shortcut) || EDITING.includes(shortcut)) return true;
  const parts = shortcut.split('+');
  const name = parts.at(-1);
  const key = { Left: 'ArrowLeft', Right: 'ArrowRight' }[name] || name;
  return isGuestChromeShortcut({
    key,
    code: key,
    ctrl: parts.includes('Ctrl'),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
    meta: parts.includes('Meta'),
  });
}

function suggested(command) {
  const keys = command?.suggested_key;
  if (typeof keys === 'string') return normalize(keys);
  return normalize(keys?.[process.platform === 'win32' ? 'windows' : 'linux'] || keys?.default);
}

/**
 * The commands of every extension with the shortcut each one has. What the user chose wins; a suggestion
 * is used only while nobody else has that shortcut.
 * @param {{ id: string, manifest: object, chosen?: Record<string, string> }[]} extensions
 */
function assign(extensions) {
  const used = new Set();
  const rows = extensions.flatMap(({ id, manifest, chosen }) =>
    Object.entries(manifest.commands || {}).map(([name, command]) => {
      const own = chosen?.[name];
      if (own) used.add(own);
      return {
        id,
        name,
        description: String(command?.description || ''),
        shortcut: own ?? null,
        wish: own === undefined ? suggested(command) : '',
      };
    }),
  );
  return rows.map(({ wish, ...row }) => {
    if (row.shortcut !== null) return row;
    const free = wish && !used.has(wish) && !isTaken(wish);
    if (free) used.add(wish);
    return { ...row, shortcut: free ? wish : '' };
  });
}

module.exports = { assign, fromInput, isTaken, normalize };
