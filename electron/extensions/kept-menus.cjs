'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');

// An extension with a worker makes its items of the right-click menu once, when it is installed, and the
// browser has to remember them. They were gone after the next start.
const SAVE_MS = 400;

function createKeptMenus({
  menus,
  file = path.join(app.getPath('userData'), 'extension-menus.json'),
}) {
  let kept = {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) kept = raw;
  } catch {}
  let timer = null;
  let written = JSON.stringify(kept);
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Some build the same menu anew with every tab.
      const text = JSON.stringify(kept);
      if (text === written) return;
      try {
        writeAtomicSync(file, text);
        written = text;
      } catch (err) {
        console.warn('[ext] menus', err && err.message);
      }
    }, SAVE_MS);
  };

  return {
    /** What the extension has in the menu now. */
    note(id) {
      const items = [...(menus.get(id)?.values() || [])];
      if (JSON.stringify(items) === JSON.stringify(kept[id] || [])) return;
      if (items.length) kept[id] = items;
      else delete kept[id];
      save();
    },
    /** Before its worker starts, which may change them. */
    restore(id) {
      const items = (Array.isArray(kept[id]) ? kept[id] : []).filter((i) => i && i.id != null);
      if (items.length && !menus.has(id)) menus.set(id, new Map(items.map((i) => [i.id, i])));
    },
    forget(id) {
      if (!kept[id]) return;
      delete kept[id];
      save();
    },
  };
}

/** Such an extension has no page that is there all the time and could make them again. */
const makesThemOnce = (manifest) =>
  manifest?.manifest_version === 3 || manifest?.background?.persistent === false;

module.exports = { createKeptMenus, makesThemOnce };
