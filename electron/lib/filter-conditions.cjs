'use strict';

const { evaluatePreprocessor } = require('@ghostery/adblocker');

const ENV = new Map([
  ['ext_ublock', true],
  ['env_chromium', true],
  ['cap_user_stylesheet', true],
]);

function applyConditions(text) {
  if (!text.includes('!#if')) return text;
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
