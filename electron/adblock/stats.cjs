'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');

let blockedCount = 0;
let blockedToday = 0;
let dayKey = today();
let statsLoaded = false;
let statsTimer = null;
let onBlocked = null;

const recentBlocked = new Map();
// Blocked requests since the tab's last navigation (the list above is capped).
const tabBlockedCount = new Map();

// Local calendar day (UTC would start a new day at 1 or 2 a.m. in Poland).
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Counters only (numbers, no addresses), so they survive a restart.
function statsPath() {
  return path.join(app.getPath('userData'), 'adblock-lists', 'stats.json');
}

function loadStats() {
  if (statsLoaded) return;
  statsLoaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(statsPath(), 'utf8'));
    blockedCount += Number(raw.total) || 0;
    if (raw.day === dayKey) blockedToday += Number(raw.today) || 0;
  } catch {}
}

function flushStats() {
  if (!statsTimer) return;
  clearTimeout(statsTimer);
  statsTimer = null;
  try {
    writeAtomicSync(
      statsPath(),
      JSON.stringify({ day: dayKey, today: blockedToday, total: blockedCount }),
    );
  } catch (err) {
    console.warn('[adblock+] save counters', err && err.message);
  }
}

function scheduleStatsSave() {
  if (!statsTimer) statsTimer = setTimeout(flushStats, 10_000);
}

function rollDay() {
  loadStats();
  const k = today();
  if (k !== dayKey) {
    dayKey = k;
    blockedToday = 0;
  }
}

let tellTimer = null;
/** The number on screen follows a few times a second, not with a message for every blocked request. */
function tellSoon() {
  if (!onBlocked || tellTimer) return;
  tellTimer = setTimeout(() => {
    tellTimer = null;
    onBlocked?.(blockedToday);
  }, 200);
}

function bump() {
  rollDay();
  blockedCount += 1;
  blockedToday += 1;
  scheduleStatsSave();
  tellSoon();
}

function pushBlocked(tabKey, url) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = url;
  }
  const list = recentBlocked.get(tabKey) || [];
  list.unshift({ url, host, at: Date.now() });
  recentBlocked.set(tabKey, list.slice(0, 80));
  tabBlockedCount.set(tabKey, (tabBlockedCount.get(tabKey) || 0) + 1);
  bump();
}

function getRecentBlocked(tabKey) {
  return recentBlocked.get(tabKey) || [];
}

function getTabBlockedCount(tabKey) {
  return tabBlockedCount.get(tabKey) || 0;
}

function resetTabBlockedCount(tabKey) {
  tabBlockedCount.delete(tabKey);
  recentBlocked.delete(tabKey);
}

function clearRecentBlocked(tabKey) {
  if (tabKey) recentBlocked.delete(tabKey);
  else recentBlocked.clear();
}

function clearStats() {
  blockedCount = 0;
  blockedToday = 0;
  dayKey = today();
  recentBlocked.clear();
  tabBlockedCount.clear();
  scheduleStatsSave();
  if (onBlocked) onBlocked(0);
}

function setBlockedListener(fn) {
  onBlocked = typeof fn === 'function' ? fn : null;
}

/** What was blocked today and in all. */
function counts() {
  rollDay();
  return { blockedCount, blockedToday };
}

module.exports = {
  flushStats,
  counts,
  pushBlocked,
  getRecentBlocked,
  getTabBlockedCount,
  resetTabBlockedCount,
  clearRecentBlocked,
  clearStats,
  setBlockedListener,
};
