'use strict';

// Runs in a process of its own: the models take hundreds of megabytes, which go back when it ends.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const DIR = path.join(__dirname, 'bergamot');
const MAX_UNPACKED = 200 * 1024 * 1024;
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};
const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;

const engine = new Promise((resolve, reject) => {
  const Module = (globalThis.Module = {
    print() {},
    printErr() {},
    onAbort: () => reject(new Error('The translator stopped')),
    instantiateWasm(info, accept) {
      const wasm = fs.readFileSync(path.join(DIR, 'bergamot-translator-worker.wasm'));
      const gemm = Object.fromEntries(
        Object.entries(GEMM).map(([name, own]) => [name, (...args) => Module.asm[own](...args)]),
      );
      WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(
        ({ instance }) => accept(instance),
        reject,
      );
      return {};
    },
    onRuntimeInitialized: () =>
      resolve({ Module, service: new Module.BlockingService({ cacheSize: 0 }) }),
  });
  globalThis.self = globalThis;
  const file = path.join(DIR, 'bergamot-translator-worker.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
});

function read({ file, sha256 }) {
  const data = fs.readFileSync(file);
  if (crypto.createHash('sha256').update(data).digest('hex') !== sha256)
    throw new Error(`damaged ${path.basename(file)}`);
  return zlib.gunzipSync(data, { maxOutputLength: MAX_UNPACKED });
}

const models = new Map();

async function modelFor({ key, files }) {
  if (models.has(key)) return models.get(key);
  const { Module } = await engine;
  const put = (file, align) => {
    const bytes = read(file);
    const memory = new Module.AlignedMemory(bytes.length, align);
    memory.getByteArrayView().set(bytes);
    return memory;
  };
  const vocabs = new Module.AlignedMemoryList();
  for (const file of files.vocab ? [files.vocab] : [files.srcVocab, files.trgVocab])
    vocabs.push_back(put(file, 64));
  const model = new Module.TranslationModel(
    CONFIG,
    put(files.model, 256),
    put(files.lexicalShortlist, 64),
    vocabs,
    null,
  );
  models.set(key, model);
  return model;
}

async function translate(route, texts) {
  const used = [];
  for (const step of route) used.push(await modelFor(step));
  const { Module, service } = await engine;
  const input = new Module.VectorString();
  const options = new Module.VectorResponseOptions();
  for (const text of texts) {
    input.push_back(text);
    options.push_back({ alignment: true, html: true, qualityScores: false });
  }
  const out =
    used.length > 1
      ? service.translateViaPivoting(...used, input, options)
      : service.translate(...used, input, options);
  const result = texts.map((_, i) => out.get(i).getTranslatedText());
  for (const x of [input, options, out]) x.delete();
  return result;
}

let queue = Promise.resolve();
process.parentPort.on('message', ({ data: { id, route, texts } }) => {
  queue = queue.then(async () => {
    try {
      process.parentPort.postMessage({ id, texts: await translate(route, texts) });
    } catch (err) {
      process.parentPort.postMessage({ id, error: String((err && err.message) || err) });
    }
  });
});
