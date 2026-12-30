'use strict';

const assert = require('node:assert/strict');
const honest = require('../electron/security/permission-state.cjs');

const real = { notifications: 'denied', camera: 'denied', 'local-fonts': 'denied' };
class PermissionStatus extends EventTarget {
  #name;
  constructor(name) {
    super();
    this.#name = name;
  }
  get state() {
    return real[this.#name] ?? 'denied';
  }
}
class Permissions {
  async query(what) {
    if (!what?.name) throw new TypeError('name');
    return new PermissionStatus(what.name);
  }
}
class Notification extends EventTarget {
  static get permission() {
    return real.notifications;
  }
  static async requestPermission() {
    return real.notifications;
  }
  constructor(title, options = {}) {
    super();
    if (options.actions) throw new TypeError('actions');
    this.title = title;
    this.tag = options.tag;
  }
}
class ServiceWorkerRegistration {
  async showNotification() {}
  getNotifications() {
    return new Promise(() => {});
  }
}
Object.assign(globalThis, { PermissionStatus, Permissions, ServiceWorkerRegistration });
Object.defineProperty(globalThis, 'Notification', { value: Notification, configurable: true });

(async () => {
  let clicks = 0;
  honest(['camera'], () => clicks++);
  const state = async (name) => (await new Permissions().query({ name })).state;

  assert.equal(await state('notifications'), 'prompt');
  assert.equal(await state('camera'), 'denied', 'refused for good');
  assert.equal(await state('local-fonts'), 'denied', 'nobody would be asked about it');
  await assert.rejects(new Permissions().query({}), TypeError);

  const Page = globalThis.Notification;
  assert.equal(Page.permission, 'default');
  assert.equal(await Page.requestPermission(), 'denied');
  assert.equal(Page.permission, 'denied', 'known once somebody answered');

  const worker = new ServiceWorkerRegistration();
  await assert.rejects(worker.showNotification('x'), TypeError);
  real.notifications = 'granted';
  assert.equal(Page.permission, 'granted');
  const notice = new Page('Hi');
  assert.ok(notice instanceof Page && notice instanceof Notification);
  notice.dispatchEvent(new Event('click'));
  assert.equal(clicks, 0, 'a page cannot click for the person');
  await worker.showNotification('From a worker', { tag: 'a', actions: [{ action: 'x' }] });
  assert.equal((await worker.getNotifications({ tag: 'a' })).length, 1);
  assert.equal((await worker.getNotifications({ tag: 'b' })).length, 0);
  console.log('permission-state.test.cjs OK');
})();
