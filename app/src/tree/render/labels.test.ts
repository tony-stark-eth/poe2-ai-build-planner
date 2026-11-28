import { describe, expect, it } from "vitest";
import { chooseLabels, type LabelCandidate, labelRank, labelWidth, MAX_LABELS } from "./labels";

const view = { width: 1000, height: 800 };
const at = (index: number, x: number, y: number, rank = 3, width = 80): LabelCandidate => ({
  index,
  x,
  y,
  radius: 12,
  rank,
  width,
});
const indices = (c: readonly LabelCandidate[], max?: number) =>
  chooseLabels(c, view, max).map((p) => p.index);

describe("label choice", () => {
  it("ranks keystones before notables before plain passives, attribute nodes last", () => {
    expect(labelRank("keystone", false)).toBeLessThan(labelRank("notable", false));
    expect(labelRank("ascNotable", false)).toBe(labelRank("notable", false));
    expect(labelRank("notable", false)).toBeLessThan(labelRank("small", false));
    expect(labelRank("small", false)).toBeLessThan(labelRank("small", true));
  });

  it("gives the more important node the place when two names would overlap", () => {
    const placed = indices([at(1, 500, 400, 3), at(2, 520, 400, 1)]);
    expect(placed).toEqual([2]);
  });

  it("keeps names that do not touch, in order of rank", () => {
    expect(indices([at(1, 100, 100, 3), at(2, 500, 400, 1), at(3, 900, 700, 0)])).toEqual([3, 2, 1]);
  });

  it("prefers the node nearer to the middle within a rank", () => {
    expect(indices([at(1, 100, 100), at(2, 505, 405), at(3, 520, 405)])).toEqual([2, 1]);
  });

  it("puts the name under the node", () => {
    const [p] = chooseLabels([at(5, 300, 200)], view);
    expect(p).toEqual({ index: 5, x: 300, y: 213 });
  });

  it("never returns more than the cap, however many nodes are on screen", () => {
    const many = Array.from({ length: 2000 }, (_, i) =>
      at(i, (i % 50) * 200, Math.floor(i / 50) * 200, 3, 40),
    );
    expect(chooseLabels(many, view).length).toBeLessThanOrEqual(MAX_LABELS);
    expect(chooseLabels(many, view, 5)).toHaveLength(5);
    expect(chooseLabels([], view)).toEqual([]);
  });

  it("estimates wider names as wider", () => {
    expect(labelWidth("Resolute Technique")).toBeGreaterThan(labelWidth("Life"));
  });
});
