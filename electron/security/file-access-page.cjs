'use strict';

/** Runs in the page: whenever the page gets a file of the person, it is asked about once. */
module.exports = function fileAccess(askForFiles) {
  const handle = globalThis.FileSystemHandle?.prototype;
  if (!handle?.queryPermission) return;
  const { queryPermission } = handle;
  const { apply } = Reflect;
  const wrap = (owner, name, handler) => {
    if (typeof owner?.[name] === 'function')
      owner[name] = new Proxy(owner[name], { apply: handler });
  };
  const state = (self, options) => apply(queryPermission, self, [options]);
  const open = async (handles) => {
    const states = await Promise.all(handles.map((h) => state(h, { mode: 'readwrite' })));
    if (states.includes('denied')) await askForFiles();
  };
  for (const name of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) {
    wrap(globalThis, name, async (fn, self, args) => {
      const got = await apply(fn, self, args);
      await open([].concat(got));
      return got;
    });
  }
  wrap(globalThis.DataTransferItem?.prototype, 'getAsFileSystemHandle', async (fn, self, args) => {
    const got = await apply(fn, self, args);
    if (got) await open([got]);
    return got;
  });
  // One that the page kept from an earlier visit.
  wrap(handle, 'requestPermission', async (_fn, self, args) => {
    await open([self]);
    return state(self, args[0]);
  });
  wrap(handle, 'queryPermission', async (_fn, self, args) => {
    const now = await state(self, args[0]);
    return now === 'denied' ? 'prompt' : now;
  });
};
