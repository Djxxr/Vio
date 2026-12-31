// Runs in the page, in a world of its own, after Readability.js. The article leaves the page as a plain tree
// of known elements, so nothing of the page's code or styles can come along.
(() => {
  const DROP = new Set(
    'script style link meta noscript template iframe object embed form input button select textarea canvas svg math video audio source track dialog nav'.split(
      ' ',
    ),
  );
  const KEEP = new Set(
    'p h1 h2 h3 h4 h5 h6 ul ol li blockquote pre code em strong b i u s del ins sub sup a img figure figcaption br hr table caption thead tbody tfoot tr td th dl dt dd small mark abbr time q kbd samp var cite div'.split(
      ' ',
    ),
  );
  const MAX_NODES = 40000;
  let nodes = 0;
  const web = (value) => {
    try {
      const url = new URL(value, document.baseURI);
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  };
  const biggest = (img) => {
    const src = web(img.getAttribute('src') || '');
    if (src) return src;
    const last = (img.getAttribute('srcset') || '').split(',').at(-1).trim().split(/\s+/)[0];
    return last ? web(last) : '';
  };

  function walk(parent, inPre) {
    const out = [];
    for (const node of parent.childNodes) {
      if (++nodes > MAX_NODES) break;
      if (node.nodeType === Node.TEXT_NODE) {
        const text = inPre ? node.data : node.data.replace(/\s+/g, ' ');
        if (text) out.push(text);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = node.localName;
      if (DROP.has(tag)) continue;
      const children = walk(node, inPre || tag === 'pre');
      if (!KEEP.has(tag)) {
        // An unknown wrapper goes, what it holds stays.
        out.push(...children);
        continue;
      }
      const item = { t: tag };
      if (children.length) item.c = children;
      if (tag === 'a') {
        item.href = web(node.getAttribute('href') || '');
        if (!item.href) {
          out.push(...children);
          continue;
        }
      }
      if (tag === 'img') {
        item.src = biggest(node);
        if (!item.src) continue;
        item.alt = String(node.getAttribute('alt') || '').slice(0, 500);
        for (const side of ['width', 'height']) {
          const n = parseInt(node.getAttribute(side), 10);
          if (n > 0 && n < 20000) item[side] = n;
        }
      }
      if (tag === 'td' || tag === 'th') {
        for (const span of ['colspan', 'rowspan']) {
          const n = parseInt(node.getAttribute(span), 10);
          if (n > 1 && n < 100) item[span] = n;
        }
      }
      if (tag !== 'img' && tag !== 'br' && tag !== 'hr' && !item.c) continue;
      out.push(item);
    }
    return out;
  }

  const page = document.cloneNode(true);
  // "[edit]" next to the headings of an encyclopedia.
  for (const el of page.querySelectorAll('.mw-editsection, .mw-editsection-like')) el.remove();
  const found = new Readability(page, { maxElemsToParse: 60000 }).parse();
  if (!found?.content || (found.textContent || '').trim().length < 200) return null;
  // The title of the window often has the name of the site in it; the heading of the article does not.
  const plain = (text) =>
    String(text || '')
      .replace(/\s+/g, ' ')
      .trim();
  const headings = [...document.querySelectorAll('h1')]
    .map((h) => plain(h.textContent).replace(/\s*\[[^\]]{1,30}\]$/, ''))
    .filter((h) => h.length > 11 && h.length < 300);
  const heading =
    headings.length === 1
      ? headings[0]
      : headings.find((h) => plain(document.title).includes(h.slice(0, 12)));
  const body = new DOMParser().parseFromString(found.content, 'text/html').body;
  const tree = walk(body, false);
  // The big picture often stands above the text and is lost with the rest of the page.
  const hasPicture = (list) =>
    list.some((n) => typeof n !== 'string' && (n.t === 'img' || (n.c && hasPicture(n.c))));
  const picture = web(
    document.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.content || '',
  );
  const cover =
    picture && !hasPicture(tree.slice(0, 4)) ? [{ t: 'img', src: picture, alt: '' }] : [];
  return {
    title: (heading || plain(found.title) || plain(document.title)).slice(0, 400),
    byline: String(found.byline || '').slice(0, 200),
    site: String(found.siteName || location.hostname.replace(/^www\./, '')).slice(0, 100),
    lang: String(found.lang || document.documentElement.lang || '').slice(0, 20),
    words: found.textContent.trim().split(/\s+/).length,
    body: [...cover, ...tree],
  };
})();
