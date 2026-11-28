import { describe, expect, it } from "vitest";
import { percentileLow, summarise } from "./tour";

describe("tour numbers", () => {
  it("1% low is the mean of the slowest percent", () => {
    const frames = [...Array.from({ length: 198 }, () => 10), 50, 30];
    // 200 frames: the slowest two are 50 and 30 ms, mean 40 ms.
    expect(percentileLow(frames)).toBeCloseTo(25);
  });

  it("summarises frame and script times", () => {
    const r = summarise([10, 20, 30], [1, 2, 3]);
    expect(r.avgFps).toBeCloseTo(50);
    expect(r.worstMs).toBe(30);
    expect(r.frames).toBe(3);
    expect(r.scriptMsAvg).toBeCloseTo(2);
    expect(r.scriptMsMax).toBe(3);
  });

  it("handles an empty run", () => {
    expect(summarise([], []).avgFps).toBe(0);
  });
});
