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
