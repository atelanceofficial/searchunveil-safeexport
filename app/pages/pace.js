// Long work gives way now and then, so that progress is really drawn and buttons keep answering.

/** Resolves after the next paint; a hidden tab does not paint, so a timer stands in. */
export const painted = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve));
    setTimeout(resolve, 200);
  });

export function createPace(every = 100) {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < every) return;
    await painted();
    last = performance.now();
  };
}
