/** "Save this password?": when the question appears and how long it stays. */

/** A login loads a new page, usually through a few redirects or a one-time code step. */
const LOGIN_REDIRECTS_MS = 60_000;
const RESULT_WAIT_MS = 60_000;

export type SaveOffer = {
  tabId: string;
  /** Names the waiting password in the main process; the password itself never comes back here. */
  token: string;
  /** When the question appeared. */
  at: number;
  mode: 'create' | 'update';
  /** The vault is locked: saving asks for the master password first. */
  locked: boolean;
  origin: string;
  username: string;
};

export function offerAfterNavigation<T extends { at: number }>(
  offer: T | null,
  now = Date.now(),
): T | null {
  return offer && now - offer.at < LOGIN_REDIRECTS_MS ? offer : null;
}

/**
 * Logins sent but not yet known to have worked, one per tab. Asking right away would offer to
 * save mistyped passwords.
 */
export function createLoginWatch(show: (offer: SaveOffer) => void, drop: (token: string) => void) {
  const waiting = new Map<string, SaveOffer>();
  const take = (tabId: string) => {
    const offer = waiting.get(tabId);
    waiting.delete(tabId);
    return offer;
  };
  return {
    sent(offer: SaveOffer) {
      const before = take(offer.tabId);
      if (before) drop(before.token);
      waiting.set(offer.tabId, offer);
    },
    /** `ok`: the password field is gone, or the next page does not have one. */
    result(tabId: string, ok: boolean, now = Date.now()) {
      const offer = take(tabId);
      if (!offer) return;
      if (ok && now - offer.at < RESULT_WAIT_MS) show({ ...offer, at: now });
      else drop(offer.token);
    },
  };
}

type Step = { username: string; host: string; at: number };
const STEP_MS = 10 * 60_000;
const tail = (host: string) => host.split('.').slice(-2).join('.');

/** User names typed on the first page of two-page logins, remembered per tab until the password. */
export function createUsernameSteps() {
  const steps = new Map<string, Step>();
  return {
    note(tabId: string, username: string, host: string, now = Date.now()) {
      if (username) steps.set(tabId, { username, host, at: now });
    },
    find(tabId: string, host: string, now = Date.now()) {
      const s = steps.get(tabId);
      return s && now - s.at < STEP_MS && tail(s.host) === tail(host) ? s.username : '';
    },
  };
}
