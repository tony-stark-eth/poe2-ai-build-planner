// A tool that waits for a long run (the guide, the ranking) holds the page's answer queue: requests are answered one at a
// time. So that a second request does not sit behind a wait until its client gives up, the queue nudges the waiting tool
// when another request arrives, and the tool answers its progress at once.

/**
 * The longest a tool waits for a long run, in seconds. Below the 60 seconds after which common Model Context Protocol
 * clients give up on a request (measured on 2026-11-29: a wait of 100 seconds ended as "The operation timed out").
 */
export const TOOL_WAIT_SECONDS = 45;

const listeners = new Set<() => void>();

/** Calls `wake` when another request arrives; returns a function that stops listening. */
export function onNudge(wake: () => void): () => void {
  listeners.add(wake);
  return () => {
    listeners.delete(wake);
  };
}

/** Another request has arrived: every waiting tool answers now. */
export function nudgeWaiting(): void {
  for (const wake of [...listeners]) wake();
}

/**
 * What every long tool says about its "running" answer (desktop test of 9 December: Optimise and the guide each took about
 * ten calls, and the assistant could not tell the player how far they were). No time: the parts of a run are not equal in
 * length, so the counts are no share of the time either.
 */
export const CALL_AGAIN_SENTENCE =
  'Several "running" answers in a row are normal: call again at once, without `restart` and without `wait: false` (the run ' +
  "goes on between calls, and each call waits again), and tell the player the step meanwhile. The counts say how far the current part is, not " +
  "how much time is left: the parts are not equal in length.";
