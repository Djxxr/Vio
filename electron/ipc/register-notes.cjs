'use strict';

function register(deps) {
  const { ipcMain, wrapApp, notes } = deps;
  notes.register(ipcMain, wrapApp);
}

module.exports = { register };
