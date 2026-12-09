// Opening another build moves the library's open entry first and puts the stored tree on screen a moment later. In
// between, the library names the new entry while the screen still shows the old tree: a save of the screen would land
// in the wrong entry, and a check of "the open build is untouched" would mix one entry's name with another's tree.
// Whatever makes a new build or saves the screen for one waits here until a change of the list has ended.

let running: Promise<void> | null = null;

/** Runs a change of the list and lets `listSettled` wait for it; the change's own result passes through. */
export function trackListChange<T>(job: Promise<T>): Promise<T> {
  const done = job.then(
    () => {},
    () => {},
  );
  running = done;
  void done.then(() => {
    if (running === done) running = null;
  });
  return job;
}

/** Resolves when no change of the list runs (at once when none does). Never rejects. */
export async function listSettled(): Promise<void> {
  while (running !== null) await running;
}
