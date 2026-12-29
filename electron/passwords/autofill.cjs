'use strict';

/**
 * Puts the login form script into the sessions of normal and private tabs. Tor tabs and side
 * apps never get it.
 */
const path = require('node:path');
const { session } = require('electron');
const { isPrivatePartition } = require('../lib/partition-names.cjs');

const PRELOAD = path.join(__dirname, 'autofill-preload.cjs');
/** @type {WeakSet<import('electron').Session>} */
const done = new WeakSet();

function registerAutofill(partition) {
  if (!/^persist:(main|second)$/.test(partition) && !isPrivatePartition(partition)) return;
  const ses = session.fromPartition(partition);
  if (done.has(ses)) return;
  done.add(ses);
  ses.registerPreloadScript({ type: 'frame', id: 'vio-autofill', filePath: PRELOAD });
}

module.exports = { registerAutofill };
