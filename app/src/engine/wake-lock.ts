// Keeps the screen awake while the app works for a long time (the fit, Optimise, the guide, the ranking, the engine
// start): a phone that dims the screen slows the page down or stops it. Where the browser has no wake lock, nothing happens.

/** The part of `navigator.wakeLock` that is used. */
import { documentVisibility, type Visibility } from "./limits";

export interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener?(type: "release", listener: () => void): void;
}
export interface WakeLockSource {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

export interface ScreenWake {
  /** Starts holding the screen awake; call the returned function when the work ends. Several holds share one lock. */
  hold(): () => void;
}

export function createScreenWake(wakeLock: WakeLockSource | undefined, visibility: Visibility): ScreenWake {
  let holds = 0;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;
  let stopVisibility: (() => void) | null = null;

  const acquire = () => {
    if (!wakeLock || holds === 0 || sentinel || requesting || !visibility.visible()) return;
    requesting = true;
    wakeLock
      .request("screen")
      .then((s) => {
        requesting = false;
        if (holds === 0) {
          void s.release().catch(() => {});
          return;
        }
        sentinel = s;
        s.addEventListener?.("release", () => {
          if (sentinel === s) sentinel = null;
        });
      })
      .catch(() => {
        requesting = false;
      });
  };
  const drop = () => {
    const s = sentinel;
    sentinel = null;
    if (s) void s.release().catch(() => {});
  };

  return {
    hold() {
      holds++;
      if (holds === 1) stopVisibility = visibility.subscribe(acquire);
      acquire();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds--;
        if (holds === 0) {
          stopVisibility?.();
          stopVisibility = null;
          drop();
        }
      };
    },
  };
}

/** The screen wake lock of the page. */
export const screenWake: ScreenWake = createScreenWake(
  typeof navigator === "undefined" ? undefined : (navigator as { wakeLock?: WakeLockSource }).wakeLock,
  documentVisibility,
);

/** Runs `work` with the screen held awake. */
export async function whileAwake<T>(work: () => Promise<T>, wake: ScreenWake = screenWake): Promise<T> {
  const release = wake.hold();
  try {
    return await work();
  } finally {
    release();
  }
}
