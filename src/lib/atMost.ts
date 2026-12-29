/** Runs `fn` with the newest value, at once and then at most every `ms`. For events that a page can send
 *  thousands of times a second. */
export function atMost<T>(ms: number, fn: (value: T) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  let newest: T;
  const run = () => {
    timer = undefined;
    last = Date.now();
    fn(newest);
  };
  const call = (value: T) => {
    newest = value;
    timer ??= setTimeout(run, Math.max(0, last + ms - Date.now()));
  };
  call.stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return call;
}
