'use strict';

const { parentPort } = require('node:worker_threads');
const { ZxcvbnFactory } = require('@zxcvbn-ts/core');
const common = require('@zxcvbn-ts/language-common');
const en = require('@zxcvbn-ts/language-en');
const pl = require('@zxcvbn-ts/language-pl');

const zxcvbn = new ZxcvbnFactory({
  dictionary: { ...common.dictionary, ...en.dictionary, ...pl.dictionary },
  graphs: common.adjacencyGraphs,
});

parentPort.on('message', ({ id, password, userInputs }) => {
  let log10 = 0;
  try {
    log10 = zxcvbn.check(password, userInputs).guessesLog10;
  } catch {
    /* 0 = treated as weak */
  }
  parentPort.postMessage({ id, log10 });
});
