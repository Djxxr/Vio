// Runs next to the page, in a world its scripts cannot reach. It only reads and writes text: a
// translation never becomes markup.
(() => {
  if (Object.hasOwn(globalThis, 'vioTranslate')) return;

  const SKIP =
    'script,style,noscript,template,textarea,select,iframe,object,video,audio,canvas,svg,math,code,pre,kbd,samp,[contenteditable=""],[contenteditable="true"],[translate="no"],.notranslate';
  const PLAIN = /https?:\/\/[^\s]+|[^\s@]+@[^\s@]+\.[^\s@]+/g;
  const WORD = /\p{L}{2}/u;
  const BATCH_CHARS = 2500;
  const BATCH_UNITS = 24;
  const PAGE_CHARS = 1_500_000;
  const UNIT_CHARS = 8000;

  // A form answers with its fields: <input name="children"> would stand in for form.children.
  const get = (proto, name) => {
    const { get: read } = Object.getOwnPropertyDescriptor(proto, name);
    return (node) => read.call(node);
  };
  const childNodes = get(Node.prototype, 'childNodes');
  const nodeType = get(Node.prototype, 'nodeType');
  const parentNode = get(Node.prototype, 'parentNode');
  const parentElement = get(Node.prototype, 'parentElement');
  const isConnected = get(Node.prototype, 'isConnected');
  const children = get(Element.prototype, 'children');
  const tagName = get(Element.prototype, 'tagName');
  const shadowRoot = get(Element.prototype, 'shadowRoot');
  const { insertBefore, contains } = Node.prototype;
  const { matches, closest, getAttribute, getBoundingClientRect } = Element.prototype;
  const hint = (el) => (el instanceof HTMLInputElement ? el.placeholder : '');

  let to = '';
  let on = false;
  let sent = 0;
  let nextId = 1;
  let wake = null;
  let units = new Map(); // element -> units in it
  const ready = new Set();
  const waiting = new Map(); // id -> unit
  const ours = new WeakMap(); // text node -> what the translation put there
  const undo = [];
  let title = null;

  const seen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        seen.unobserve(e.target);
        for (const u of units.get(e.target) || []) ready.add(u);
      }
      if (ready.size) wake?.();
    },
    { rootMargin: '500px 0px' },
  );

  const isInline = (el) => /^(inline|contents)/.test(getComputedStyle(el).display);
  const untouched = (el) => matches.call(el, SKIP);
  const isAtom = (el) => untouched(el) || /^(IMG|BR|INPUT|BUTTON|PICTURE|WBR)$/.test(tagName(el));
  const flat = (el) =>
    isAtom(el) ||
    [...children(el)].every((c) => (isAtom(c) || isInline(c)) && !shadowRoot(c) && flat(c));

  function visit(el) {
    if (untouched(el)) return;
    const lang = getAttribute.call(el, 'lang');
    if (lang && el !== document.documentElement && lang.toLowerCase().split('-')[0] === to) return;
    if (shadowRoot(el)) {
      watch(shadowRoot(el));
      visitChildren(shadowRoot(el), el);
    }
    visitChildren(el, el);
  }

  function visitChildren(parent, place) {
    let run = [];
    const flush = () => {
      const nodes = run;
      run = [];
      const texts = nodes.flatMap(textsIn);
      const fresh = texts.filter((n) => WORD.test(n.data) && ours.get(n) !== n.data);
      if (fresh.length) add(place, { parent, nodes });
    };
    for (const child of childNodes(parent)) {
      if (WORD.test(hint(child)) && !ours.has(child))
        add(child, { el: child, attr: 'placeholder' });
      if (nodeType(child) === Node.TEXT_NODE) run.push(child);
      else if (nodeType(child) !== Node.ELEMENT_NODE) continue;
      else if (tagName(child) === 'BR') flush();
      else if (isAtom(child)) {
        if (tagName(child) === 'BUTTON' && !untouched(child)) visit(child);
        if (isInline(child)) run.push(child);
        else flush();
      } else if (isInline(child) && !shadowRoot(child) && flat(child)) run.push(child);
      else {
        flush();
        visit(child);
      }
    }
    flush();
  }

  function textsIn(node) {
    if (nodeType(node) === Node.TEXT_NODE) return [node];
    if (nodeType(node) !== Node.ELEMENT_NODE || isAtom(node)) return [];
    return [...childNodes(node)].flatMap(textsIn);
  }

  function add(place, unit) {
    unit.place = place;
    if (!units.has(place)) units.set(place, []);
    units.get(place).push(unit);
    seen.observe(place);
  }

  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  /** Text with numbered tags in place of the elements: <b> holds text, <u> stands for a whole thing. */
  function pack(unit) {
    const map = [null];
    const put = (x) => map.push(x) - 1;
    const text = (s) => {
      let out = '';
      let at = 0;
      for (const m of s.matchAll(PLAIN)) {
        out += `${escape(s.slice(at, m.index))}<u id="${put(m[0])}"></u>`;
        at = m.index + m[0].length;
      }
      return out + escape(s.slice(at));
    };
    const node = (n) => {
      if (nodeType(n) === Node.TEXT_NODE) return text(n.data);
      if (nodeType(n) !== Node.ELEMENT_NODE) return '';
      if (isAtom(n) || !textsIn(n).some((x) => x.data.trim())) return `<u id="${put(n)}"></u>`;
      const id = put(n);
      return `<b id="${id}">${[...childNodes(n)].map(node).join('')}</b>`;
    };
    unit.map = map;
    if (unit.attr) return text(unit.el[unit.attr]);
    unit.before = unit.nodes.flatMap(textsIn).map((n) => [n, n.data]);
    return unit.nodes.map(node).join('');
  }

  const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
  const unescape = (s) =>
    s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, h, name) =>
      name
        ? (ENTITIES[name] ?? all)
        : String.fromCodePoint(Math.min(0x10ffff, d ? +d : parseInt(h, 16))),
    );

  function unpack(html, map) {
    const root = { items: [] };
    const stack = [root];
    for (const m of html.matchAll(/<(\/?)([bu])(?: id="(\d+)")?[^>]*>|([^<]+)|</g)) {
      const top = stack[stack.length - 1];
      if (m[4] !== undefined || m[0] === '<') top.items.push(unescape(m[4] ?? '<'));
      else if (m[1]) {
        if (stack.length > 1) stack.pop();
      } else {
        const x = map[m[3]];
        if (typeof x === 'string') {
          top.items.push(x);
          stack.push({ items: [] });
        } else {
          const item = { el: x, items: [] };
          top.items.push(item);
          stack.push(item);
        }
      }
    }
    return root.items;
  }

  const plain = (items) => items.map((x) => (typeof x === 'string' ? x : plain(x.items))).join('');

  function lay(parent, nodes, items) {
    const texts = nodes.filter((n) => nodeType(n) === Node.TEXT_NODE);
    const inside = new Set(nodes);
    const made = [];
    undo.push({ parent, nodes: [...nodes], data: texts.map((n) => [n, n.data]), made });
    const after = nodes[nodes.length - 1].nextSibling;
    const want = [];
    const say = (s) => {
      if (!s) return;
      const last = want[want.length - 1];
      if (typeof last === 'string') want[want.length - 1] = last + s;
      else want.push(s);
    };
    for (const x of items) {
      if (typeof x === 'string') say(x);
      else if (x.el && inside.delete(x.el)) want.push(x);
      else say(plain(x.items));
    }
    // Whatever the translator lost stays, at the end.
    for (const n of inside)
      if (nodeType(n) === Node.ELEMENT_NODE) want.push({ el: n, items: null });
    // The translator drops spaces around things that hold no text.
    const near = (el, side) => {
      const n = side < 0 ? el.previousSibling : el.nextSibling;
      return n && /\s/.test(n.data?.at(side < 0 ? -1 : 0) ?? '');
    };
    want.forEach((x, i) => {
      if (typeof x === 'string' || !x.items || x.items.length) return;
      const [a, b] = [want[i - 1], want[i + 1]];
      if (typeof a === 'string' && /[\p{L}\d]$/u.test(a) && near(x.el, -1)) want[i - 1] = `${a} `;
      if (typeof b === 'string' && /^[\p{L}\d]/u.test(b) && near(x.el, 1)) want[i + 1] = ` ${b}`;
    });
    let cursor = nodes[0];
    const place = (n) => {
      if (n === cursor) cursor = cursor.nextSibling;
      else insertBefore.call(parent, n, cursor && parentNode(cursor) === parent ? cursor : after);
    };
    for (const x of want) {
      if (typeof x === 'string') {
        let n = texts.shift();
        if (!n) {
          n = document.createTextNode('');
          made.push(n);
        }
        n.data = x;
        ours.set(n, x);
        place(n);
      } else {
        place(x.el);
        if (x.items?.length && plain(x.items).trim()) lay(x.el, [...childNodes(x.el)], x.items);
      }
    }
    for (const n of texts) {
      n.data = '';
      ours.set(n, '');
    }
  }

  function apply(id, html) {
    const unit = waiting.get(id);
    waiting.delete(id);
    if (!unit || !on) return;
    if (unit.attr) {
      const was = unit.el[unit.attr];
      const now = plain(unpack(html, unit.map)).trim();
      if (!now) return;
      unit.el[unit.attr] = now;
      ours.set(unit.el, now);
      undo.push({ el: unit.el, attr: unit.attr, was, now });
      return;
    }
    // The page changed it in the meantime: it comes back as a new one.
    const same =
      unit.nodes.every((n) => parentNode(n) === unit.parent) &&
      unit.before.every(([n, data]) => n.data === data);
    if (!same) return;
    const [lead] = /^\s*/.exec(unit.before[0]?.[1] ?? '');
    const [tail] = /\s*$/.exec(unit.before.at(-1)?.[1] ?? '');
    const items = unpack(html.trim(), unit.map);
    if (!plain(items).trim()) return;
    lay(unit.parent, unit.nodes, [lead, ...items, tail]);
  }

  const dirty = new Set();
  let timer = 0;
  const observers = [];
  const options = { childList: true, characterData: true, subtree: true };
  function onChange(records) {
    for (const r of records) {
      const n = r.target;
      if (r.type === 'characterData' && ours.get(n) === n.data) continue;
      dirty.add(nodeType(n) === Node.TEXT_NODE ? parentNode(n) : n);
    }
    if (dirty.size && !timer) timer = setTimeout(rescan, 300);
  }
  function watch(root) {
    if (observers.some((o) => o.root === root)) return;
    const observer = new MutationObserver(onChange);
    observer.observe(root, options);
    observers.push({ root, observer });
  }
  const forgetOwnChanges = () => {
    for (const o of observers) o.observer.takeRecords();
  };

  function rescan() {
    timer = 0;
    if (!on) return;
    const tops = new Set();
    for (let n of dirty) {
      if (!n || !isConnected(n)) continue;
      while (nodeType(n) === Node.ELEMENT_NODE && isInline(n) && parentElement(n))
        n = parentElement(n);
      tops.add(n);
    }
    dirty.clear();
    for (const n of tops) {
      let up = parentNode(n);
      while (up && !tops.has(up)) up = parentNode(up);
      if (up) continue;
      for (const [place, list] of units) {
        if (place !== n && !contains.call(n, place)) continue;
        for (const u of list) ready.delete(u);
        units.delete(place);
        seen.unobserve(place);
      }
      const el = nodeType(n) === Node.ELEMENT_NODE ? n : n.host;
      if (el && !closest.call(el, SKIP)) visit(el);
    }
  }

  const top = (u) => {
    const r = getBoundingClientRect.call(u.place);
    return r.bottom < 0 ? innerHeight - r.bottom : r.top;
  };

  globalThis.vioTranslate = {
    start(target) {
      to = target;
      on = true;
      if (document.title && WORD.test(document.title)) title = document.title;
      watch(document);
      if (document.body) visit(document.body);
    },

    async next() {
      while (on) {
        if (title || ready.size) break;
        await new Promise((resolve) => (wake = resolve));
      }
      wake = null;
      if (!on || sent > PAGE_CHARS) return null;
      const out = [];
      let chars = 0;
      if (title) {
        const unit = { el: document, attr: 'title' };
        const id = nextId++;
        waiting.set(id, unit);
        out.push([id, pack(unit)]);
        title = null;
      }
      const list = [...ready].filter((u) => isConnected(u.place));
      for (const u of ready) if (!isConnected(u.place)) ready.delete(u);
      const order = new Map(list.map((u) => [u, top(u)]));
      list.sort((a, b) => order.get(a) - order.get(b));
      for (const u of list) {
        if (out.length >= BATCH_UNITS || chars > BATCH_CHARS) break;
        ready.delete(u);
        if (u.nodes && !u.nodes.every((n) => parentNode(n) === u.parent)) continue;
        const html = pack(u);
        if (html.length > UNIT_CHARS) continue;
        chars += html.length;
        const id = nextId++;
        waiting.set(id, u);
        out.push([id, html]);
      }
      sent += chars;
      return out;
    },

    apply(list) {
      const pending = observers.flatMap((o) => o.observer.takeRecords());
      for (const [id, html] of list) apply(id, html);
      forgetOwnChanges();
      if (pending.length) onChange(pending);
    },

    stop() {
      on = false;
      clearTimeout(timer);
      seen.disconnect();
      for (const o of observers) o.observer.disconnect();
      for (const u of undo.reverse()) {
        if (u.attr) {
          if (u.el[u.attr] === u.now) u.el[u.attr] = u.was;
          continue;
        }
        const changed = u.data.some(([n]) => ours.has(n) && ours.get(n) !== n.data);
        if (changed) continue; // The page has put something newer there.
        for (const n of u.made) n.remove();
        for (const [n, data] of u.data) n.data = data;
        const here = u.nodes.filter((n) => parentNode(n) === u.parent);
        const last = here[here.length - 1];
        for (const n of here) if (n !== last) insertBefore.call(u.parent, n, last);
      }
      delete globalThis.vioTranslate;
      wake?.();
    },
  };
})();
