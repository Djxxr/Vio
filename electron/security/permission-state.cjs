'use strict';

/**
 * Runs in the page. Electron knows only "allowed" and "denied", so a page was told "denied" before anybody
 * was asked, and hid its own button. Here it hears "not decided yet", as in every other browser.
 */
module.exports = function honestPermissions(refused, notificationClicked) {
  // Taken before the page runs, so that it cannot put its own ones here.
  const { apply, construct } = Reflect;
  const open = new Set(
    ['notifications', 'camera', 'microphone', 'geolocation', 'clipboard-read', 'midi'].filter(
      (name) => !refused.includes(name),
    ),
  );
  const names = new WeakMap();
  const wrap = (owner, name, kind, handler) => {
    const old = owner && Object.getOwnPropertyDescriptor(owner, name);
    if (typeof old?.[kind] !== 'function') return;
    Object.defineProperty(owner, name, {
      ...old,
      [kind]: new Proxy(old[kind], { apply: handler }),
    });
  };

  wrap(globalThis.Permissions?.prototype, 'query', 'value', async (fn, self, args) => {
    const status = await apply(fn, self, args);
    names.set(status, args[0]?.name);
    return status;
  });
  wrap(globalThis.PermissionStatus?.prototype, 'state', 'get', (fn, self, args) => {
    const state = apply(fn, self, args);
    return state === 'denied' && open.has(names.get(self)) ? 'prompt' : state;
  });
  wrap(globalThis.Notification, 'permission', 'get', (fn, self, args) => {
    const state = apply(fn, self, args);
    return state === 'denied' && open.has('notifications') ? 'default' : state;
  });
  wrap(globalThis.Notification, 'requestPermission', 'value', async (fn, self, args) => {
    const state = await apply(fn, self, args);
    open.delete('notifications');
    return state;
  });

  const Notice = globalThis.Notification;
  if (!Notice) return;
  // A click on a notification brings its tab to the front. Only a real click counts.
  const listen = globalThis.EventTarget.prototype.addEventListener;
  const watch = (notice) => {
    const clicked = (e) => e.isTrusted && notificationClicked();
    apply(listen, notice, ['click', clicked]);
    return notice;
  };
  const Watched = new Proxy(Notice, {
    construct: (target, args, self) =>
      watch(construct(target, args, self === Watched ? target : self)),
  });
  Notice.prototype.constructor = Watched;
  Object.defineProperty(globalThis, 'Notification', {
    ...Object.getOwnPropertyDescriptor(globalThis, 'Notification'),
    value: Watched,
  });

  // Electron accepts these two, shows nothing and never answers. The page's own kind works.
  const shown = new Set();
  const worker = globalThis.ServiceWorkerRegistration?.prototype;
  wrap(worker, 'showNotification', 'value', async (_fn, _self, [title, options]) => {
    if (Notice.permission !== 'granted') throw new TypeError('No notification permission');
    const { actions: _actions, ...rest } = options || {};
    const notice = watch(new Notice(title, rest));
    shown.add(notice);
    apply(listen, notice, ['close', () => shown.delete(notice)]);
  });
  wrap(worker, 'getNotifications', 'value', async (_fn, _self, [filter]) =>
    [...shown].filter((n) => !filter?.tag || n.tag === filter.tag),
  );
};
