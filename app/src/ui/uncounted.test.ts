import { describe, expect, it } from "vitest";
import type { UncountedLine } from "../engine/protocol";
import { groupUncounted, uncountedLabel } from "./uncounted";

const line = (source: UncountedLine["source"], name: string): UncountedLine => ({
  source,
  name,
  line: `${name} line`,
});

describe("uncountedLabel", () => {
  it("says effect for one and effects for the rest", () => {
    expect(uncountedLabel(1)).toBe("1 effect not counted");
    expect(uncountedLabel(3)).toBe("3 effects not counted");
  });
});

describe("groupUncounted", () => {
  it("groups by source in a fixed order and leaves out empty groups", () => {
    const groups = groupUncounted([line("item", "b"), line("node", "a"), line("item", "c")]);
    expect(groups.map((g) => [g.title, g.lines.map((l) => l.name)])).toEqual([
      ["Passive tree", ["a"]],
      ["Items", ["b", "c"]],
    ]);
    expect(groupUncounted([])).toEqual([]);
  });
});
