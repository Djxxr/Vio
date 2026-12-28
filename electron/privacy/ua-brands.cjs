'use strict';

// The system Vio runs on: a page also sees it in other places, and sites block visitors who say two
// different things.
const system = (platform) =>
  platform === 'win32'
    ? { name: 'Windows', version: '15.0.0', ua: 'Windows NT 10.0; Win64; x64', js: 'Win32' }
    : { name: 'Linux', version: '', ua: 'X11; Linux x86_64', js: 'Linux x86_64' };

function chromeMajor(full) {
  return String(full || '134.0.0.0').split('.')[0] || '134';
}

function reducedChromeVersion(full) {
  return `${chromeMajor(full)}.0.0.0`;
}

function brandList(full) {
  const major = chromeMajor(full);
  return [
    { brand: 'Not?A_Brand', version: '24' },
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
  ];
}

function fullVersionList(full) {
  const v = String(full || '134.0.0.0');
  return [
    { brand: 'Not?A_Brand', version: '24.0.0.0' },
    { brand: 'Chromium', version: v },
    { brand: 'Google Chrome', version: v },
  ];
}

function buildChromeUa(full, platform = process.platform) {
  const reduced = reducedChromeVersion(full);
  return `Mozilla/5.0 (${system(platform).ua}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${reduced} Safari/537.36`;
}

function userAgentMetadataFromFull(full, platform = process.platform) {
  const v = String(full || '134.0.0.0');
  return {
    brands: brandList(v),
    fullVersion: v,
    fullVersionList: fullVersionList(v),
    platform: system(platform).name,
    platformVersion: system(platform).version,
    architecture: 'x86',
    model: '',
    mobile: false,
    bitness: '64',
    wow64: false,
  };
}

/** "pl-PL", "en-US" -> "pl-PL,pl,en-US,en": the order of the system, each with its plain language. */
function acceptLanguages(preferred) {
  const out = [];
  for (const tag of preferred || []) {
    const clean = String(tag).replace(/_/g, '-').replace(/[.@].*$/, '');
    if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/.test(clean)) out.push(clean, clean.split('-')[0]);
  }
  return [...new Set([...out, 'en-US', 'en'])].slice(0, 8).join(',');
}

module.exports = {
  system,
  acceptLanguages,
  chromeMajor,
  reducedChromeVersion,
  brandList,
  fullVersionList,
  buildChromeUa,
  userAgentMetadataFromFull,
};
