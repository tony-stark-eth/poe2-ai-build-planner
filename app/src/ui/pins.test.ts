import { describe, expect, it } from "vitest";
import { applyPin, avoid, isEmpty, keep, NO_PINS, pinAction, pinsText, prune, release } from "./pins";

describe("pins", () => {
  it("keeps a node in at most one set", () => {
    const kept = keep(NO_PINS, 5);
    expect([...kept.kept]).toEqual([5]);
    const avoided = avoid(kept, 5);
    expect([...avoided.kept]).toEqual([]);
    expect([...avoided.avoided]).toEqual([5]);
    expect(keep(avoided, 5).avoided.size).toBe(0);
    expect(isEmpty(release(avoided, 5))).toBe(true);
  });

  it("releases a kept node removed by hand and allows an avoided one taken by hand", () => {
    const p = avoid(keep(NO_PINS, 1), 2);
    const after = prune(p, new Set([2, 9]));
    expect([...after.kept]).toEqual([]);
    expect([...after.avoided]).toEqual([]);
    // nothing to change: the same object comes back
    const same = prune(keep(avoid(NO_PINS, 3), 4), new Set([4]));
    expect(prune(same, new Set([4]))).toBe(same);
  });

  it("clears the kept nodes that are gone after a reset and keeps the avoided ones", () => {
    const p = avoid(keep(keep(NO_PINS, 1), 2), 7);
    const afterReset = prune(p, new Set());
    expect([...afterReset.kept]).toEqual([]);
    expect([...afterReset.avoided]).toEqual([7]);
  });

  it("offers the right action for a node and applies it", () => {
    expect(pinAction(NO_PINS, 1, true)).toBe("keep");
    expect(pinAction(keep(NO_PINS, 1), 1, true)).toBe("release");
    expect(pinAction(NO_PINS, 1, false)).toBe("avoid");
    expect(pinAction(avoid(NO_PINS, 1), 1, false)).toBe("allow");
    expect([...applyPin(NO_PINS, "keep", 4).kept]).toEqual([4]);
    expect(isEmpty(applyPin(avoid(NO_PINS, 4), "allow", 4))).toBe(true);
  });

  it("writes the line, or nothing", () => {
    expect(pinsText(NO_PINS)).toBeNull();
    expect(pinsText(avoid(keep(keep(NO_PINS, 1), 2), 3))).toBe("2 nodes kept, 1 avoided");
    expect(pinsText(keep(NO_PINS, 1))).toBe("1 node kept");
    expect(pinsText(avoid(NO_PINS, 1))).toBe("1 avoided");
  });
});
