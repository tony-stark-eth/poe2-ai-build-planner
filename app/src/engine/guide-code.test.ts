import { describe, expect, it } from "vitest";
import { GUIDE_NOT_POB2, GUIDE_POE1, GUIDE_STARTING, guideCodeRefusal, guideTrees } from "./guide-code";

const spec = (version: string | null, title?: string) =>
  `<Spec ${title !== undefined ? `title="${title}" ` : ""}${version !== null ? `treeVersion="${version}" ` : ""}nodes="1"/>`;
const build = (specs: string[], active = 1) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding2><Build level="1"/><Tree activeSpec="${active}">${specs.join("")}</Tree></PathOfBuilding2>`;

describe("guideCodeRefusal", () => {
  it("accepts a Path of Building 2 build whose trees are all the planner's version", () => {
    expect(guideCodeRefusal(build([spec("0_5"), spec("0_5")]), "0_5")).toBeNull();
  });

  it("tells a Path of Exile 1 code from something else", () => {
    expect(guideCodeRefusal("<PathOfBuilding><Build/></PathOfBuilding>", "0_5")).toBe(GUIDE_POE1);
    expect(guideCodeRefusal("<Other/>", "0_5")).toBe(GUIDE_NOT_POB2);
    expect(guideCodeRefusal("<!-- x --> <PathOfBuilding2>", "0_5")).toBeNull();
    expect(guideCodeRefusal("not xml", "0_5")).toBe(GUIDE_NOT_POB2);
  });

  it("refuses a tree of another version, one without a version, and waits for the rules", () => {
    expect(guideCodeRefusal(build([spec("0_4"), spec("0_5")]), "0_5")).toBe(
      "This guide's code has a passive tree for version 0_4; the planner calculates version 0_5 only, so it cannot compare it.",
    );
    expect(guideCodeRefusal(build([spec("0_5"), spec(null)]), "0_5")).toContain(
      "a passive tree without a version;",
    );
    expect(guideCodeRefusal(build([spec("0_5")]), null)).toBe(GUIDE_STARTING);
  });
});

describe("guideTrees", () => {
  it("counts the trees and names the selected one, shortened", () => {
    const long = "x".repeat(100);
    const trees = guideTrees(
      build([spec("0_5", "Early"), spec("0_5", "Final &amp; best"), spec("0_5", long)], 2),
    );
    expect(trees.count).toBe(3);
    expect(trees.selectedTitle).toBe("Final & best");
    expect(guideTrees(build([spec("0_5", long)])).selectedTitle).toHaveLength(60);
    expect(guideTrees(build([spec("0_5")])).selectedTitle).toBeNull();
    expect(guideTrees(build([spec("0_5", "A"), spec("0_5")], 2)).selectedTitle).toBeNull();
    // like PoB2: a number above the count selects the last tree
    const three = build([spec("0_5", "A"), spec("0_5", "B"), spec("0_5", "C")], 5);
    expect(guideTrees(three).selectedTitle).toBe("C");
  });
});

describe("quadratic input", () => {
  it("reads an unclosed-tag flood fast", () => {
    const xml = `<PathOfBuilding2>${"<Spec".repeat(200_000)}`;
    const t0 = performance.now();
    guideTrees(xml);
    guideCodeRefusal(xml, "0_5");
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
