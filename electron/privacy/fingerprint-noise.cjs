'use strict';

/**
 * Runs inside the page (it is sent there as text), so it must not use anything from outside. The same
 * site sees the same small changes until Vio is closed; another site sees different ones.
 */
function fingerprintNoise(seed, realm) {
  const done = new WeakSet();
  function random(start) {
    let x = (seed ^ start) >>> 0 || 1;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  }

  // Only on edges and gradients: a flat area read back must stay exact, tools and games rely on it.
  function touchPixels(data, width) {
    const total = data.length >> 2;
    if (total < 64 || total > 33554432) return;
    const next = random(Math.imul(total, 31) + width);
    for (let i = Math.min(2048, total); i > 0; i--) {
      const p = Math.floor(next() * (total - 1)) * 4;
      const channel = p + Math.floor(next() * 3);
      if (data[p + 3] === 255 && data[channel] !== data[channel + 4]) data[channel] ^= 1;
    }
  }

  const originals = new WeakMap();
  function apply(win) {
    if (!win || done.has(win)) return;
    done.add(win);
    const wrap = (proto, name, handler) => {
      const d = proto && Object.getOwnPropertyDescriptor(proto, name);
      if (!d) return;
      const key = d.get ? 'get' : 'value';
      if (typeof d[key] !== 'function') return;
      const wrapped = new Proxy(d[key], {
        apply: (target, self, args) => handler(() => Reflect.apply(target, self, args), self, args),
      });
      originals.set(wrapped, d[key]);
      Object.defineProperty(proto, name, { ...d, [key]: wrapped });
    };
    // The changed functions print like the built-in ones.
    const print = win.Function?.prototype.toString;
    wrap(win.Function?.prototype, 'toString', (call, self) =>
      originals.has(self) ? Reflect.apply(print, originals.get(self), []) : call(),
    );
    const context = win.CanvasRenderingContext2D?.prototype;
    const read = context?.getImageData;
    const put = context?.putImageData;
    const draw = context?.drawImage;
    const context2d = win.HTMLCanvasElement?.prototype.getContext;

    /** A changed copy: the picture on the page stays as it was drawn. */
    function changedCopy(canvas) {
      const { width, height } = canvas;
      if (!width || !height || width * height > 16777216) return null;
      const copy = win.document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const ctx = Reflect.apply(context2d, copy, ['2d']);
      if (!ctx) return null;
      Reflect.apply(draw, ctx, [canvas, 0, 0]);
      const image = Reflect.apply(read, ctx, [0, 0, width, height]);
      touchPixels(image.data, width);
      Reflect.apply(put, ctx, [image, 0, 0]);
      return copy;
    }
    for (const name of ['toDataURL', 'toBlob']) {
      const proto = win.HTMLCanvasElement?.prototype;
      const original = proto?.[name];
      wrap(proto, name, (call, self, args) => {
        let copy = null;
        try {
          copy = changedCopy(self);
        } catch {
          // A picture from another site: the original call throws the error the page expects.
        }
        return copy ? Reflect.apply(original, copy, args) : call();
      });
    }
    for (const owner of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) {
      wrap(win[owner]?.prototype, 'getImageData', (call) => {
        const image = call();
        if (image?.data instanceof win.Uint8ClampedArray) touchPixels(image.data, image.width);
        return image;
      });
    }
    for (const owner of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      const proto = win[owner]?.prototype;
      wrap(proto, 'readPixels', (call, self, args) => {
        const result = call();
        const pixels = args[6];
        if (pixels instanceof win.Uint8Array) touchPixels(pixels, args[2]);
        return result;
      });
      wrap(proto, 'getParameter', (call, self, args) => {
        const value = call();
        if (args[0] === 37445) return value && 'Google Inc. (Intel)';
        if (args[0] === 37446) {
          return value && 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)';
        }
        return value;
      });
    }

    const heard = new WeakSet();
    const touchSound = (samples) => {
      if (!samples || heard.has(samples)) return;
      heard.add(samples);
      const next = random(samples.length);
      for (let i = Math.min(512, samples.length); i > 0; i--) {
        samples[Math.floor(next() * samples.length)] *= 1 + (next() - 0.5) * 1e-6;
      }
    };
    // Only what was computed without sound (a fingerprint trick): a recording is never touched.
    const computed = new WeakSet();
    wrap(win.OfflineAudioContext?.prototype, 'startRendering', (call) =>
      call().then((buffer) => {
        computed.add(buffer);
        return buffer;
      }),
    );
    wrap(win.AudioBuffer?.prototype, 'getChannelData', (call, self) => {
      const samples = call();
      if (computed.has(self)) touchSound(samples);
      return samples;
    });
    for (const name of ['getFloatFrequencyData', 'getFloatTimeDomainData']) {
      wrap(win.AnalyserNode?.prototype, name, (call, self, args) => {
        const result = call();
        const next = random(name.length);
        const samples = args[0];
        for (let i = 0; i < 8 && samples?.length; i++) {
          samples[Math.floor(next() * samples.length)] += (next() - 0.5) * 1e-6;
        }
        return result;
      });
    }

    const nav = win.Navigator?.prototype;
    wrap(nav, 'hardwareConcurrency', (call) => call() && 8);
    wrap(nav, 'deviceMemory', (call) => call() && 8);

    // An empty frame would hand out untouched copies of all of the above.
    for (const name of ['contentWindow', 'contentDocument']) {
      wrap(win.HTMLIFrameElement?.prototype, name, (call) => {
        const value = call();
        try {
          apply(name === 'contentWindow' ? value : value?.defaultView);
        } catch {
          // A frame from another site cannot be reached from here, it gets its own copy.
        }
        return value;
      });
    }
  }
  apply(realm || window);
}

module.exports = { fingerprintNoise };
