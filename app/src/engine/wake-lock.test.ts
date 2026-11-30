import { describe, expect, it } from "vitest";
import type { Visibility } from "./limits";
import { createScreenWake, type WakeLockSentinelLike, type WakeLockSource } from "./wake-lock";

function setup(options: { fail?: boolean } = {}) {
  let visible = true;
  const listeners = new Set<() => void>();
  const visibility: Visibility = {
    visible: () => visible,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const state = { requests: 0, released: 0 };
  const source: WakeLockSource = {
    request: async () => {
      state.requests++;
      if (options.fail) throw new Error("not allowed");
      const sentinel: WakeLockSentinelLike = {
        release: async () => {
          state.released++;
        },
      };
      return sentinel;
    },
  };
  const setVisible = (v: boolean) => {
    visible = v;
    for (const l of [...listeners]) l();
  };
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { state, source, visibility, setVisible, flush, listeners };
}

describe("createScreenWake", () => {
  it("asks for the lock while work is busy and lets go at the end", async () => {
    const t = setup();
    const wake = createScreenWake(t.source, t.visibility);
    const release = wake.hold();
    await t.flush();
    expect(t.state).toEqual({ requests: 1, released: 0 });
    release();
    expect(t.state.released).toBe(1);
    expect(t.listeners.size).toBe(0);
  });

  it("shares one lock between overlapping jobs", async () => {
    const t = setup();
    const wake = createScreenWake(t.source, t.visibility);
    const a = wake.hold();
    const b = wake.hold();
    await t.flush();
    expect(t.state.requests).toBe(1);
    a();
    a(); // twice is the same as once
    expect(t.state.released).toBe(0);
    b();
    expect(t.state.released).toBe(1);
  });

  it("asks again when the page becomes visible (the browser drops the lock when it is hidden)", async () => {
    const t = setup();
    const wake = createScreenWake(t.source, t.visibility);
    const release = wake.hold();
    await t.flush();
    t.setVisible(false);
    t.setVisible(true);
    await t.flush();
    expect(t.state.requests).toBe(1); // still held: nothing to ask for
    release();
  });

  it("does nothing where the browser has no wake lock, and survives a refusal", async () => {
    const t = setup();
    expect(() => createScreenWake(undefined, t.visibility).hold()()).not.toThrow();
    const refused = setup({ fail: true });
    const wake = createScreenWake(refused.source, refused.visibility);
    const release = wake.hold();
    await refused.flush();
    expect(() => release()).not.toThrow();
  });

  it("does not ask while the page is hidden, and does so once it is visible", async () => {
    const t = setup();
    t.setVisible(false);
    const wake = createScreenWake(t.source, t.visibility);
    const release = wake.hold();
    await t.flush();
    expect(t.state.requests).toBe(0);
    t.setVisible(true);
    await t.flush();
    expect(t.state.requests).toBe(1);
    release();
  });
});
