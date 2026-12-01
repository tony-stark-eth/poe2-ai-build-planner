// The safety net of a run: it trips when nothing has happened for `ms`, not when the run has lasted that long. Every sign
// of progress starts the count again. Time while the page is hidden does not count (the browser slows or stops the
// workers then), the same way `engine/limits.ts` leaves it out.

import { documentVisibility, type Visibility } from "../engine/limits";

export interface SilenceOptions {
  /** How long nothing may happen, ms of visible time. */
  ms: number;
  /** Default: the page's own. */
  visibility?: Visibility;
  /** Milliseconds; default `Date.now` (it moves with fake timers). */
  now?: () => number;
  /** Called once when the silence has lasted `ms`. */
  trip: () => void;
}

export interface Silence {
  /** A sign of progress: the count starts again. */
  sign(): void;
  /** Ends the watch without tripping. */
  stop(): void;
}

export function watchSilence(o: SilenceOptions): Silence {
  const visibility = o.visibility ?? documentVisibility;
  const now = o.now ?? Date.now;
  let silent = 0;
  /** When the visible time was last added up; null while the page is hidden. */
  let mark: number | null = visibility.visible() ? now() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;

  const accrue = (): void => {
    if (mark === null) return;
    const t = now();
    silent += t - mark;
    mark = t;
  };
  const stop = (): void => {
    done = true;
    clearTimeout(timer);
    unsubscribe();
  };
  const check = (): void => {
    if (done) return;
    clearTimeout(timer);
    accrue();
    if (silent >= o.ms) {
      stop();
      o.trip();
      return;
    }
    if (mark === null) return;
    timer = setTimeout(check, Math.max(1, o.ms - silent));
  };
  const unsubscribe = visibility.subscribe(() => {
    if (done) return;
    if (visibility.visible()) {
      if (mark !== null) return;
      mark = now();
      check();
    } else {
      accrue();
      mark = null;
      clearTimeout(timer);
    }
  });
  check();
  return {
    sign() {
      if (done) return;
      silent = 0;
      if (mark !== null) mark = now();
      check();
    },
    stop,
  };
}
