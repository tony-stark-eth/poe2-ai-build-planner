import type { ReadonlySignal } from "@preact/signals";

/** What `buildSettled` reads of the engine session. */
export interface SettleSession {
  /** Sends a tree change that waits out the pause before it goes to the engine, and waits for its answer. */
  sync(): Promise<void>;
  making: ReadonlySignal<boolean>;
  fitting: ReadonlySignal<boolean>;
  engine: ReadonlySignal<{ kind: string }>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Polls until `done` holds; false when `ms` ran out. */
export async function until(done: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) return false;
    await wait(20);
  }
  return true;
}

/**
 * Whether the numbers of the build on screen are final: no New build or remake in the making, no fit, no calculation. A tree
 * change made a moment ago waits a short pause before it is sent and no calculation runs meanwhile; it is sent first, so a
 * tool never answers the numbers of the tree before it. False when `ms` ran out.
 */
export async function buildSettledOf(session: SettleSession, ms: number): Promise<boolean> {
  await session.sync();
  return until(
    () => !session.making.peek() && !session.fitting.peek() && session.engine.peek().kind !== "calculating",
    ms,
  );
}
