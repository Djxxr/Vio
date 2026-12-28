'use strict';

/** `!#if` blocks of filter lists: only the parts for uBlock Origin in Chrome are used. */
const assert = require('node:assert/strict');
const { applyConditions } = require('../electron/lib/filter-conditions.cjs');

const run = (...lines) => applyConditions(lines.join('\n')).split('\n').join(' ');

assert.equal(run('a', 'b'), 'a b');
assert.equal(run('a', '!#if env_firefox', 'ff', '!#endif', 'b'), 'a b');
assert.equal(run('!#if env_firefox', 'ff', '!#else', 'other', '!#endif', 'b'), 'other b');
assert.equal(run('!#if !env_mv3', '!#if !cap_html_filtering', 'yes', '!#if env_firefox', 'no', '!#endif', '!#endif', '!#endif'), 'yes');
assert.equal(run('!#if env_firefox', '!#if env_chromium', 'no', '!#else', 'no', '!#endif', '!#else', 'yes', '!#endif'), 'yes');
assert.equal(run('!#if (ext_ublock || adguard)', 'yes', '!#endif'), 'yes');
assert.equal(run('!#if ext_ubol && env_chromium', 'no', '!#endif', 'end'), 'end');
assert.equal(applyConditions('a\r\n!#if env_firefox\r\nff\r\n!#endif\r\nb'), 'a\r\nb', 'Windows line ends');
assert.equal(run('!#endif', 'a'), '!#endif a', 'a stray directive is only a comment');
console.log('filter-conditions.test.cjs OK');
