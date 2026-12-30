'use strict';

const assert = require('node:assert/strict');
const preferDevices = require('../electron/media/prefer-devices.cjs');

const list = [
  { kind: 'videoinput', deviceId: 'v1', label: 'Cam 1' },
  { kind: 'videoinput', deviceId: 'v2', label: 'Cam 2' },
  { kind: 'audioinput', deviceId: 'a1', label: 'Mic 1' },
  { kind: 'audioinput', deviceId: 'a2', label: 'Mic 2' },
];

function browser({ named = true, busy = '' } = {}) {
  const asked = [];
  let allowed = named;
  class MediaDevices {
    async enumerateDevices() {
      return allowed ? list : list.map((d) => ({ ...d, deviceId: '', label: '' }));
    }
    async getUserMedia(c) {
      if (!c?.audio && !c?.video) throw new TypeError('nothing asked');
      asked.push(c);
      allowed = true;
      const tracks = ['audio', 'video']
        .filter((k) => c[k])
        .map((kind) => {
          const id = c[kind].deviceId?.exact;
          if (id && (id === busy || !list.some((d) => d.deviceId === id))) throw new Error('busy');
          const device = list.find((d) => d.kind.startsWith(kind) && (!id || d.deviceId === id));
          return {
            kind,
            label: device.label,
            stopped: false,
            stop() {
              this.stopped = true;
            },
          };
        });
      return { getTracks: () => tracks };
    }
  }
  globalThis.MediaDevices = MediaDevices;
  return { devices: new MediaDevices(), asked };
}
const names = (s) => s.getTracks().map((t) => t.label);

(async () => {
  const both = { audio: 'Mic 2', video: 'Cam 2' };
  let b = browser();
  preferDevices(both);
  assert.deepEqual(names(await b.devices.getUserMedia({ audio: true, video: { width: 640 } })), [
    'Mic 2',
    'Cam 2',
  ]);
  assert.equal(b.asked[0].video.width, 640);
  assert.deepEqual(names(await b.devices.getUserMedia({ video: { deviceId: 'default' } })), [
    'Cam 2',
  ]);
  assert.deepEqual(names(await b.devices.getUserMedia({ video: { deviceId: { exact: 'v1' } } })), [
    'Cam 1',
  ]);
  assert.deepEqual(
    names(await b.devices.getUserMedia({ video: { deviceId: 'v1' }, audio: true })),
    ['Mic 2', 'Cam 1'],
  );
  assert.deepEqual(names(await b.devices.getUserMedia({ video: { deviceId: 'gone' } })), ['Cam 1']);
  await assert.rejects(b.devices.getUserMedia({}), TypeError);
  await assert.rejects(b.devices.getUserMedia(), TypeError);

  b = browser({ named: false });
  preferDevices(both);
  assert.deepEqual(
    names(await b.devices.getUserMedia({ video: true })),
    ['Cam 2'],
    'after the question',
  );
  assert.equal(b.asked.length, 2);

  b = browser({ busy: 'v2' });
  preferDevices(both);
  assert.deepEqual(
    names(await b.devices.getUserMedia({ video: true })),
    ['Cam 1'],
    'taken by a program',
  );

  b = browser();
  preferDevices({ audio: '', video: 'Unplugged' });
  assert.deepEqual(names(await b.devices.getUserMedia({ audio: true, video: true })), [
    'Mic 1',
    'Cam 1',
  ]);
  delete globalThis.MediaDevices;
  preferDevices(both);
  console.log('prefer-devices.test.cjs OK');
})();
