import type { Tab } from '../store/types';

/** Page code: light of the film around it in the theater mode of YouTube. Four small pictures lie beside
 *  the film and take no clicks. CSS blur, masks and blend modes are left out on purpose: they made the
 *  browser compose the whole page anew on every frame of the film. */
function glow(on: boolean): void {
  type Glow = { stop: () => void };
  const w = window as unknown as { __vioGlow?: Glow };
  w.__vioGlow?.stop();
  delete w.__vioGlow;
  if (!on) return;

  const REACH = 150;
  const CHECK_MS = 125;
  /** How long the light takes to follow the film. Shorter would flicker. */
  const FOLLOW_MS = 35;
  const STRENGTH = 0.75;
  const W = 32;
  const H = 18;

  type Pixels = Uint8Array | Uint8ClampedArray;
  /** `take` gives W x H pixels of the frame that `send` saw, or null while they are on the way. */
  type Reader = { send: (video: HTMLVideoElement) => void; take: () => Pixels | null };

  // On the graphics card the film never comes down to the processor, only 32 x 18 pixels do, and
  // nothing waits for them.
  const cardReader = (): Reader | null => {
    const gl = document.createElement('canvas').getContext('webgl2', {
      failIfMajorPerformanceCaveat: true,
      powerPreference: 'low-power',
      antialias: false,
      depth: false,
    });
    if (!gl) return null;
    const program = gl.createProgram();
    const add = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    };
    add(
      gl.VERTEX_SHADER,
      `#version 300 es
      out vec2 at;
      void main() {
        at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
        gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
      }`,
    );
    add(
      gl.FRAGMENT_SHADER,
      `#version 300 es
      precision mediump float;
      uniform sampler2D film;
      in vec2 at;
      out vec4 color;
      void main() {
        vec3 sum = vec3(0.0);
        for (int y = 0; y < 4; y++)
          for (int x = 0; x < 4; x++)
            sum += texture(film, at + (vec2(x, y) - 1.5) / vec2(${W * 4}, ${H * 4})).rgb;
        color = vec4(sum / 16.0, 1.0);
      }`,
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.bindRenderbuffer(gl.RENDERBUFFER, gl.createRenderbuffer());
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER,
      gl.getParameter(gl.RENDERBUFFER_BINDING),
    );
    gl.viewport(0, 0, W, H);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gl.createBuffer());
    gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ);
    const pixels = new Uint8Array(W * H * 4);
    let sent: WebGLSync | null = null;
    return {
      send: (video) => {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        sent = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      },
      take: () => {
        if (gl.isContextLost() || !sent) throw new Error('context lost');
        if (gl.clientWaitSync(sent, 0, 0) === gl.TIMEOUT_EXPIRED) return null;
        gl.deleteSync(sent);
        sent = null;
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
        return pixels;
      },
    };
  };

  const plainReader = (): Reader | null => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const paint = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!paint) return null;
    return {
      send: (video) => paint.drawImage(video, 0, 0, W, H),
      take: () => paint.getImageData(0, 0, W, H).data,
    };
  };

  let onCard = true;
  let reader = cardReader();
  if (!reader) {
    onCard = false;
    reader = plainReader();
  }

  const light = new Float32Array(W * H * 3);
  const soft = new Float32Array(W * H * 3);
  let filled = false;

  /** Mixes the new picture into the last ones and blurs the result into `soft`. */
  const mix = (pixels: Pixels, passed: number) => {
    const part = filled ? 1 - Math.exp(-passed / FOLLOW_MS) : 1;
    filled = true;
    for (let i = 0; i < W * H; i++) {
      const r = pixels[i * 4];
      const g = pixels[i * 4 + 1];
      const b = pixels[i * 4 + 2];
      const grey = 0.3 * r + 0.59 * g + 0.11 * b;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(255, Math.max(0, grey + (pixels[i * 4 + c] - grey) * 1.4));
        light[i * 3 + c] += (v - light[i * 3 + c]) * part;
      }
    }
    soft.set(light);
    const line = new Float32Array(W);
    const blur = (start: number, step: number, count: number) => {
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = -2; k <= 2; k++)
          sum += soft[start + step * Math.min(count - 1, Math.max(0, i + k))];
        line[i] = sum / 5;
      }
      for (let i = 0; i < count; i++) soft[start + step * i] = line[i];
    };
    for (let c = 0; c < 3; c++) {
      for (let y = 0; y < H; y++) blur(y * W * 3 + c, 3, W);
      for (let x = 0; x < W; x++) blur(x * 3 + c, W * 3, H);
    }
  };

  const sides = Array.from({ length: 4 }, () => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, {
      position: 'absolute',
      zIndex: '2000',
      pointerEvents: 'none',
      display: 'none',
    });
    return { canvas, paint: canvas.getContext('2d'), x: 0, y: 0, w: 0, h: 0 };
  });
  let box = { left: 0, top: 0, width: 0, height: 0, above: 0, edge: 1, film: 0 };
  let placed = '';

  const hide = () => {
    if (!placed) return;
    placed = '';
    filled = false;
    for (const { canvas } of sides) canvas.style.display = 'none';
  };

  /** Puts the four pictures around the film. False when there is nothing to light. */
  const place = (video: HTMLVideoElement | null): boolean => {
    if (
      !video ||
      document.hidden ||
      document.fullscreenElement ||
      !document.querySelector('ytd-watch-flexy[theater]')
    )
      return false;
    const r = video.getBoundingClientRect();
    if (r.width < 200) return false;
    const page = document.documentElement;
    const left = Math.max(0, r.left - REACH);
    const right = Math.min(page.clientWidth, r.right + REACH);
    const filmTop = r.top + scrollY;
    const above = Math.min(REACH, Math.max(0, filmTop));
    const top = filmTop - above;
    const key = [left, right, filmTop, r.left, r.right, r.height, scrollX].map(Math.round).join();
    if (key === placed) return true;
    placed = key;
    box = {
      left,
      top,
      width: right - left,
      height: above + r.height + REACH,
      above,
      edge: Math.max(1, r.left - left),
      film: r.height,
    };
    const spots = [
      [left, top, right - left, above],
      [left, filmTop + r.height, right - left, REACH],
      [left, filmTop, r.left - left, r.height],
      [r.right, filmTop, right - r.right, r.height],
    ];
    spots.forEach(([x, y, width, height], i) => {
      const side = sides[i];
      const { canvas } = side;
      const seen = width >= 1 && height >= 1;
      Object.assign(side, { x, y, w: seen ? width : 0, h: height });
      if (seen) {
        canvas.width = Math.max(2, Math.ceil(width / 14));
        canvas.height = Math.max(2, Math.ceil(height / 8));
      }
      Object.assign(canvas.style, {
        display: seen ? 'block' : 'none',
        left: `${x + scrollX}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      if (!canvas.isConnected) page.append(canvas);
    });
    return true;
  };

  /** The brighter the light, the less of the page shows through, so dark stays dark and text readable. */
  const draw = () => {
    for (const { canvas, paint, x, y, w: width, h: height } of sides) {
      if (!width || !paint) continue;
      const picture = paint.createImageData(canvas.width, canvas.height);
      const out = picture.data;
      for (let j = 0, o = 0; j < canvas.height; j++) {
        const py = y - box.top + ((j + 0.5) / canvas.height) * height;
        const fadeStart = box.above + box.film * 0.8;
        const down =
          py < box.above
            ? py / box.above
            : py < fadeStart
              ? 1
              : Math.max(0, 1 - (py - fadeStart) / (box.height - fadeStart));
        const fy = Math.min(H - 1.001, Math.max(0, (py / box.height) * H - 0.5));
        const y0 = Math.floor(fy);
        for (let i = 0; i < canvas.width; i++, o += 4) {
          const px = x - box.left + ((i + 0.5) / canvas.width) * width;
          const across = Math.min(1, px / box.edge, (box.width - px) / box.edge);
          const fx = Math.min(W - 1.001, Math.max(0, (px / box.width) * W - 0.5));
          const x0 = Math.floor(fx);
          const a = (y0 * W + x0) * 3;
          const kx = fx - x0;
          const ky = fy - y0;
          let most = 1;
          for (let c = 0; c < 3; c++) {
            const upper = soft[a + c] * (1 - kx) + soft[a + 3 + c] * kx;
            const lower = soft[a + W * 3 + c] * (1 - kx) + soft[a + W * 3 + 3 + c] * kx;
            const v = upper * (1 - ky) + lower * ky;
            out[o + c] = v;
            if (v > most) most = v;
          }
          for (let c = 0; c < 3; c++) out[o + c] = (out[o + c] / most) * 255;
          out[o + 3] = most * down * across * STRENGTH;
        }
      }
      paint.putImageData(picture, 0, 0);
    }
  };

  let watched: HTMLVideoElement | null = null;
  let frameCall = 0;
  let onTheWay = false;
  let sentAt = 0;
  let litAt = 0;
  // Slow computers get the light less often instead of losing frames of the film.
  let restMs = 0;
  let last: Pixels | null = null;

  const take = (tries: number) => {
    if (!reader || !onTheWay) return;
    const start = performance.now();
    try {
      const pixels = reader.take();
      if (!pixels) {
        if (tries > 30) onTheWay = false;
        else requestAnimationFrame(() => take(tries + 1));
        return;
      }
      last = pixels;
    } catch {
      reader = onCard ? plainReader() : null;
      onCard = false;
      onTheWay = false;
      return;
    }
    onTheWay = false;
    if (!placed) return;
    mix(last, start - litAt);
    draw();
    litAt = start;
    restMs = restMs * 0.9 + (performance.now() - start) * 1.2;
  };
  const send = () => {
    if (!reader || !watched || onTheWay || watched.readyState < 2) return;
    const start = performance.now();
    if (start - sentAt < restMs) return;
    sentAt = start;
    onTheWay = true;
    try {
      reader.send(watched);
    } catch {
      onTheWay = false;
      reader = onCard ? plainReader() : null;
      onCard = false;
      return;
    }
    restMs += (performance.now() - start) * 1.2;
    if (onCard) requestAnimationFrame(() => take(0));
    else take(0);
  };
  /** Runs with every frame of the film that comes on the screen. */
  const onFrame = () => {
    frameCall = watched?.requestVideoFrameCallback(onFrame) ?? 0;
    if (placed) send();
  };

  const resized = new ResizeObserver(() => {
    if (!placed) return;
    if (!place(watched)) hide();
    else if (filled) draw();
  });
  const check = () => {
    const video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
    if (video !== watched) {
      if (watched) {
        resized.unobserve(watched);
        watched.cancelVideoFrameCallback(frameCall);
      }
      watched = video;
      if (video) {
        resized.observe(video);
        frameCall = video.requestVideoFrameCallback(onFrame);
      }
    }
    const before = placed;
    if (!place(video)) {
      hide();
      return;
    }
    if (!filled) send();
    else if (last && performance.now() - litAt > CHECK_MS && settle < 4) {
      // The film stands: bring the light to where it was going.
      settle++;
      mix(last, CHECK_MS);
      draw();
    } else {
      if (performance.now() - litAt <= CHECK_MS) settle = 0;
      if (before !== placed) draw();
    }
  };
  let settle = 0;
  const timer = setInterval(check, CHECK_MS);
  check();
  w.__vioGlow = {
    stop: () => {
      clearInterval(timer);
      resized.disconnect();
      watched?.cancelVideoFrameCallback(frameCall);
      onTheWay = false;
      placed = '';
      for (const { canvas } of sides) canvas.remove();
    },
  };
}

const isYouTube = (url: string) => /^https:\/\/(www\.)?youtube\.com\//.test(url);

export function applyCinemaGlow(
  view: { getURL: () => string; executeJavaScript: (code: string) => Promise<unknown> },
  tab: Tab,
  on: boolean,
): void {
  try {
    if (tab.mode === 'tor' || !isYouTube(view.getURL())) return;
    void view.executeJavaScript(`(${glow.toString()})(${on})`).catch(() => {});
  } catch {}
}
