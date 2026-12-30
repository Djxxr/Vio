'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PAGE_FILE = /\.(html?|xhtml|pdf|svg)$/i;

/**
 * What the system asked Vio to open: a link, a saved page (also as a path, from "Open with") or a new
 * window from the taskbar menu.
 */
function readLaunchArgs(argv, cwd = process.cwd()) {
  const args = Array.isArray(argv) ? argv.slice(1).map(String) : [];
  const out = { url: '', window: '' };
  if (args.includes('--private-window')) out.window = 'private';
  else if (args.includes('--new-window')) out.window = 'normal';
  for (const a of args) {
    if (/^https?:\/\//i.test(a)) out.url = a;
    else if (!a.startsWith('-') && PAGE_FILE.test(a.split(/[?#]/)[0])) {
      try {
        const file = /^file:/i.test(a) ? new URL(a) : pathToFileURL(path.resolve(cwd, a));
        if (fs.statSync(file).isFile()) out.url = file.href;
      } catch {}
    }
    if (out.url) break;
  }
  return out;
}

module.exports = { readLaunchArgs };
