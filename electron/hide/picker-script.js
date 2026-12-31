// Runs in the page, in a world of its own: shows which element is going to be hidden and finds a name for it
// that will still fit the next time. The buttons are in the window of Vio, out of the reach of the page.
(() => {
  if (Object.hasOwn(globalThis, 'vioHide')) return;
  let now = null;
  let inner = [];
  let box = null;
  let frame = null;

  const usable = (el) =>
    el instanceof Element && el !== document.body && el !== document.documentElement;
  const sameBox = (a, b) => {
    const p = a.getBoundingClientRect();
    const q = b.getBoundingClientRect();
    return ['left', 'top', 'width', 'height'].every((k) => Math.abs(p[k] - q[k]) < 2);
  };

  function draw() {
    if (!box || !now) return;
    if (!now.isConnected) return stop();
    const r = now.getBoundingClientRect();
    box.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;
      box-sizing:border-box;border:2px solid #7c6cf0;background:rgba(124,108,240,.22);border-radius:4px`;
    frame = requestAnimationFrame(draw);
  }

  function pick(el) {
    // Text inside a link, the drawing inside an icon: the whole thing is meant.
    const whole = el?.closest?.('svg, picture, button');
    el = whole || el;
    if (!usable(el)) return false;
    now = el;
    inner = [];
    return true;
  }

  const onClick = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') pick(document.elementFromPoint(e.clientX, e.clientY));
  };
  const EVENTS = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'];

  function start(x, y) {
    stop();
    if (!pick(document.elementFromPoint(x, y))) return false;
    const holder = document.createElement('div');
    holder.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
    box = document.createElement('div');
    holder.attachShadow({ mode: 'closed' }).append(box);
    document.documentElement.append(holder);
    box.holder = holder;
    for (const name of EVENTS) window.addEventListener(name, onClick, true);
    draw();
    return true;
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    for (const name of EVENTS) window.removeEventListener(name, onClick, true);
    box?.holder.remove();
    box = null;
    frame = null;
    now = null;
    inner = [];
  }

  function bigger() {
    let up = now?.parentElement;
    while (usable(up) && sameBox(up, now) && usable(up.parentElement)) up = up.parentElement;
    if (!usable(up)) return false;
    inner.push(now);
    now = up;
    return true;
  }

  function smaller() {
    const back = inner.pop();
    if (back) now = back;
    else {
      const down = [...(now?.children || [])]
        .filter((el) => el.getClientRects().length)
        .sort((a, b) => b.offsetHeight * b.offsetWidth - a.offsetHeight * a.offsetWidth)[0];
      if (!down) return false;
      now = down;
    }
    return true;
  }

  // Names made by a machine change with every version of the page.
  const lasting = (name) =>
    /^[a-z][\w-]{1,40}$/i.test(name) &&
    !/\d{3,}|^(css|sc|jsx|emotion|svelte|_)-?|__[\w-]{5}$|[a-z]\d[a-z]\d|^(active|open|visible|show|shown|hover|focus|is-|has-|js-)/i.test(
      name,
    ) &&
    !(/[a-z][A-Z]/.test(name) && /\d/.test(name));
  const matches = (selector) => {
    try {
      return document.querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  };

  function step(el) {
    const tag = CSS.escape(el.localName);
    const classes = [...el.classList]
      .filter(lasting)
      .slice(0, 3)
      .map((c) => `.${CSS.escape(c)}`);
    const like = tag + classes.join('');
    const twins = [...(el.parentElement?.children || [])].filter(
      (x) => x.localName === el.localName,
    );
    if (classes.length && twins.filter((x) => x.matches(like)).length === 1) return like;
    return twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(el) + 1})` : like;
  }

  function nameOf(el) {
    if (el.id && lasting(el.id) && matches(`#${CSS.escape(el.id)}`) === 1)
      return `#${CSS.escape(el.id)}`;
    const path = [];
    for (let at = el; usable(at) && path.length < 12; at = at.parentElement) {
      if (at !== el && at.id && lasting(at.id)) {
        path.unshift(`#${CSS.escape(at.id)}`);
        break;
      }
      path.unshift(step(at));
      const short = path.join(' > ');
      if (path.length > 1 && /[.#]/.test(short) && matches(short) === 1) return short;
    }
    const whole = path.join(' > ');
    return path.length && !path[0].startsWith('#') ? `body > ${whole}` : whole;
  }

  /** The name of the element, and whether it had stopped the page from scrolling. */
  function take() {
    if (!now) return null;
    let selector = nameOf(now);
    if (matches(selector) !== 1) selector = nameOf(now).replace(/^body > /, '');
    if (!matches(selector)) return null;
    const r = now.getBoundingClientRect();
    const covers = r.width * r.height > innerWidth * innerHeight * 0.2;
    const held = [document.documentElement, document.body].some((el) =>
      /hidden|clip/.test(getComputedStyle(el).overflowY),
    );
    const above = (el) => {
      for (let at = el; usable(at); at = at.parentElement)
        if (getComputedStyle(at).position === 'fixed') return true;
      return false;
    };
    const unlock = held && (covers || above(now));
    const label = (now.innerText || now.getAttribute('alt') || now.getAttribute('aria-label') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    stop();
    return { selector, unlock, label };
  }

  globalThis.vioHide = { start, bigger, smaller, take, stop };
})();
