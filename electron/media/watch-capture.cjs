'use strict';

/** Runs in the page: says when the page starts and stops using the microphone or the camera. */
module.exports = function watchCapture(changed) {
  const proto = globalThis.MediaDevices?.prototype;
  if (!proto) return;
  const { apply } = Reflect;
  const live = new Set();
  let timer = 0;
  let last = '';
  const look = () => {
    for (const track of live) if (track.readyState === 'ended') live.delete(track);
    const kinds = [...live].map((track) => track.kind);
    const now = { audio: kinds.includes('audio'), video: kinds.includes('video') };
    const key = `${now.audio} ${now.video}`;
    if (key !== last) changed(now.audio, now.video);
    last = key;
    if (!live.size) {
      clearInterval(timer);
      timer = 0;
    }
  };
  proto.getUserMedia = new Proxy(proto.getUserMedia, {
    apply: async (fn, self, args) => {
      const stream = await apply(fn, self, args);
      for (const track of stream.getTracks()) live.add(track);
      timer ||= setInterval(look, 1000);
      look();
      return stream;
    },
  });
  // A copy of a track goes on after the first one ends.
  const track = globalThis.MediaStreamTrack?.prototype;
  track.clone = new Proxy(track.clone, {
    apply: (fn, self, args) => {
      const copy = apply(fn, self, args);
      if (live.has(self)) live.add(copy);
      return copy;
    },
  });
};
