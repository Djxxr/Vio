'use strict';
const path = require('path');
const { compile } = require('./build-custom-installer.cjs');

module.exports = async (context) => {
  if (context.electronPlatformName !== 'win32') return;
  compile({ out: path.join(context.appOutDir, 'vio-uninstall.exe'), mode: 'uninstall' });
};
