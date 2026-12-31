'use strict';

// The guard of pages that an extension drives (chrome.debugger, the way Claude works). It keeps a list of
// what was done, lets the user hold everything with one click, and asks before a bank, a payment or a
// sign-in page. An extension that drives nothing never meets it.
const { siteOf } = require('../lib/site.cjs');
const { kindOfAddress, kindOfFields } = require('./guarded-sites.cjs');

const MAX_LOG = 200;
const SAME_ACTION_MS = 60_000;
const FIELDS_KNOWN_MS = 400;
/** After a "no" the extension may try again, but not at once. */
const NO_LASTS_MS = 120_000;

const stopped = () => new Error('The user has paused control of this tab.');
const refused = () => new Error('The user did not allow access to this page.');

/** What a command means to a person, or an empty string for the plumbing around it. */
function actionOf(method, params) {
  if (method === 'Input.dispatchMouseEvent') return params?.type === 'mousePressed' ? 'click' : '';
  if (method === 'Input.dispatchTouchEvent') return params?.type === 'touchStart' ? 'click' : '';
  if (method === 'Input.dispatchKeyEvent') return /down/i.test(params?.type || '') ? 'type' : '';
  if (/^Input\.(insertText|imeSetComposition)$/.test(method)) return 'type';
  if (/^Page\.(navigate|navigateToHistoryEntry|reload)$/.test(method)) return 'open';
  if (/^Page\.(captureScreenshot|printToPDF|captureSnapshot|startScreencast)$/.test(method))
    return 'look';
  if (
    /^(Runtime\.(evaluate|callFunctionOn|runScript)|DOM\.|DOMSnapshot\.|Accessibility\.)/.test(
      method,
    )
  )
    return /\.(enable|disable)$/.test(method) ? '' : 'read';
  return '';
}

/**
 * @param {object} deps
 * @param {(extension: { id: string }, tab: Electron.WebContents, where: { site: string, kind: string }) =>
 *   Promise<'once' | 'site' | 'no'>} deps.ask
 * @param {(id: string) => string[]} deps.allowedSites
 * @param {(id: string, site: string) => void} deps.allowSite
 */
function createPageGuard({
  ask,
  allowedSites,
  allowSite,
  fieldsOf = kindOfFields,
  now = () => Date.now(),
}) {
  const paused = new WeakSet();
  // tab -> extension id -> { site, yes } : an answer lasts for as long as the tab stays on the site
  const answers = new WeakMap();
  // tab -> { url, kind, at }
  const fields = new WeakMap();
  let log = [];

  const answersOf = (tab) => {
    if (!answers.has(tab)) answers.set(tab, new Map());
    return answers.get(tab);
  };

  async function kindOf(tab) {
    const url = tab.getURL();
    const byAddress = kindOfAddress(url);
    if (byAddress) return byAddress;
    if (!/^https?:/i.test(url)) return '';
    const known = fields.get(tab);
    if (known?.url === url && now() - known.at < FIELDS_KNOWN_MS) return known.kind;
    let kind = await fieldsOf(tab);
    // A page that does not answer could be held on purpose. What was seen there before still counts.
    if (kind === null) kind = known?.url === url ? known.kind : 'signin';
    fields.set(tab, { url, kind, at: now() });
    return kind;
  }

  const allowed = (extension, tab, site) => {
    if (allowedSites(extension.id).includes(site)) return true;
    const answer = answersOf(tab).get(extension.id);
    if (answer?.site !== site) return undefined;
    if (answer.yes === false && now() - answer.at > NO_LASTS_MS) {
      answersOf(tab).delete(extension.id);
      return undefined;
    }
    return answer.yes;
  };

  /** Resolves when the extension may go on with this page, throws when it may not. */
  async function pass(extension, tab) {
    if (paused.has(tab)) throw stopped();
    const kind = await kindOf(tab);
    if (tab.isDestroyed()) throw refused();
    if (paused.has(tab)) throw stopped();
    if (!kind) return;
    const site = siteOf(tab.getURL());
    const known = allowed(extension, tab, site);
    if (known === true) return;
    const mine = answersOf(tab);
    if (known === false) throw refused();
    let answer = mine.get(extension.id);
    if (answer?.site !== site) {
      answer = { site, yes: undefined };
      answer.wait = ask(extension, tab, { site, kind }).then(
        (said) => {
          if (said === 'site') allowSite(extension.id, site);
          answer.yes = said === 'site' || said === 'once';
          answer.at = now();
        },
        () => {
          answer.yes = false;
          answer.at = now();
        },
      );
      mine.set(extension.id, answer);
    }
    await answer.wait;
    if (tab.isDestroyed() || siteOf(tab.getURL()) !== site || !answer.yes) throw refused();
    if (paused.has(tab)) throw stopped();
  }

  /** Whether what happens on the page may be told to the extension. */
  function mayHear(extension, tab, method, params) {
    if (/^(Page|Target|Inspector)\./.test(method)) return true;
    if (paused.has(tab)) return false;
    // The first request to a bank goes out while the tab still shows the page before it.
    const asked = String(params?.request?.url || params?.response?.url || '');
    if (kindOfAddress(asked) && allowed(extension, tab, siteOf(asked)) !== true) return false;
    const url = tab.getURL();
    const known = fields.get(tab);
    const kind = kindOfAddress(url) || (known?.url === url ? known.kind : '');
    return !kind || allowed(extension, tab, siteOf(url)) === true;
  }

  function note(extension, tab, action) {
    const site = siteOf(tab.getURL());
    if (!action || !site) return;
    const time = now();
    const last = log.at(-1);
    if (
      last &&
      last.id === extension.id &&
      last.site === site &&
      last.action === action &&
      time - last.time < SAME_ACTION_MS
    ) {
      last.count += 1;
      last.time = time;
      return;
    }
    log.push({ id: extension.id, site, action, time, count: 1 });
    if (log.length > MAX_LOG) log = log.slice(-MAX_LOG);
  }

  return {
    pass,
    mayHear,
    note,
    isPaused: (tab) => paused.has(tab),
    setPaused: (tab, on) => (on ? paused.add(tab) : paused.delete(tab)),
    actions: (extensionId) => {
      const today = new Date(now()).toDateString();
      return log.filter((a) => a.id === extensionId && new Date(a.time).toDateString() === today);
    },
    forgetActions: (extensionId) => {
      log = log.filter((a) => a.id !== extensionId);
    },
  };
}

module.exports = { createPageGuard, actionOf };
