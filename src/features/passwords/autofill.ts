/**
 * Browser side of autofill. The page script (electron/autofill-preload.cjs) reports login
 * fields; here we decide what to offer, and AutofillMenu draws it over the page. Passwords are
 * fetched only after the user picks an account, and only for the address the tab really shows.
 */
import { create } from 'zustand';
import { useStore, type Tab } from '../../store';
import { createLoginWatch, createUsernameSteps, type SaveOffer } from '../../lib/saveOffer';
import type { WebviewEl } from '../tabs/TabWebview';

export type AutofillAccount = { id: string; username: string; origin: string; exact: boolean };

export type AutofillMenuState = {
  tabId: string;
  el: WebviewEl;
  isPrivate: boolean;
  origin: string;
  kind: 'login' | 'new' | 'otp';
  /** Field position in the browser window. */
  rect: { left: number; top: number; width: number; height: number };
  accounts: AutofillAccount[];
  locked: boolean;
  /** Suggested password for a sign-up form. */
  generated: string;
  username: string;
  maxLength: number;
  /** Row picked with the arrow keys, -1 = none. */
  active: number;
  shownAt: number;
};

type PageTab = Pick<Tab, 'id' | 'mode'>;

type FieldMsg = {
  kind: AutofillMenuState['kind'];
  step: 'user' | 'password' | 'otp';
  rect: { x: number; y: number; width: number; height: number };
  typed: string;
  username: string;
  maxLength: number;
};

/** A page can move a field under the cursor just before a click; ignore clicks that fast. */
const CLICK_GUARD_MS = 350;
const GENERATED_LENGTH = 20;

export const useAutofillMenu = create<{ menu: AutofillMenuState | null }>(() => ({ menu: null }));

let saveOfferHandler: (offer: SaveOffer) => void = () => {};
const logins = createLoginWatch(
  (offer) => saveOfferHandler(offer),
  (token) => void window.shell?.passwordsDismissSave?.(token),
);
const usernames = createUsernameSteps();
/** Newest field report wins over answers for older ones. */
let request = 0;

function httpsOrigin(el: WebviewEl): string {
  try {
    const u = new URL(el.getURL());
    return u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

function send(el: WebviewEl, msg: Record<string, unknown>) {
  try {
    el.send('djxxr-pw-cmd', msg);
  } catch {
    /* the page is gone */
  }
}

/** What the page script may do. Off until this arrives, so Tor tabs never report anything. */
export function sendAutofillConfig(tab: PageTab, el: WebviewEl) {
  if (tab.mode === 'tor') return;
  const { passwordsEnabled, passwordsAutofill, passwordsOfferSave } = useStore.getState().settings;
  send(el, {
    type: 'config',
    autofill: passwordsEnabled && passwordsAutofill,
    save: passwordsEnabled && passwordsOfferSave,
  });
}

function setMenu(menu: AutofillMenuState | null) {
  const before = useAutofillMenu.getState().menu;
  useAutofillMenu.setState({ menu });
  if (menu) send(menu.el, { type: 'menu', open: true, active: menu.active >= 0 });
  else if (before) send(before.el, { type: 'menu', open: false });
}

/** Closed by the user: the page forgets the field until it is used again. */
export function closeAutofillMenu(tabId?: string) {
  request++;
  const { menu } = useAutofillMenu.getState();
  if (!menu || (tabId && menu.tabId !== tabId)) return;
  useAutofillMenu.setState({ menu: null });
  send(menu.el, { type: 'menu', open: false, done: true });
}

export async function generatePassword(maxLength = 0): Promise<string> {
  const res = await window.shell?.passwordsGenerate?.({
    ...useStore.getState().settings.passwordsGenerator,
    passphrase: false,
    length: Math.max(GENERATED_LENGTH, useStore.getState().settings.passwordsGenerator.length),
    maxLength: maxLength || undefined,
  });
  return res?.password || '';
}

async function accountsFor(
  url: string,
): Promise<{ locked: boolean; accounts: AutofillAccount[]; totp: Set<string> } | null> {
  const st = await window.shell?.passwordsStatus?.();
  if (!st?.setup || st.damaged) return null;
  if (!st.unlocked) return { locked: true, accounts: [], totp: new Set() };
  const list = await window.shell?.passwordsFind?.(url);
  const found = Array.isArray(list) ? list : [];
  return {
    locked: false,
    accounts: found.map((a) => ({
      id: a.id,
      username: a.username,
      origin: a.origin,
      exact: a.match === 'exact',
    })),
    totp: new Set(found.filter((a) => a.hasTotp).map((a) => a.id)),
  };
}

async function onField(tab: PageTab, el: WebviewEl, msg: FieldMsg) {
  const mine = ++request;
  const origin = httpsOrigin(el);
  if (!origin || useStore.getState().activeId !== tab.id) return;
  const found = await accountsFor(el.getURL());
  if (mine !== request) return;
  let accounts = found?.accounts ?? [];
  if (msg.kind === 'otp') accounts = accounts.filter((a) => found?.totp.has(a.id));
  const typed = String(msg.typed || '').toLowerCase();
  if (typed) {
    accounts = accounts.filter(
      (a) => a.username.toLowerCase().startsWith(typed) && a.username.toLowerCase() !== typed,
    );
  }
  const locked = Boolean(found?.locked) && !typed && msg.kind !== 'new';
  const generated =
    found && !found.locked && msg.kind === 'new' ? await generatePassword(msg.maxLength) : '';
  if (mine !== request) return;
  if (!accounts.length && !locked && !generated) {
    setMenu(null);
    return;
  }
  const box = el.getBoundingClientRect();
  const zoom = el.getZoomFactor?.() || 1;
  const old = useAutofillMenu.getState().menu;
  setMenu({
    tabId: tab.id,
    el,
    isPrivate: tab.mode === 'private',
    origin,
    kind: msg.kind,
    rect: {
      left: box.left + msg.rect.x * zoom,
      top: box.top + msg.rect.y * zoom,
      width: msg.rect.width * zoom,
      height: msg.rect.height * zoom,
    },
    accounts,
    locked,
    generated,
    username: msg.username || '',
    maxLength: msg.maxLength || 0,
    active: -1,
    shownAt: old?.tabId === tab.id && old.kind === msg.kind ? old.shownAt : Date.now(),
  });
}

/** Rows the arrow keys walk through: suggested password first, then accounts. */
export const menuRows = (m: AutofillMenuState) => (m.generated ? 1 : 0) + m.accounts.length;

export function pickRow(index: number) {
  const { menu } = useAutofillMenu.getState();
  if (!menu) return;
  if (menu.generated && index === 0) void takeGenerated(menu);
  else {
    const account = menu.accounts[index - (menu.generated ? 1 : 0)];
    if (account) void fillAccount(menu, account);
  }
}

const tooFast = (m: AutofillMenuState) => Date.now() - m.shownAt < CLICK_GUARD_MS;

/** Fills only if the tab still shows the address the list was made for. */
function finishFill(menu: AutofillMenuState, msg: Record<string, unknown>) {
  request++;
  useAutofillMenu.setState({ menu: null });
  if (httpsOrigin(menu.el) !== menu.origin) return;
  menu.el.focus();
  send(menu.el, { type: 'fill', origin: menu.origin, ...msg });
}

async function fillAccount(menu: AutofillMenuState, account: AutofillAccount) {
  if (tooFast(menu)) return;
  const field = menu.kind === 'otp' ? 'otp' : 'login';
  const res = await window.shell?.passwordsAutofill?.(account.id, `${menu.origin}/`, {
    field,
    trace: !menu.isPrivate,
  });
  if (!res || ('ok' in res && res.ok === false)) return closeAutofillMenu();
  if ('code' in res) return finishFill(menu, { what: 'otp', code: res.code });
  if (!('password' in res)) return;
  usernames.note(menu.tabId, res.username, new URL(menu.origin).hostname);
  finishFill(menu, { what: 'login', username: res.username, password: res.password });
}

async function takeGenerated(menu: AutofillMenuState) {
  if (tooFast(menu)) return;
  finishFill(menu, { what: 'new', password: menu.generated });
  // Offered at once: closing the page before sending the form must not lose the password.
  await offerSave(menu.tabId, menu.origin, menu.username, menu.generated, true);
}

async function offerSave(
  tabId: string,
  origin: string,
  username: string,
  password: string,
  now: boolean,
) {
  const res = await window.shell?.passwordsShouldSave?.(`${origin}/`, username, password);
  if (!res || !('offer' in res) || !res.offer || !res.token) return;
  const offer: SaveOffer = {
    tabId,
    token: res.token,
    at: Date.now(),
    mode: res.mode === 'update' ? 'update' : 'create',
    locked: Boolean(res.locked),
    origin: res.origin || origin,
    username: res.username || '',
  };
  if (now) saveOfferHandler(offer);
  else logins.sent(offer);
}

function onKey(key: string) {
  const { menu } = useAutofillMenu.getState();
  if (!menu) return;
  const rows = menuRows(menu);
  if (key === 'Escape') closeAutofillMenu();
  else if (key === 'Enter' && menu.active >= 0) pickRow(menu.active);
  else if (rows && key === 'ArrowDown') setMenu({ ...menu, active: (menu.active + 1) % rows });
  else if (rows && key === 'ArrowUp')
    setMenu({ ...menu, active: (Math.max(menu.active, 0) - 1 + rows) % rows });
}

/** After "unlock" in the list: show what the field was waiting for. */
export async function refreshAfterUnlock() {
  const { menu } = useAutofillMenu.getState();
  if (!menu) return;
  const found = await accountsFor(`${menu.origin}/`);
  if (!found?.accounts.length) return closeAutofillMenu();
  setMenu({
    ...menu,
    locked: false,
    accounts:
      menu.kind === 'otp' ? found.accounts.filter((a) => found.totp.has(a.id)) : found.accounts,
  });
}

export async function regenerate() {
  const { menu } = useAutofillMenu.getState();
  if (!menu?.generated) return;
  const generated = await generatePassword(menu.maxLength);
  if (generated && useAutofillMenu.getState().menu === menu) setMenu({ ...menu, generated });
}

/** Messages of the page script of one tab. Every value in them comes from the page. */
export function onAutofillMessage(
  tab: PageTab,
  el: WebviewEl,
  msg: { type?: string; payload?: Record<string, unknown> } | undefined,
  onSaveOffer: (offer: SaveOffer) => void,
) {
  if (tab.mode === 'tor' || !msg?.type) return;
  const p = msg.payload || {};
  const settings = useStore.getState().settings;
  if (msg.type === 'ready') return sendAutofillConfig(tab, el);
  if (!settings.passwordsEnabled) return;
  saveOfferHandler = onSaveOffer;
  const origin = httpsOrigin(el);
  switch (msg.type) {
    case 'field':
      if (settings.passwordsAutofill) void onField(tab, el, p as unknown as FieldMsg);
      return;
    case 'hide':
      request++;
      if (useAutofillMenu.getState().menu?.tabId === tab.id)
        useAutofillMenu.setState({ menu: null });
      return;
    case 'key':
      if (useAutofillMenu.getState().menu?.tabId === tab.id) onKey(String(p.key || ''));
      return;
    case 'user':
      if (origin) usernames.note(tab.id, String(p.username || '').trim(), new URL(origin).hostname);
      return;
    case 'submit': {
      if (!settings.passwordsOfferSave || !origin || p.origin !== origin) return;
      const typed = String(p.username || '');
      const username = typed || usernames.find(tab.id, new URL(origin).hostname);
      void offerSave(tab.id, origin, username, String(p.password || ''), p.fresh === true);
      return;
    }
    case 'outcome':
      logins.result(tab.id, p.ok === true);
      return;
    case 'page':
      logins.result(tab.id, p.passwordForm !== true);
  }
}
