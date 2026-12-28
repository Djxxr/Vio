'use strict';

const FILTER_LISTS = [
  {
    id: 'easylist',
    name: 'EasyList',
    url: 'https://easylist.to/easylist/easylist.txt',
  },
  {
    id: 'easyprivacy',
    trackers: true,
    name: 'EasyPrivacy',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
  },
  {
    id: 'ublock',
    name: 'uBlock filters',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
  },
  {
    id: 'ublock-quick',
    ttl: 8 * 60 * 60 * 1000,
    name: 'uBlock filters – Quick fixes',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt',
  },
  {
    // Exceptions that keep sites working; part of uBO's own default set.
    id: 'ublock-unbreak',
    name: 'uBlock filters – Unbreak',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/unbreak.txt',
  },
  {
    // annoyances.txt is only !#include lines (not followed by the engine), use the parts.
    id: 'ublock-annoyances-cookies',
    name: 'uBlock Annoyances – cookies',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-cookies.txt',
  },
  {
    id: 'ublock-annoyances',
    name: 'uBlock Annoyances',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-others.txt',
  },
  {
    id: 'polish',
    name: 'Polskie Filtry',
    url: 'https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock.txt',
  },
  {
    id: 'polish-ublock',
    name: 'Polskie Filtry – uBlock',
    url: 'https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock_ublock.txt',
  },
  {
    id: 'peterlowe',
    name: "Peter Lowe's list",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=0&mimetype=plaintext',
  },
];

const LIST_URLS = FILTER_LISTS.map((l) => l.url);

const BUILTIN_EXCEPTIONS = [
  { id: 'consent.google.com', pattern: 'consent.google.com' },
  { id: 'consent.youtube.com', pattern: 'consent.youtube.com' },
  { id: 'accounts.google.com', pattern: 'accounts.google.com' },
  { id: 'accounts.youtube.com', pattern: 'accounts.youtube.com' },
  { id: 'myaccount.google.com', pattern: 'myaccount.google.com' },
  { id: '*.gstatic.com', pattern: '*.gstatic.com' },
  { id: '*.googleapis.com', pattern: '*.googleapis.com' },
  { id: 'login.microsoftonline.com', pattern: 'login.microsoftonline.com' },
  { id: 'login.live.com', pattern: 'login.live.com' },
  { id: 'appleid.apple.com', pattern: 'appleid.apple.com' },
  { id: 'github.com/login', pattern: 'github.com', pathPrefix: '/login' },
  { id: 'challenges.cloudflare.com', pattern: 'challenges.cloudflare.com' },
  { id: 'hcaptcha.com', pattern: '*.hcaptcha.com' },
  { id: '*.recaptcha.net', pattern: '*.recaptcha.net' },
  { id: 'google.com/recaptcha', pattern: '*.google.com', pathPrefix: '/recaptcha' },
  { id: '*.paypal.com', pattern: '*.paypal.com' },
  { id: '*.stripe.com', pattern: '*.stripe.com' },
  { id: '*.przelewy24.pl', pattern: '*.przelewy24.pl' },
  { id: '*.payu.com', pattern: '*.payu.com' },
  { id: '*.blik.com', pattern: '*.blik.com' },
];

module.exports = { FILTER_LISTS, LIST_URLS, BUILTIN_EXCEPTIONS };
