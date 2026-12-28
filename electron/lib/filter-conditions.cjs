'use strict';

const { evaluatePreprocessor } = require('@ghostery/adblocker');

/**
 * What Vio is, in the terms of uBlock Origin's `!#if` directives. Same answers as uBlock
 * Origin in Chrome, whose lists and scriptlets are used here. Anything not named is false
 * (env_firefox, env_mv3, cap_html_filtering, ext_ubol, adguard…).
 */
const ENV = new Map([
  ['ext_ublock', true],
  ['env_chromium', true],
  ['cap_user_stylesheet', true],
]);

/**
 * Drop the parts of a filter list that are meant for other browsers. The engine does not do
 * it on its own: rules "only for Firefox" ran here too, among them a JSON.parse hook on
 * YouTube that uBlock Origin leaves out in Chrome because the site detects it.
 * @param {string} text
 */
function applyConditions(text) {
  if (!text.includes('!#if')) return text;
  /** @type {{ on: boolean, parent: boolean }[]} */
  const stack = [];
  const out = [];
  let on = true;
  for (const line of text.split('\n')) {
    const s = line.trim();
    if (s.startsWith('!#if ')) {
      stack.push({ on, parent: on });
      on = on && evaluatePreprocessor(s.slice(5).replace(/\s/g, ''), ENV);
      stack[stack.length - 1].on = on;
    } else if (s === '!#else' && stack.length) {
      const top = stack[stack.length - 1];
      on = top.parent && !top.on;
    } else if (s === '!#endif' && stack.length) {
      on = stack.pop().parent;
    } else if (on) {
      out.push(line);
    }
  }
  return out.join('\n');
}

module.exports = { applyConditions };
