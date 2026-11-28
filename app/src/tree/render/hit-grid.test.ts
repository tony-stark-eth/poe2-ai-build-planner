import { describe, expect, it } from "vitest";
import { random } from "../../../tests/helpers/make-tree";
import { createHitGrid, type HitItem, hitTest } from "./hit-grid";

function brute(items: readonly (HitItem | null)[], x: number, y: number, minRadius: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  items.forEach((it, i) => {
    if (!it) return;
    const reach = Math.max(it.radius, minRadius);
    const d = Math.hypot(it.x - x, it.y - y);
    if (d <= reach && d / reach < bestD) {
      bestD = d / reach;
      best = i;
    }
  });
  return best;
}

describe("hit grid", () => {
  const items: (HitItem | null)[] = [
    { x: 0, y: 0, radius: 50 },
    { x: 200, y: 0, radius: 100 },
    null,
    { x: 1000, y: 1000, radius: 50 },
  ];
  const grid = createHitGrid(items, 128);

  it("finds the node under the point", () => {
    expect(hitTest(grid, 10, 10, 0)).toBe(0);
    expect(hitTest(grid, 250, 0, 0)).toBe(1);
    expect(hitTest(grid, 990, 1010, 0)).toBe(3);
  });

  it("returns -1 between nodes", () => {
    expect(hitTest(grid, 500, 500, 0)).toBe(-1);
    expect(hitTest(grid, -60, 0, 0)).toBe(-1);
  });

  it("a minimum radius makes small nodes easier to hit", () => {
    expect(hitTest(grid, -80, 0, 0)).toBe(-1);
    expect(hitTest(grid, -80, 0, 90)).toBe(0);
  });

  it("prefers the node whose centre is relatively closer", () => {
    // 90 of 100 reach from the small node, 110 of 100 from the large one.
    expect(hitTest(grid, 90, 0, 100)).toBe(0);
    expect(hitTest(grid, 130, 0, 0)).toBe(1);
    // 60 of 140 reach from the small node, 140 of 140 from the large one.
    expect(hitTest(grid, 60, 0, 140)).toBe(0);
  });

  it("never returns items without a position", () => {
    expect(createHitGrid([null, null]).items).toHaveLength(0);
    expect(hitTest(createHitGrid([null]), 0, 0, 1000)).toBe(-1);
  });

  it("agrees with a brute-force search on random points", () => {
    const rnd = random(7);
    const many: HitItem[] = Array.from({ length: 500 }, () => ({
      x: rnd() * 20_000 - 10_000,
      y: rnd() * 20_000 - 10_000,
      radius: 40 + rnd() * 80,
    }));
    const g = createHitGrid(many);
    for (let k = 0; k < 2000; k++) {
      const x = rnd() * 22_000 - 11_000;
      const y = rnd() * 22_000 - 11_000;
      const min = rnd() < 0.5 ? 0 : rnd() * 600;
      expect(hitTest(g, x, y, min)).toBe(brute(many, x, y, min));
    }
  });
});
