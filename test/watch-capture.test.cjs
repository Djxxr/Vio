'use strict';

const assert = require('node:assert/strict');
const watchCapture = require('../electron/media/watch-capture.cjs');

class MediaStreamTrack {
  constructor(kind) {
    this.kind = kind;
    this.readyState = 'live';
  }
  stop() {
    this.readyState = 'ended';
  }
  clone() {
    return new MediaStreamTrack(this.kind);
  }
}
class MediaDevices {
  async getUserMedia(c) {
    if (c.refuse) throw new Error('NotAllowedError');
    const tracks = ['audio', 'video'].filter((k) => c[k]).map((k) => new MediaStreamTrack(k));
    return { getTracks: () => tracks };
  }
}
Object.assign(globalThis, { MediaDevices, MediaStreamTrack });
const said = [];
let tick;
globalThis.setInterval = (fn) => ((tick = fn), 1);
globalThis.clearInterval = () => (tick = null);

(async () => {
  watchCapture((audio, video) => said.push(`${audio} ${video}`));
  const devices = new MediaDevices();
  await assert.rejects(devices.getUserMedia({ refuse: true }));
  assert.equal(said.length, 0);

  const call = await devices.getUserMedia({ audio: true, video: true });
  assert.deepEqual(said, ['true true']);
  const [mic, camera] = call.getTracks();
  const copy = mic.clone();
  camera.stop();
  mic.stop();
  tick();
  assert.equal(said.at(-1), 'true false', 'a copy still listens');
  copy.stop();
  tick();
  assert.equal(said.at(-1), 'false false');
  assert.equal(tick, null, 'nothing runs when nothing is used');
  console.log('watch-capture.test.cjs OK');
})();
