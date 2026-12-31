// Reading aloud with the voices of the computer. Voices that work over the network are never used.

export type Sentence = { text: string; range: Range };

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, pre, td, th, dt, dd';
/** Some voices stop after about 15 seconds, so nothing longer is given at once. */
const MAX_CHARS = 220;

/** Splits what is on the screen into sentences, each with its place in the text. */
export function sentencesOf(root: HTMLElement, lang: string): Sentence[] {
  let split: Intl.Segmenter;
  try {
    split = new Intl.Segmenter(lang || undefined, { granularity: 'sentence' });
  } catch {
    split = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  }
  const out: Sentence[] = [];
  for (const block of root.querySelectorAll<HTMLElement>(BLOCKS)) {
    if (block.matches('pre') || block.querySelector(BLOCKS)) continue;
    const texts: Text[] = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    const all = texts.map((x) => x.data).join('');
    const place = (at: number): [Text, number] => {
      let left = at;
      for (const node of texts) {
        if (left <= node.length) return [node, left];
        left -= node.length;
      }
      const last = texts[texts.length - 1];
      return [last, last.length];
    };
    for (const { segment, index } of split.segment(all)) {
      for (const [from, to] of pieces(segment)) {
        const text = segment.slice(from, to).trim();
        if (!/[\p{L}\p{N}]/u.test(text)) continue;
        const range = document.createRange();
        range.setStart(...place(index + from));
        range.setEnd(...place(index + to));
        out.push({ text, range });
      }
    }
  }
  return out;
}

/** Cuts a long sentence at a comma or a space. */
export function pieces(sentence: string): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  while (sentence.length - from > MAX_CHARS) {
    const part = sentence.slice(from, from + MAX_CHARS);
    const comma = Math.max(part.lastIndexOf(', '), part.lastIndexOf('; '), part.lastIndexOf(' – '));
    const cut =
      comma > 60 ? comma + 1 : part.lastIndexOf(' ') > 0 ? part.lastIndexOf(' ') : MAX_CHARS;
    out.push([from, from + cut]);
    from += cut;
  }
  out.push([from, sentence.length]);
  return out;
}

type Voice = Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'default'>;

/** A voice of this computer for the language, or null when there is none. */
export function voiceFor<T extends Voice>(voices: readonly T[], lang: string): T | null {
  const wanted = lang.toLowerCase().replace('_', '-');
  const base = wanted.split('-')[0];
  const own = voices.filter((v) => v.localService);
  const speaks = (v: T) => v.lang.toLowerCase().replace('_', '-');
  return (
    own.find((v) => speaks(v) === wanted) ||
    own.find((v) => v.default && speaks(v).split('-')[0] === base) ||
    own.find((v) => speaks(v).split('-')[0] === base) ||
    null
  );
}

/** The list of voices comes a moment after it is first asked for. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = window.speechSynthesis?.getVoices() ?? [];
  if (now.length || !window.speechSynthesis) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.speechSynthesis.removeEventListener('voiceschanged', done);
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = setTimeout(done, 1500);
    window.speechSynthesis.addEventListener('voiceschanged', done);
  });
}
