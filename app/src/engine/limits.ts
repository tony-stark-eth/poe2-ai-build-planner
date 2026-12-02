// Time limits that detect an engine that hangs, not one that is slow. A call counts the time since the engine's last sign
// of life (see `AliveMessage`) and the time of the whole call; time the page is hidden does not count, because the browser
// slows or stops a worker then.

/** Where the page says whether it is visible. Tests pass a fake. */
export interface Visibility {
  visible(): boolean;
  /** Calls `listener` whenever visibility changes; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}

/** `document.visibilityState`; a page without a document counts as always visible. */
export const documentVisibility: Visibility = {
  visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
  subscribe(listener) {
    if (typeof document === "undefined") return () => {};
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  },
};

export type LimitKind = "silence" | "hard";

export interface LimitOptions {
  /** The engine may be silent this long, ms. */
  silenceMs: number;
  /** The whole call may take this long, ms (visible time only). */
  hardMs: number;
  /**
   * With `watchProgress`: the call fails like `hardMs` when no progress came for this long, ms (visible time only), however
   * many signs of life there were.
   */
  stallMs?: number;
  /** Subscribes to progress (more than a sign of life); returns a function that stops it. */
  watchProgress?: (onProgress: () => void) => () => void;
  visibility: Visibility;
  /** Milliseconds, a clock that moves with the timers. Default `Date.now`. */
  now?: () => number;
  /** Subscribes to the signs of life; returns a function that stops it. */
  watch: (onSign: () => void) => () => void;
  /** The error for a limit that was reached. */
  fail: (kind: LimitKind) => Error;
}

/** Resolves like `promise` unless a limit is reached first, then rejects with `fail(kind)`. */
export function withLimits<T>(promise: Promise<T>, o: LimitOptions): Promise<T> {
  const now = o.now ?? Date.now;
  return new Promise<T>((resolve, reject) => {
    let silent = 0;
    let total = 0;
    let stalled = 0;
    /** When the visible time was last added up; null while the page is hidden. */
    let mark: number | null = o.visibility.visible() ? now() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const accrue = () => {
      if (mark === null) return;
      const t = now();
      silent += t - mark;
      total += t - mark;
      stalled += t - mark;
      mark = t;
    };
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stopWatching();
      stopProgress();
      stopVisibility();
      settle();
    };
    const check = () => {
      if (done) return;
      clearTimeout(timer);
      accrue();
      if (silent >= o.silenceMs) return finish(() => reject(o.fail("silence")));
      if (total >= o.hardMs) return finish(() => reject(o.fail("hard")));
      if (stallMs !== undefined && stalled >= stallMs) return finish(() => reject(o.fail("hard")));
      if (mark === null) return;
      const untilStall = stallMs === undefined ? Infinity : stallMs - stalled;
      timer = setTimeout(check, Math.max(1, Math.min(o.silenceMs - silent, o.hardMs - total, untilStall)));
    };
    const stallMs = o.watchProgress ? o.stallMs : undefined;
    const stopProgress = o.watchProgress
      ? o.watchProgress(() => {
          accrue();
          stalled = 0;
        })
      : () => {};
    const stopWatching = o.watch(() => {
      accrue();
      silent = 0;
      check();
    });
    const stopVisibility = o.visibility.subscribe(() => {
      if (done) return;
      if (o.visibility.visible()) {
        if (mark !== null) return;
        silent = 0;
        stalled = 0;
        mark = now();
        check();
      } else {
        accrue();
        mark = null;
        clearTimeout(timer);
      }
    });
    check();
    promise.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error)),
    );
  });
}
