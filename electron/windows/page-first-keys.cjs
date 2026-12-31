'use strict';

// Ctrl+S, Ctrl+F and the like belong to the page first: an editor saves the text, a document opens its own
// search. Vio gets them when the page did not want them. That is how a menu shortcut works in Electron:
// it is looked at after the page. The menu itself is never shown.

const { Menu, webContents } = require('electron');

const KEYS = [
  ['D'],
  ['F'],
  ['H'],
  ['J'],
  ['K'],
  ['P'],
  ['S'],
  ['U'],
  [','],
  ['B', 'Shift'],
  ['I', 'Shift'],
  ['O', 'Shift'],
  ['X', 'Shift'],
  ['Delete', 'Shift'],
];
/** Without Ctrl. */
const ALONE = ['F9'];

const wired = new WeakMap();

function isPageFirst(input) {
  if (ALONE.includes(input.key)) return !(input.ctrl || input.meta || input.alt || input.shift);
  if (!(input.ctrl || input.meta) || input.alt) return false;
  const key = String(input.key).toLowerCase();
  return KEYS.some(([k, shift]) => k.toLowerCase() === key && Boolean(shift) === input.shift);
}

/** `run` gets the shortcut when the page left it. */
function attach(wc, run) {
  wired.set(wc, run);
}

function pressed(key, shift, ctrl = true) {
  const wc = webContents.getFocusedWebContents();
  wired.get(wc)?.({ key, code: key, ctrl, shift, alt: false, meta: false, left: true });
}

function install() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'File', submenu: [{ role: 'close' }] },
      { role: 'editMenu' },
      {
        label: 'Page',
        submenu: [
          ...KEYS.map(([key, shift]) => ({
            label: key,
            accelerator: ['CommandOrControl', shift, key].filter(Boolean).join('+'),
            click: () => pressed(key, Boolean(shift)),
          })),
          ...ALONE.map((key) => ({
            label: key,
            accelerator: key,
            click: () => pressed(key, false, false),
          })),
        ],
      },
    ]),
  );
}

module.exports = { install, attach, isPageFirst };
