import { signal } from "@preact/signals";
import { describe, expect, it } from "vitest";
import { buildSettledOf } from "./settled";

/** A session whose tree change waits out its pause: `sync` sends it, and the calculation it starts ends a moment later. */
function pausedChange() {
  const engine = signal<{ kind: string }>({ kind: "ready" });
  const making = signal(false);
  const fitting = signal(false);
  let waiting = true;
  let synced = 0;
  const session = {
    engine,
    making,
    fitting,
    async sync() {
      synced++;
      if (!waiting) return;
      waiting = false;
      engine.value = { kind: "calculating" };
      await new Promise<void>((r) => setTimeout(r, 30));
      engine.value = { kind: "ready" };
    },
  };
  return { session, synced: () => synced, waiting: () => waiting };
}

describe("buildSettledOf", () => {
  it("sends a tree change that waits out its pause before it says the numbers are final", async () => {
    const s = pausedChange();
    // before the pause ran out nothing calculates, so the flags alone would call the old numbers final
    expect(s.session.engine.peek().kind).toBe("ready");
    expect(await buildSettledOf(s.session, 1000)).toBe(true);
    expect(s.synced()).toBe(1);
    expect(s.waiting()).toBe(false);
    expect(s.session.engine.peek().kind).toBe("ready");
  });

  it("answers false when a fit does not end in time", async () => {
    const s = pausedChange();
    s.session.fitting.value = true;
    expect(await buildSettledOf(s.session, 60)).toBe(false);
  });
});
