import { describe, expect, it } from "vitest";
import { compareTreeIds, joinNotes, treeDifferenceSentence } from "./tree-check";

describe("compareTreeIds", () => {
  it("finds no difference in equal sets, whatever the order", () => {
    const c = compareTreeIds([3, 1, 2], [2, 3, 1]);
    expect(c).toEqual({
      exportCount: 3,
      pobCount: 3,
      exportOnly: { count: 0, first: [] },
      pobOnly: { count: 0, first: [] },
      differs: false,
    });
  });

  it("names the ids of each side alone, sorted numerically, at most ten", () => {
    const exportIds = [100, 9, 10, ...Array.from({ length: 12 }, (_, i) => 200 + i)];
    const c = compareTreeIds(exportIds, [9, 10, 100, 7, 70]);
    expect(c.exportOnly.count).toBe(12);
    expect(c.exportOnly.first).toEqual([200, 201, 202, 203, 204, 205, 206, 207, 208, 209]);
    expect(c.pobOnly).toEqual({ count: 2, first: [7, 70] });
    expect(c.differs).toBe(true);
  });

  it("does not count a PoB2 node the export lists as a placeholder", () => {
    const c = compareTreeIds([1, 2], [1, 2, 5, 6], new Set([5]));
    expect(c.pobOnly).toEqual({ count: 1, first: [6] });
    expect(compareTreeIds([1], [1, 5], new Set([5])).differs).toBe(false);
  });

  it("counts a placeholder that has stats in the export as the export's own node", () => {
    expect(compareTreeIds([1, 5], [1], new Set([5])).exportOnly).toEqual({ count: 1, first: [5] });
  });

  it("counts a repeated id once", () => {
    expect(compareTreeIds([1, 1], [1]).exportCount).toBe(1);
  });
});

describe("treeDifferenceSentence", () => {
  it("says nothing when the trees are equal", () => {
    expect(treeDifferenceSentence(compareTreeIds([1], [1]))).toBeUndefined();
  });

  it("adds both sides and uses the singular for one node", () => {
    expect(treeDifferenceSentence(compareTreeIds([1, 2, 3], [1, 9, 8]))).toBe(
      "The game's passive tree and the tree Path of Building calculates with differ in 4 nodes; numbers that involve them can be wrong.",
    );
    expect(treeDifferenceSentence(compareTreeIds([1, 2], [1]))).toBe(
      "The game's passive tree and the tree Path of Building calculates with differ in 1 node; numbers that involve it can be wrong.",
    );
  });
});

describe("joinNotes", () => {
  it("joins what exists, in order", () => {
    expect(joinNotes(undefined, undefined)).toBeUndefined();
    expect(joinNotes("A.", undefined)).toBe("A.");
    expect(joinNotes("A.", "B.")).toBe("A. B.");
  });
});
