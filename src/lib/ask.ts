export type Ask = {
  /** The question. After a line break: what will happen. */
  text: string;
  /** The word on the button that agrees. */
  yes: string;
  /** Something is lost for good. */
  danger?: boolean;
};

type Open = Ask & { answer: (yes: boolean) => void };

let open: Open | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());

export const getAsk = () => open;
export function subscribeAsk(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Asks in Vio's own window. `window.confirm` shows a grey box of the system instead. */
export function ask(question: Ask): Promise<boolean> {
  open?.answer(false);
  return new Promise((resolve) => {
    open = {
      ...question,
      answer: (yes) => {
        open = null;
        tell();
        resolve(yes);
      },
    };
    tell();
  });
}
