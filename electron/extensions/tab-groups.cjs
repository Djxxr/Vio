'use strict';

// chrome.tabGroups and tabs.group: the groups of the Vio tab bar. Each window keeps its own groups and
// tells about them; extensions know them by numbers.

const { randomUUID } = require('node:crypto');

const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
const NONE = -1;
const WAIT_MS = 4000;

/**
 * @param {object} deps
 * @param {(tab: Electron.WebContents, action: string, value?: unknown) => void} deps.tellWindow
 */
function register({ handle, store, tellWindow, each }) {
  const permission = { permission: 'tabGroups' };
  let lastNumber = 0;
  // number -> { id, key, host, title, color, collapsed, windowId, tabs }
  const groups = new Map();
  const changed = new Set();
  // key -> the extension that made the group
  const owners = new Map();

  const shown = ({ id, title, color, collapsed, windowId }) => ({
    id,
    title,
    color,
    collapsed,
    windowId,
    shared: false,
  });
  const byKey = (host, key) => [...groups.values()].find((g) => g.host === host && g.key === key);
  const groupOf = (tabId) => [...groups.values()].find((g) => g.tabs.includes(tabId));
  const need = (id) => {
    const g = groups.get(id);
    if (!g) throw new Error(`No group with id: ${id}.`);
    return g;
  };
  const tell = (event, g) =>
    each(`tabGroups.${event}`, (_ext, may) => (may('tabGroups') ? [shown(g)] : null));

  /** A window told which groups it has. `list`: [{ id, name, color, collapsed, tabs }] */
  function update(host, windowId, list) {
    const moved = new Set();
    const keys = new Set(list.map((g) => g.id));
    for (const g of [...groups.values()]) {
      if (g.host !== host || keys.has(g.key)) continue;
      groups.delete(g.id);
      g.tabs.forEach((t) => moved.add(t));
      tell('onRemoved', g);
    }
    for (const next of list) {
      const row = {
        key: String(next.id),
        host,
        windowId,
        title: String(next.name || ''),
        color: COLORS.includes(next.color) ? next.color : 'grey',
        collapsed: next.collapsed === true,
        tabs: (next.tabs || []).map(Number),
      };
      const old = byKey(host, row.key);
      if (!old) {
        const g = { id: ++lastNumber, ...row };
        groups.set(g.id, g);
        g.tabs.forEach((t) => moved.add(t));
        tell('onCreated', g);
        continue;
      }
      for (const t of [...old.tabs, ...row.tabs])
        if (old.tabs.includes(t) !== row.tabs.includes(t)) moved.add(t);
      const differs = ['title', 'color', 'collapsed'].some((k) => old[k] !== row[k]);
      Object.assign(old, row);
      if (differs) tell('onUpdated', old);
    }
    for (const tabId of moved) store.getTabById(tabId)?.emit('tab-updated');
    for (const check of [...changed]) check();
  }

  /** Asks the window until it shows the change: a tab opened a moment ago may not be on its bar yet. */
  const until = (ask, done) =>
    new Promise((resolve, reject) => {
      const stop = () => {
        clearInterval(again);
        clearTimeout(limit);
        changed.delete(check);
      };
      const check = () => {
        const value = done();
        if (value === undefined) return;
        stop();
        resolve(value);
      };
      const again = setInterval(ask, 300);
      const limit = setTimeout(() => {
        stop();
        reject(new Error('Tabs cannot be edited right now.'));
      }, WAIT_MS);
      changed.add(check);
      ask();
      check();
    });

  const tabsOf = (ids) =>
    [ids].flat().map((id) => {
      const tab = store.getTabById(id);
      if (!tab) throw new Error(`No tab with id: ${id}.`);
      return tab;
    });

  handle('tabs.group', ({ extension }, { tabIds, groupId } = {}) => {
    const tabs = tabsOf(tabIds);
    if (!tabs.length) throw new Error('At least one tab is required.');
    const known = groupId == null ? null : need(groupId);
    const key = known?.key || randomUUID();
    if (!known) owners.set(key, extension.id);
    return until(
      () => tabs.forEach((tab) => tellWindow(tab, 'group', { key, create: !known })),
      () => {
        const g = known ? groups.get(known.id) : [...groups.values()].find((x) => x.key === key);
        return g && tabs.every((t) => g.tabs.includes(t.id)) ? g.id : undefined;
      },
    );
  });
  handle('tabs.ungroup', async (_event, ids) => {
    const tabs = tabsOf(ids).filter((t) => groupOf(t.id));
    if (!tabs.length) return;
    await until(
      () => tabs.forEach((tab) => tellWindow(tab, 'ungroup')),
      () => (tabs.some((t) => groupOf(t.id)) ? undefined : null),
    );
  });
  handle('tabGroups.get', (_event, id) => shown(need(id)), permission);
  handle(
    'tabGroups.query',
    (_event, asked = {}) => {
      const current = store.getCurrentWindow()?.id;
      const windowId = asked.windowId === -2 ? current : asked.windowId;
      return [...groups.values()]
        .filter(
          (g) =>
            (windowId == null || g.windowId === windowId) &&
            (asked.title == null || g.title === asked.title) &&
            (asked.color == null || g.color === asked.color) &&
            (asked.collapsed == null || g.collapsed === asked.collapsed),
        )
        .map(shown);
    },
    permission,
  );
  handle(
    'tabGroups.update',
    async (_event, id, { title, color, collapsed } = {}) => {
      const g = need(id);
      if (color != null && !COLORS.includes(color)) throw new Error(`Invalid color: ${color}.`);
      const patch = {
        ...(title != null ? { title: String(title).slice(0, 60) } : {}),
        ...(color != null ? { color } : {}),
        ...(collapsed != null ? { collapsed: collapsed === true } : {}),
      };
      const { title: name, ...rest } = patch;
      const value = { key: g.key, patch: { ...rest, ...(name != null ? { name } : {}) } };
      await until(
        () => tellWindow(store.getTabById(g.tabs[0]), 'group-update', value),
        () => (Object.entries(patch).every(([k, v]) => g[k] === v) ? null : undefined),
      );
      return shown(g);
    },
    permission,
  );

  /** The panel of an extension beside this tab was closed: a group it had made just for it goes too. */
  function release(extensionId, tabId) {
    const g = groupOf(tabId);
    if (g?.tabs.length === 1 && owners.get(g.key) === extensionId)
      tellWindow(store.getTabById(tabId), 'ungroup');
  }

  return { update, release, idOf: (tabId) => groupOf(tabId)?.id ?? NONE };
}

module.exports = { register, COLORS };
