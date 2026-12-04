import { describe, expect, it } from "vitest";
import { ABOUT_HEADING, ASSUMPTIONS_HEADING, type GuideBlock, guideBlocks } from "../guide/blocks";
import { input } from "../guide/fixtures";
import { assembleGuide } from "../guide/guide";
import { fakeFindings } from "../tools/fakes";
import {
  currentFindings,
  guideFileName,
  layoutGuide,
  showsUniquesProgress,
  uniquesProgressText,
} from "./guide-view";

const item = (text: string, marker = "-", depth: 0 | 1 = 0): GuideBlock => ({
  kind: "item",
  text,
  marker,
  depth,
});

describe("layoutGuide", () => {
  const blocks: GuideBlock[] = [
    { kind: "title", text: "Leveling guide: X" },
    { kind: "h2", text: "End of Act 1 (level 5)" },
    { kind: "paragraph", text: "Points: 3 passive." },
    { kind: "h3", text: "Take these nodes in this order" },
    item("Alpha", "1."),
    item("Beta", "2.", 1),
    { kind: "paragraph", text: "Ascendancy:" },
    { kind: "h2", text: "End of Act 2 (level 9)" },
    { kind: "h3", text: "Notes" },
    item("A note"),
    { kind: "h2", text: ABOUT_HEADING },
    item("Format: 2"),
    item("Goal: Damage"),
    { kind: "h2", text: ASSUMPTIONS_HEADING },
    item("Assumption P"),
  ];

  it("takes the title as the heading and makes one section for every h2 except the assumptions", () => {
    const layout = layoutGuide(blocks);
    expect(layout.title).toBe("Leveling guide: X");
    expect(layout.sections.map((s) => s.heading)).toEqual([
      "End of Act 1 (level 5)",
      "End of Act 2 (level 9)",
    ]);
  });

  it("collects items into lists and keeps marker and depth", () => {
    const first = layoutGuide(blocks).sections[0];
    expect(first?.parts).toEqual([
      { kind: "paragraph", text: "Points: 3 passive." },
      { kind: "h3", text: "Take these nodes in this order" },
      {
        kind: "list",
        items: [
          { text: "Alpha", marker: "1.", depth: 0 },
          { text: "Beta", marker: "2.", depth: 1 },
        ],
      },
      { kind: "paragraph", text: "Ascendancy:" },
    ]);
  });

  it("puts the technical list and the assumptions together at the end", () => {
    const { about } = layoutGuide(blocks);
    expect(about).toEqual([
      {
        kind: "list",
        items: [
          { text: "Format: 2", marker: "-", depth: 0 },
          { text: "Goal: Damage", marker: "-", depth: 0 },
        ],
      },
      { kind: "h3", text: ASSUMPTIONS_HEADING },
      { kind: "list", items: [{ text: "Assumption P", marker: "-", depth: 0 }] },
    ]);
  });

  it("has an empty about part when the guide has neither", () => {
    expect(
      layoutGuide([
        { kind: "title", text: "T" },
        { kind: "h2", text: "S" },
      ]).about,
    ).toEqual([]);
  });

  it("lays out a real guide without losing a block", () => {
    const guide = assembleGuide(input());
    const real = guideBlocks(guide);
    const layout = layoutGuide(real);
    expect(layout.title).toBe(real[0]?.text);
    const count = (parts: ReturnType<typeof layoutGuide>["about"]) =>
      parts.reduce((n, p) => n + (p.kind === "list" ? p.items.length : 1), 0);
    const total = 1 + count(layout.about) + layout.sections.reduce((n, s) => n + 1 + count(s.parts), 0);
    // the title, one heading per section and the assumptions heading (a sub-heading) are all there; the "About this guide"
    // heading is the summary of the collapsed part
    expect(total).toBe(real.length - 1);
  });
});

describe("guideFileName", () => {
  it("is lower case with only a-z, 0-9 and dashes", () => {
    expect(guideFileName("Tester", "Alpha Slash")).toBe("leveling-guide-tester-alpha-slash.pdf");
    expect(guideFileName("Witch", "Spark: Ice's (Nova)!")).toBe("leveling-guide-witch-spark-ice-s-nova.pdf");
  });

  it("leaves out what is empty", () => {
    expect(guideFileName("Ranger", null)).toBe("leveling-guide-ranger.pdf");
    expect(guideFileName("", "")).toBe("leveling-guide.pdf");
  });
});

describe("showsUniquesProgress", () => {
  it('is off while no count is known, so there is no line "0 of 0"', () => {
    expect(showsUniquesProgress(0)).toBe(false);
    expect(showsUniquesProgress(7)).toBe(true);
  });
});

describe("uniquesProgressText", () => {
  it("names the measuring and the fitting stage with their own counts", () => {
    expect(uniquesProgressText(3, 7)).toBe("Measuring unique items: 3 of 7");
    expect(uniquesProgressText(3, 10, "fitting")).toBe(
      "Calculating the build with each of the best 10: 3 done",
    );
  });
});

describe("currentFindings", () => {
  const ready = { kind: "ready" as const, fingerprint: "f", findings: fakeFindings() };
  it("shows measured findings of the build on screen", () => {
    expect(currentFindings(ready, false, false)).toBe(ready.findings);
  });
  it("hides them when they are of another build or the guide is of an older build", () => {
    expect(currentFindings(ready, true, false)).toBeNull();
    expect(currentFindings(ready, false, true)).toBeNull();
    expect(currentFindings({ kind: "idle" as const }, false, false)).toBeNull();
  });
});
