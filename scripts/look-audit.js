// Runs inside Vio's window and returns what a person would call broken: text or buttons that are cut off,
// covered, outside the window, too pale, or without a name. Used by check-look.cjs.
(() => {
  const W = innerWidth;
  const H = innerHeight;
  const found = new Set();
  const CONTROL = 'button,a[href],input,select,textarea,[role=menuitem],[role=switch],[role=tab]';
  const LAYER =
    '[role=dialog],[role=menu],[class*=backdrop],[class*=overlay],[class*=popover],[class*=panel],[class*=menu]';
  // A copy that is only measured, the small picture of the window in Appearance, and things meant for nobody's eyes.
  const SKIP = '.bookmarks-bar-measure,[aria-hidden=true],.sr-only,.lw';

  const visible = (el) => {
    if (!el.checkVisibility()) return false;
    for (let x = el; x && x !== document.body; x = x.parentElement) {
      const style = getComputedStyle(x);
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false;
    }
    return true;
  };
  const nameOf = (el) =>
    (
      el.getAttribute('aria-label') ||
      el.textContent ||
      el.title ||
      el.placeholder ||
      el.labels?.[0]?.textContent ||
      document.getElementById(el.getAttribute('aria-labelledby'))?.textContent ||
      el.querySelector('img[alt]')?.alt ||
      ''
    ).trim();
  const describe = (el) => {
    const classes = [...el.classList].slice(0, 2).join('.');
    return `${el.tagName.toLowerCase()}${classes && '.' + classes} "${nameOf(el).slice(0, 30)}"`;
  };

  // The part of the window where this element can be seen. Lists that scroll may hide their rows.
  const windowOf = (el) => {
    const area = { left: 0, top: 0, right: W, bottom: H, scrollX: false, scrollY: false };
    for (let x = el.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const style = getComputedStyle(x);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        const box = x.getBoundingClientRect();
        if (/auto|scroll/.test(style.overflowX) && x.scrollWidth > x.clientWidth + 1)
          area.scrollX = true;
        if (/auto|scroll/.test(style.overflowY) && x.scrollHeight > x.clientHeight + 1)
          area.scrollY = true;
        area.left = Math.max(area.left, box.left);
        area.right = Math.min(area.right, box.right);
        area.top = Math.max(area.top, box.top);
        area.bottom = Math.min(area.bottom, box.bottom);
      }
      if (style.position === 'fixed') break;
    }
    return area;
  };

  const color = (text) => {
    const rgb = /rgba?\(([^)]+)\)/.exec(text);
    if (rgb) {
      const [r, g, b, a = 1] = rgb[1].split(/[ ,/]+/).map(Number);
      return [r, g, b, a];
    }
    const srgb = /color\(srgb ([^)]+)\)/.exec(text);
    if (!srgb) return null;
    const [r, g, b, a = 1] = srgb[1].split(/[ /]+/).map(Number);
    return [r * 255, g * 255, b * 255, a];
  };
  const over = (top, below) =>
    [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);
  const light = (c) => {
    const [r, g, b] = c.map((v) =>
      v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // Null when a picture or a gradient lies below: that cannot be judged from the styles.
  const backgroundOf = (el) => {
    const layers = [];
    for (let x = el; x; x = x.parentElement) {
      const style = getComputedStyle(x);
      if (style.backgroundImage !== 'none') {
        if (x.classList.contains('app') || x === document.documentElement) continue;
        return null;
      }
      const c = color(style.backgroundColor);
      if (!c?.[3]) continue;
      layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((below, c) => over(c, below), [20, 20, 24, 1]);
  };
  const contrast = (el) => {
    const text = color(getComputedStyle(el).color);
    const below = backgroundOf(el);
    if (!text || !below) return 21;
    let alpha = text[3];
    for (let x = el; x; x = x.parentElement) alpha *= Number(getComputedStyle(x).opacity);
    const [a, b] = [light(over([...text.slice(0, 3), alpha], below)), light(below)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  for (const el of document.querySelectorAll('#root *, body > div *')) {
    if (/^(SCRIPT|STYLE|WEBVIEW|OPTION)$/.test(el.tagName) || el.closest('svg') || el.closest(SKIP))
      continue;
    const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    const control = el.matches(CONTROL);
    if (!text && !control) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || !visible(el)) continue;
    const area = windowOf(el);
    const style = getComputedStyle(el);
    const report = (what) => found.add(`${what}: ${describe(el)}`);

    const cutX = area.scrollX ? 0 : Math.max(area.left - box.left, box.right - area.right);
    const cutY = area.scrollY ? 0 : Math.max(area.top - box.top, box.bottom - area.bottom);
    if (Math.max(cutX, cutY) > (text && cutY > cutX ? 3 : 2)) report('cut off');

    if (
      text &&
      !control &&
      el.scrollWidth > el.clientWidth + 1 &&
      /hidden|clip/.test(style.overflowX) &&
      // Dots only appear in a block: a flex or grid box simply cuts its text.
      (style.textOverflow !== 'ellipsis' || /flex|grid/.test(style.display)) &&
      !/\d/.test(style.webkitLineClamp)
    )
      report('text ends without dots');

    if (
      text &&
      style.overflowX === 'visible' &&
      !/^(inline|contents)$/.test(style.display) &&
      el.scrollWidth > el.clientWidth + 2
    )
      report('text runs out of its place');

    if (el.tagName === 'BUTTON') {
      const inside = document.createRange();
      inside.selectNodeContents(el);
      if (inside.getBoundingClientRect().height > box.height + 2) report('text does not fit');
    }

    if (control) {
      if (!nameOf(el)) report('no name');
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const seen = x > area.left && x < area.right && y > area.top && y < area.bottom;
      if (seen && style.pointerEvents !== 'none' && !el.disabled) {
        const hit = document.elementFromPoint(x, y);
        if (hit && !el.contains(hit) && !hit.closest('label')?.contains(el) && !hit.closest(LAYER))
          report(`covered by ${describe(hit)}`);
      }
    }
    if (text && contrast(el) < 3 && !el.closest('[disabled],[aria-disabled=true]'))
      report('too pale');
  }
  if (document.documentElement.scrollWidth > W + 1) found.add('the window is wider than itself');
  return JSON.stringify([...found]);
})();
