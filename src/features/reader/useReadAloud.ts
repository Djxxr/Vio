import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { loadVoices, sentencesOf, voiceFor, type Sentence } from './speech';

const NAME = 'vio-read';

export type ReadAloud = {
  state: 'off' | 'playing' | 'paused' | 'no-voice';
  toggle: () => void;
  stop: () => void;
};

/** Reads the article sentence by sentence and marks the one that is being read. */
export function useReadAloud(
  root: RefObject<HTMLElement | null>,
  lang: string,
  rate: number,
): ReadAloud {
  const [state, setState] = useState<ReadAloud['state']>('off');
  const run = useRef({ id: 0, list: [] as Sentence[], at: 0 });
  const rateNow = useRef(rate);

  const mark = (sentence?: Sentence) => {
    CSS.highlights?.delete(NAME);
    if (!sentence) return;
    CSS.highlights?.set(NAME, new Highlight(sentence.range));
    const box = sentence.range.getBoundingClientRect();
    if (box.top < 90 || box.bottom > window.innerHeight - 60)
      sentence.range.startContainer.parentElement?.scrollIntoView({
        block: 'center',
        behavior: 'smooth',
      });
  };

  const stop = useCallback(() => {
    run.current.id += 1;
    run.current.at = 0;
    window.speechSynthesis?.cancel();
    mark();
    setState('off');
  }, []);

  const speak = useCallback(
    async (from: number) => {
      const id = ++run.current.id;
      window.speechSynthesis.cancel();
      const voice = voiceFor(await loadVoices(), lang);
      if (id !== run.current.id) return;
      if (!voice) {
        setState('no-voice');
        return;
      }
      setState('playing');
      const next = (at: number) => {
        if (id !== run.current.id) return;
        const sentence = run.current.list[at];
        if (!sentence) return stop();
        run.current.at = at;
        const words = new SpeechSynthesisUtterance(sentence.text);
        words.voice = voice;
        words.lang = voice.lang;
        words.rate = rateNow.current;
        words.onend = () => next(at + 1);
        words.onerror = () => id === run.current.id && stop();
        mark(sentence);
        window.speechSynthesis.speak(words);
      };
      next(from);
    },
    [lang, stop],
  );

  const toggle = () => {
    if (state === 'playing') {
      // The sentence starts again after a break: not every voice can be held in the middle.
      run.current.id += 1;
      window.speechSynthesis.cancel();
      setState('paused');
      return;
    }
    if (state !== 'paused') {
      run.current.list = root.current ? sentencesOf(root.current, lang) : [];
      run.current.at = 0;
    }
    void speak(run.current.at);
  };

  useEffect(() => {
    if (rateNow.current === rate) return;
    rateNow.current = rate;
    if (state === 'playing') void speak(run.current.at);
  }, [rate, state, speak]);

  useEffect(() => stop, [stop]);

  return { state, toggle, stop };
}
