'use strict';

/**
 * Login forms on web pages. Runs in the preload's isolated world: page scripts can neither see
 * nor call anything here. The account list itself is drawn by the browser window (AutofillMenu),
 * so a page cannot cover it, make it transparent or click it, and a password reaches the page
 * only after the user picked it.
 *
 * Page → browser: ready, field, hide, key, user, submit, outcome, page.
 * Browser → page: config, menu, fill.
 */
const { ipcRenderer } = require('electron');

const OUTCOME_MS = 15_000;
/** Real links ("forgot password") are not here: they leave the form without logging in. */
const BUTTON = 'button, input[type=submit], input[type=button], input[type=image], [role=button], a:not([href]), a[href="#"], a[href^="javascript:"]';

const RE = {
  user: /user|login|log_in|e-?mail|account|konto|identif|nick|uzytkownik|telefon|phone|member|customer/,
  notUser: /search|szukaj|query|newsletter|coupon|kupon|captcha|zip|postal|kod.?poczt|comment|komentarz/,
  otp: /otp|totp|2fa|mfa|one.?time|(verif|secur|auth|sms)[a-z]*.{0,3}code|kod.{0,12}(weryf|sms|jednoraz|autoryz|uwierz)|passcode/,
  current: /current|old|exist|obecn|stare|aktualn|dotychczas/,
  fresh: /new|nowe|confirm|repeat|retype|re-?enter|again|powtorz|potwierd|ponown|second/,
  signup: /sign[\s_-]?up|regist|rejestr|create.{0,12}account|zaloz|utworz.{0,12}konto|join/,
  login: /log[\s_-]?(in|on)\b|sign[\s_-]?in|zaloguj|logowani|auth/,
};

function start() {
  const config = { autofill: false, save: false };
  /** Fields seen as passwords stay passwords after "show password" turned them into text. */
  const passwordFields = new WeakSet();
  /** @type {HTMLInputElement | null} */
  let current = null;
  let fieldTop = 0;
  let menuOpen = false;
  let menuActive = false;
  let filling = false;
  /** Field that had focus when the window lost it; coming back must not reopen the list. */
  let leftWith = null;
  let lastSubmit = '';
  let watchTimer = null;

  const send = (type, payload = {}) => ipcRenderer.sendToHost('djxxr-pw', { type, payload });

  /* ── fields ─────────────────────────────────────────────────────────── */

  const fold = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ł/g, 'l');

  const isInput = (el) => el instanceof HTMLInputElement;

  function isPassword(el) {
    if (el.type === 'password') passwordFields.add(el);
    return passwordFields.has(el);
  }

  const isText = (el) => /^(text|email|tel|number)$/.test(el.type) && !passwordFields.has(el);

  function visible(el) {
    if (!el.isConnected || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && el.checkVisibility({ visibilityProperty: true });
  }

  const autocompleteOf = (el) => fold(el.getAttribute('autocomplete')).split(/\s+/);

  function hintOf(el) {
    const attrs = ['name', 'id', 'placeholder', 'aria-label', 'title'].map((a) => el.getAttribute(a));
    const labels = el.labels ? [...el.labels].map((l) => l.textContent.slice(0, 80)) : [];
    return fold([...attrs, ...labels].join(' '));
  }

  /** Inputs under a node in page order, also inside open shadow roots. */
  function inputsIn(root) {
    const out = [];
    const walk = (node) => {
      if (isInput(node)) out.push(node);
      if (node.shadowRoot) walk(node.shadowRoot);
      for (const child of node.children || []) walk(child);
    };
    walk(root);
    return out;
  }

  /** The fields that belong together: the form, or the nearest block with a password and a text field. */
  function groupOf(field) {
    if (field.form) return [...field.form.elements].filter(isInput);
    let node = field;
    let group = [field];
    for (let i = 0; i < 20; i++) {
      const root = node.getRootNode();
      const parent = node.parentElement || (root instanceof ShadowRoot ? root.host : null);
      if (!parent || parent === document.documentElement) break;
      node = parent;
      group = inputsIn(node);
      const shown = group.filter(visible);
      if (shown.some(isPassword) && shown.some(isText)) break;
    }
    return group;
  }

  const isOtp = (el) =>
    autocompleteOf(el).includes('one-time-code') ||
    (isText(el) && RE.otp.test(hintOf(el)) && !RE.notUser.test(hintOf(el)));

  /** Visible user name field for a password: marked as one, else by its name, else the one just above. */
  function usernameField(password, group) {
    const at = group.indexOf(password);
    const before = group.filter(
      (el, i) =>
        (at < 0 || i < at) && isText(el) && visible(el) && !isOtp(el) && !RE.notUser.test(hintOf(el)),
    );
    const last = (test) => before.filter(test).pop();
    return (
      last((el) => autocompleteOf(el).includes('username')) ||
      last((el) => autocompleteOf(el).includes('email') || el.type === 'email') ||
      last((el) => RE.user.test(hintOf(el))) ||
      before.pop() ||
      null
    );
  }

  function formHint(field) {
    const form = field.form;
    if (!form) return '';
    const buttons = [...form.querySelectorAll('button, input[type=submit]')]
      .slice(0, 6)
      .map((b) => (b.textContent || b.value || '').slice(0, 40));
    return fold(
      [form.id, form.getAttribute('name'), form.className, form.getAttribute('action'), ...buttons].join(' '),
    );
  }

  /** 'login' = fill a saved password, 'new' = suggest a strong one. */
  function passwordKind(field, group) {
    const ac = autocompleteOf(field);
    if (ac.includes('current-password')) return 'login';
    if (ac.includes('new-password')) return 'new';
    const hint = hintOf(field);
    if (RE.current.test(hint)) return 'login';
    const all = group.filter((el) => isPassword(el) && visible(el));
    if (all.length >= 3 && all[0] === field) return 'login';
    if (all.length >= 2 || RE.fresh.test(hint)) return 'new';
    const form = formHint(field);
    const page = fold(location.pathname);
    if (RE.login.test(form)) return 'login';
    return RE.signup.test(form) || (!form && RE.signup.test(page)) ? 'new' : 'login';
  }

  /** First step of a two-step login: a user name field alone on a login page. */
  function isLoginStep(field, group) {
    const ac = autocompleteOf(field);
    if (ac.includes('username') || ac.includes('webauthn')) return true;
    const hint = hintOf(field);
    if (!RE.user.test(hint) && field.type !== 'email' && !ac.includes('email')) return false;
    if (RE.notUser.test(hint)) return false;
    if (group.filter((el) => isText(el) && visible(el)).length > 2) return false;
    const where = `${formHint(field)} ${fold(location.hostname)} ${fold(location.pathname)}`;
    return RE.login.test(where) || /login|konto|account/.test(where);
  }

  /** @returns {{ kind: 'login' | 'new' | 'otp', step: 'user' | 'password' | 'otp' } | null} */
  function describe(field) {
    if (!visible(field) || field.readOnly) return null;
    if (isPassword(field)) return { kind: passwordKind(field, groupOf(field)), step: 'password' };
    if (!isText(field)) return null;
    if (isOtp(field)) return { kind: 'otp', step: 'otp' };
    const group = groupOf(field);
    const password = group.find((el) => isPassword(el) && visible(el));
    if (password) {
      const fits = usernameField(password, group) === field;
      return fits && passwordKind(password, group) === 'login' ? { kind: 'login', step: 'user' } : null;
    }
    return isLoginStep(field, group) ? { kind: 'login', step: 'user' } : null;
  }

  /* ── suggestions ────────────────────────────────────────────────────── */

  function hide() {
    if (!current) return;
    current = null;
    menuOpen = false;
    menuActive = false;
    send('hide');
  }

  function offer(field) {
    if (!config.autofill || filling) return;
    const what = describe(field);
    // A password being typed by hand needs no list over it.
    if (!what || (what.step === 'password' && field.value)) {
      hide();
      return;
    }
    current = field;
    const r = field.getBoundingClientRect();
    fieldTop = r.y;
    const group = what.kind === 'new' ? groupOf(field) : [];
    send('field', {
      ...what,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      typed: what.step === 'user' ? field.value : '',
      username: what.kind === 'new' ? usernameField(field, group)?.value || '' : '',
      maxLength: what.kind === 'new' && field.maxLength > 0 ? field.maxLength : 0,
    });
  }

  const targetOf = (e) => {
    const el = e.composedPath()[0];
    return isInput(el) ? el : null;
  };

  function focusedElement() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  window.addEventListener('blur', (e) => {
    if (e.target === window) leftWith = focusedElement();
  });
  window.addEventListener(
    'focusin',
    (e) => {
      const el = targetOf(e);
      if (el) isPassword(el);
      const back = el && el === leftWith;
      leftWith = null;
      // Focus set by the page before the user did anything is not a question for passwords.
      if (el && !back && navigator.userActivation.hasBeenActive) offer(el);
    },
    true,
  );
  window.addEventListener(
    'focusout',
    () => {
      // A click on the list moves focus to the browser window; only leaving the field closes it.
      setTimeout(() => {
        if (current && document.hasFocus() && focusedElement() !== current) hide();
      }, 0);
    },
    true,
  );
  window.addEventListener(
    'mousedown',
    (e) => {
      const el = targetOf(e);
      if (!e.isTrusted) return;
      if (el && el === focusedElement()) offer(el);
      else if (current && el !== current) hide();
    },
    true,
  );
  window.addEventListener(
    'input',
    (e) => {
      const el = targetOf(e);
      if (el && !filling && el === focusedElement() && (el === current || !el.value)) offer(el);
    },
    true,
  );
  window.addEventListener(
    'scroll',
    () => {
      // Carousels and chat boxes scroll all the time; only a moved field matters.
      if (current && Math.abs(current.getBoundingClientRect().y - fieldTop) > 4) hide();
    },
    { capture: true, passive: true },
  );
  window.addEventListener('resize', hide, { passive: true });
  window.addEventListener('pagehide', hide);

  /* ── logins the user typed ──────────────────────────────────────────── */

  function visiblePassword() {
    const all = document.querySelectorAll('input[type=password]');
    return [...all].find(visible) || null;
  }

  /** The login succeeded when its password field goes away (pages that log in without reloading). */
  function watchOutcome(field) {
    clearInterval(watchTimer);
    const until = Date.now() + OUTCOME_MS;
    let gone = 0;
    watchTimer = setInterval(() => {
      gone = visible(field) || visiblePassword() ? 0 : gone + 1;
      if (gone >= 2) send('outcome', { ok: true });
      if (gone >= 2 || Date.now() > until) clearInterval(watchTimer);
    }, 400);
  }

  function hiddenUsername(group) {
    return group.find(
      (el) =>
        el.value &&
        !isPassword(el) &&
        /^(text|email|hidden)$/.test(el.type) &&
        (autocompleteOf(el).includes('username') || el.type === 'email' || /^(user(name)?|login|email)$/.test(fold(el.name))),
    );
  }

  function capture(field) {
    if (!config.save || !field?.isConnected) return;
    const group = groupOf(field);
    const filled = group.filter((el) => isPassword(el) && el.value);
    if (!filled.length) {
      if (isText(field) && field.value && describe(field)?.step === 'user') {
        send('user', { username: field.value });
      }
      return;
    }
    const twice = filled.find((el, i) => filled.slice(0, i).some((p) => p.value === el.value));
    const chosen = twice || filled[filled.length - 1];
    const fresh = filled.length > 1 || passwordKind(chosen, group) === 'new';
    // The first password of a "change password" form belongs to an account we may already know.
    const shown = usernameField(filled[0], group);
    const username = shown?.value || hiddenUsername(group)?.value || '';
    const key = JSON.stringify([username, chosen.value]);
    if (key === lastSubmit) return;
    lastSubmit = key;
    setTimeout(() => {
      lastSubmit = '';
    }, 2500);
    send('submit', {
      origin: location.origin,
      username: username.trim(),
      password: chosen.value,
      fresh,
    });
    watchOutcome(chosen);
  }

  /** Last login field the user was in: the button that sends the form is often outside of it. */
  let lastField = null;
  window.addEventListener(
    'focusin',
    (e) => {
      const el = targetOf(e);
      if (el && (isPassword(el) || isText(el))) lastField = el;
    },
    true,
  );
  window.addEventListener(
    'submit',
    (e) => {
      const form = e.composedPath()[0];
      if (!(form instanceof HTMLFormElement)) return;
      const field = [...form.elements].find((el) => isInput(el) && isPassword(el) && el.value);
      capture(field || (lastField?.form === form ? lastField : null));
    },
    true,
  );
  window.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !lastField) return;
      const button = e
        .composedPath()
        .slice(0, 6)
        .some((n) => n instanceof Element && n.matches(BUTTON));
      if (button) capture(lastField);
    },
    true,
  );

  /* ── keyboard ───────────────────────────────────────────────────────── */

  window.addEventListener(
    'keydown',
    (e) => {
      const el = targetOf(e);
      if (!e.isTrusted || !el) return;
      const keys = menuActive ? ['ArrowDown', 'ArrowUp', 'Escape', 'Enter'] : ['ArrowDown', 'ArrowUp', 'Escape'];
      if (menuOpen && el === current && keys.includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        send('key', { key: e.key });
        return;
      }
      if (e.key === 'ArrowDown' && !menuOpen && !el.value) offer(el);
      if (e.key === 'Enter') capture(el);
    },
    true,
  );

  /* ── filling ────────────────────────────────────────────────────────── */

  /**
   * Set from the isolated world, `value` is the browser's own setter, so frameworks that wrap
   * it on the page side (React, Vue) see a real change when the events arrive.
   */
  function setValue(el, value) {
    el.focus();
    const init = { bubbles: true, composed: true };
    el.dispatchEvent(new KeyboardEvent('keydown', { ...init, key: 'Unidentified' }));
    el.value = value;
    el.dispatchEvent(new InputEvent('input', { ...init, inputType: 'insertReplacementText', data: value }));
    el.dispatchEvent(new KeyboardEvent('keyup', { ...init, key: 'Unidentified' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillOtp(field, code) {
    const boxes = groupOf(field).filter((el) => visible(el) && el.maxLength === 1);
    if (field.maxLength === 1 && boxes.length === code.length) {
      boxes.forEach((box, i) => setValue(box, code[i]));
    } else {
      setValue(field, code);
    }
  }

  function fill(msg) {
    const field = current;
    // The page may have changed since the user picked the account.
    if (!field || !field.isConnected || msg.origin !== location.origin) return;
    if (field.form && /^http:/i.test(field.form.action)) return;
    const group = groupOf(field);
    filling = true;
    try {
      if (msg.what === 'otp') {
        fillOtp(field, String(msg.code));
      } else if (msg.what === 'new') {
        const targets = group.filter(
          (el) => isPassword(el) && visible(el) && (el === field || passwordKind(el, group) === 'new'),
        );
        for (const el of targets) setValue(el, msg.password);
      } else {
        const password = isPassword(field)
          ? field
          : group.find((el) => isPassword(el) && visible(el) && passwordKind(el, group) === 'login');
        const user = isPassword(field) ? usernameField(field, group) : field;
        if (user && !user.readOnly && msg.username) setValue(user, msg.username);
        if (password) setValue(password, msg.password);
      }
    } finally {
      filling = false;
      lastField = field;
      current = null;
      menuOpen = false;
    }
  }

  ipcRenderer.on('djxxr-pw-cmd', (_e, msg) => {
    if (msg?.type === 'config') {
      config.autofill = msg.autofill === true;
      config.save = msg.save === true;
      if (!config.autofill) hide();
    } else if (msg?.type === 'menu') {
      menuOpen = msg.open === true;
      menuActive = menuOpen && msg.active === true;
      if (!menuOpen && msg.done) current = null;
    } else if (msg?.type === 'fill') {
      fill(msg);
    }
  });

  /** A page that still asks for the password after a login means that the login failed. */
  function reportPage() {
    const check = (final) => {
      const passwordForm = Boolean(visiblePassword());
      if (!passwordForm || final) send('page', { passwordForm });
      else setTimeout(() => check(true), 1800);
    };
    setTimeout(() => check(false), 700);
  }

  send('ready');
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', reportPage, { once: true });
  } else {
    reportPage();
  }
}

if (window === window.top && location.protocol === 'https:') start();
