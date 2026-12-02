import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type LimitKind, type Visibility, withLimits } from "./limits";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(silenceMs: number, hardMs: number, stallMs?: number) {
  const signs = new Set<() => void>();
  const progresses = new Set<() => void>();
  let visible = true;
  const listeners = new Set<() => void>();
  const visibility: Visibility = {
    visible: () => visible,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  let resolve!: (v: string) => void;
  const promise = new Promise<string>((r) => {
    resolve = r;
  });
  const result = withLimits(promise, {
    silenceMs,
    hardMs,
    stallMs,
    visibility,
    watchProgress:
      stallMs === undefined
        ? undefined
        : (l) => {
            progresses.add(l);
            return () => progresses.delete(l);
          },
    watch: (l) => {
      signs.add(l);
      return () => signs.delete(l);
    },
    fail: (kind: LimitKind) => new Error(kind),
  }).then(
    (v) => v,
    (e: Error) => e.message,
  );
  return {
    result,
    resolve,
    sign: () => {
      for (const s of [...signs]) s();
    },
    setVisible: (v: boolean) => {
      visible = v;
      for (const l of [...listeners]) l();
    },
    progress: () => {
      for (const p of [...progresses]) p();
    },
    listeners: () => listeners.size + signs.size + progresses.size,
  };
}

describe("withLimits", () => {
  it("lets a call that stays alive run past the silence limit", async () => {
    const t = setup(1_000, 100_000);
    for (let i = 0; i < 30; i++) {
      await vi.advanceTimersByTimeAsync(900);
      t.sign();
    }
    t.resolve("done");
    expect(await t.result).toBe("done");
    expect(t.listeners()).toBe(0);
  });

  it("fails a silent call after the silence limit", async () => {
    const t = setup(1_000, 100_000);
    await vi.advanceTimersByTimeAsync(400);
    t.sign();
    await vi.advanceTimersByTimeAsync(999);
    t.resolve("late"); // not yet: still within the limit
    expect(await t.result).toBe("late");
    const u = setup(1_000, 100_000);
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await u.result).toBe("silence");
    expect(u.listeners()).toBe(0);
  });

  it("fails a call that is alive for ever at the hard limit", async () => {
    const t = setup(1_000, 10_000);
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(900);
      t.sign();
    }
    expect(await t.result).toBe("hard");
  });

  it("does not run while the page is hidden, and starts the silence again when it is visible", async () => {
    const t = setup(1_000, 5_000);
    await vi.advanceTimersByTimeAsync(500);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(1_000_000);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(999);
    t.sign();
    await vi.advanceTimersByTimeAsync(999);
    t.resolve("ok");
    expect(await t.result).toBe("ok");
  });

  it("counts only visible time toward the hard limit", async () => {
    const t = setup(10_000, 5_000);
    await vi.advanceTimersByTimeAsync(3_000);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(60_000);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(1_900);
    t.sign();
    await vi.advanceTimersByTimeAsync(200);
    expect(await t.result).toBe("hard");
  });

  it("fails like the hard limit when the engine lives but makes no progress for the stall limit", async () => {
    const t = setup(1_000, 1_000_000, 5_000);
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(900);
      t.sign();
    }
    expect(await t.result).toBe("hard");
    expect(t.listeners()).toBe(0);
  });

  it("restarts the stall limit at each progress, even with signs of life in between", async () => {
    const t = setup(1_000, 1_000_000, 5_000);
    for (let i = 1; i <= 80; i++) {
      await vi.advanceTimersByTimeAsync(900);
      t.sign();
      if (i % 4 === 0) t.progress();
    }
    t.resolve("done");
    expect(await t.result).toBe("done");
    expect(t.listeners()).toBe(0);
  });

  it("does not count hidden time toward the stall limit", async () => {
    const t = setup(100_000, 1_000_000, 5_000);
    await vi.advanceTimersByTimeAsync(3_000);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(60_000);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(3_000);
    t.resolve("done");
    expect(await t.result).toBe("done");
  });

  it("passes an error of the call through", async () => {
    const promise = Promise.reject(new Error("boom"));
    const result = withLimits(promise, {
      silenceMs: 1_000,
      hardMs: 2_000,
      visibility: { visible: () => true, subscribe: () => () => {} },
      watch: () => () => {},
      fail: () => new Error("limit"),
    });
    await expect(result).rejects.toThrow("boom");
  });
});
