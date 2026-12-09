/** Wrap `task` so calls run one at a time, in call order. A failed run does not block the next. */
export function serialized<Args extends unknown[]>(
  task: (...args: Args) => Promise<void>,
): (...args: Args) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (...args) => {
    const run = tail.then(() => task(...args));
    tail = run.catch(() => {});
    return run;
  };
}
