// Opening another build moves the library's open entry first and puts the stored tree on screen a moment later. In
// between, the library names the new entry while the screen still shows the old tree: a save of the screen would land
// in the wrong entry, and a check of "the open build is untouched" would mix one entry's name with another's tree
// (desktop test of 9 December). So a change of the list and the step that gives a new build its entry run one after
// another, never interleaved: both go through `withList`.

import { isUntouchedOpen, type Library } from "./library";

let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs `job` after every job queued before it has ended (also a failed one), and answers its result. A job must not
 * queue another and wait for it: it would wait for itself.
 */
export function withList<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job, job);
  tail = run.catch(() => {});
  return run;
}

/**
 * Runs `take` inside the lock unless the build it is for was replaced while it waited (`current` answers false): opening
 * another build replaces the session's build inside the lock, and an entry made after that would be the library's open
 * entry while the screen shows the opened build.
 */
export function takeInList(current: (() => boolean) | undefined, take: () => Promise<void>): Promise<void> {
  return withList(async () => {
    if (current && !current()) return;
    await take();
  });
}

/**
 * The open entry of the version when it is untouched, else null: the name it started with, no engine part, and no node
 * in its stored tree nor on screen (`isUntouchedOpen`). Answers the id it judged, so that the caller takes over exactly
 * that entry. Call it inside `withList`, where the open entry and the screen are the same build.
 */
export async function untouchedOpenId(
  library: Pick<Library, "index" | "activeId" | "readTree" | "readEngine">,
  version: string,
  onScreen: () => number,
): Promise<string | null> {
  const id = library.activeId(version);
  const open = library.index().entries.find((e) => e.id === id);
  if (!open) return null;
  const tree = await library.readTree(open.id);
  const engine = await library.readEngine(open.id);
  return isUntouchedOpen(open.name, tree, onScreen(), engine) ? open.id : null;
}
