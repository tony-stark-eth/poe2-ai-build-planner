import { describe, expect, it } from "vitest";
import { BEHIND_MARK, guideBlocks, HERE_MARK, stepOfLevel, WHERE_HEADING, whereYouAre } from "./blocks";
import { exactAnswers, input } from "./fixtures";
import { assembleGuide, type Guide } from "./guide";
import { guidePdf } from "./pdf";
import { guideText } from "./text";

// The fixture guide has three steps: End of Act 1 (level 5), End of Act 2 (level 12) and Level 20, the build's level.
// What a character has at each level 1 to 20; it agrees with the fixture's points at levels 5, 12 and 20.
const PASSIVE = [0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20];
const ASCENDANCY = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3];
const pointsByLevel = PASSIVE.map((passive, i) => ({ passive, ascendancy: ASCENDANCY[i] as number }));
const guide = (): Guide => assembleGuide(input({ answers: exactAnswers(), pointsByLevel }));
const old = (): Guide => assembleGuide(input({ answers: exactAnswers() }));
const headings = (g: Guide, playerLevel?: number | null) =>
  guideBlocks(g, { playerLevel })
    .filter((b) => b.kind === "h2")
    .map((b) => b.text);

describe("the player's level in the guide", () => {
  it("gives the same blocks, text and PDF bytes without a level, with level 1 and with an invalid one", () => {
    const g = guide();
    const blocks = guideBlocks(g);
    const text = guideText(g);
    const pdf = guidePdf(g).bytes;
    for (const level of [undefined, null, 1, 0, -3, 2.5, Number.NaN, 101]) {
      expect(guideBlocks(g, { playerLevel: level })).toEqual(blocks);
      expect(guideText(g, { playerLevel: level })).toBe(text);
      expect(guidePdf(g, { playerLevel: level }).bytes).toEqual(pdf);
    }
    expect(guideBlocks(g, {})).toEqual(blocks);
    expect(blocks.some((b) => b.text === WHERE_HEADING)).toBe(false);
    expect(text).not.toContain(HERE_MARK);
  });

  it("marks the step the level lies in and the steps before it, and removes nothing", () => {
    const g = guide();
    expect(headings(g, 8).slice(0, 6)).toEqual([
      "At a glance",
      WHERE_HEADING,
      `End of Act 1 (level 5), ${BEHIND_MARK}`,
      `End of Act 2 (level 12), ${HERE_MARK}`,
      "Level 20",
      "Not placed in the order",
    ]);
    const plain = guideBlocks(g).map((b) => b.text);
    const marked = guideBlocks(g, { playerLevel: 8 }).map((b) => b.text);
    // every old block is still there, in order; only the heading texts of the steps and the new block differ
    const gone = plain.filter((t) => !marked.includes(t));
    expect(gone).toEqual(["End of Act 1 (level 5)", "End of Act 2 (level 12)"]);
    expect(marked.indexOf(WHERE_HEADING)).toBeGreaterThan(marked.indexOf("At a glance"));
    expect(marked.indexOf(WHERE_HEADING)).toBeLessThan(marked.findIndex((t) => t.startsWith("End of Act 1")));
  });

  it("puts a level at a step's boundary into the step that ends there", () => {
    const g = guide();
    expect(stepOfLevel(g, 2)).toBe(0);
    expect(stepOfLevel(g, 5)).toBe(0);
    expect(stepOfLevel(g, 6)).toBe(1);
    expect(stepOfLevel(g, 12)).toBe(1);
    expect(stepOfLevel(g, 13)).toBe(2);
    expect(stepOfLevel(g, 20)).toBe(2);
    expect(whereYouAre(g, 5)).toMatchObject({ checkpoint: 1, from: 1, to: 5 });
    expect(whereYouAre(g, 6)).toMatchObject({ checkpoint: 2, from: 6, to: 12 });
    const h = (level: number) =>
      headings(g, level).filter((x) => x.endsWith(HERE_MARK) || x.endsWith(BEHIND_MARK));
    expect(h(12)).toEqual([
      `End of Act 1 (level 5), ${BEHIND_MARK}`,
      `End of Act 2 (level 12), ${HERE_MARK}`,
    ]);
    expect(h(13)).toEqual([
      `End of Act 1 (level 5), ${BEHIND_MARK}`,
      `End of Act 2 (level 12), ${BEHIND_MARK}`,
      `Level 20, ${HERE_MARK}`,
    ]);
  });

  it("marks the last step for a level above the build's level and says so", () => {
    const g = guide();
    const w = whereYouAre(g, 100);
    expect(w).toMatchObject({ checkpoint: 3, aboveBuild: true, level: 100 });
    expect(headings(g, 100).filter((x) => x.endsWith(HERE_MARK))).toEqual([`Level 20, ${HERE_MARK}`]);
    expect(guideText(g, { playerLevel: 100 })).toContain("above the build's level");
    expect(whereYouAre(g, 20)?.aboveBuild).toBe(false);
  });

  it("says what lies behind, where the level's points reach and what the step works towards", () => {
    const g = guide();
    const s = g.sections[1];
    const w = whereYouAre(g, 8);
    // behind: the first step's end, read from the guide
    expect(w?.have.behind).toEqual({
      level: 5,
      passivePoints: g.sections[0]?.spent.passive,
      ascendancyPoints: g.sections[0]?.spent.ascendancy,
      lastBigNode: null,
    });
    // at level 8 a character has the points of the table: 2 passive (all spent before this step), 1 ascendancy
    expect(w?.have.atLevel).toEqual({
      passivePoints: 2,
      ascendancyPoints: 1,
      passive: { taken: 0, of: 2, lastBigNode: null, next: { name: "Node 3", pointsAway: 1 } },
      ascendancy: { taken: 1, of: 2, lastBigNode: "Node 101", next: null },
    });
    // towards: the step's answer, calculated at its end level
    expect(w?.towards).toEqual({
      passivePoints: s?.spent.passive,
      ascendancyPoints: s?.spent.ascendancy,
      skill: g.header.skill?.name,
      supportGems: s?.answer?.supports.map((x) => x.name),
    });
    // level 10: three points, one of this step's two nodes; the next big node is two steps' nodes away
    expect(whereYouAre(g, 10)?.have.atLevel?.passive).toEqual({
      taken: 1,
      of: 2,
      lastBigNode: "Node 3",
      next: { name: "Node 6", pointsAway: 3 },
    });
    // the first step has nothing behind it
    expect(whereYouAre(g, 3)?.have.behind).toBeNull();
    // the last big node of the steps before
    expect(whereYouAre(g, 20)?.have.behind?.lastBigNode).toBe("Node 3");
  });

  it("uses the smaller number when the build spends fewer points than the level gives", () => {
    // level 20 gives 20 passive points; the fixture's order has 6 nodes, of which 4 are before the last step
    const p = whereYouAre(guide(), 20)?.have.atLevel;
    expect(p?.passivePoints).toBe(20);
    expect(p?.passive).toEqual({ taken: 2, of: 2, lastBigNode: "Node 6", next: null });
  });

  it("falls back to the step's own numbers for a guide without points per level", () => {
    const g = old();
    expect(g.pointsByLevel).toBeUndefined();
    const w = whereYouAre(g, 8);
    expect(w?.have.atLevel).toBeUndefined();
    const text = guideText(g, { playerLevel: 8 });
    expect(text).toContain("## Where you are");
    expect(text).not.toContain("At level 8 a character has");
    expect(text).toContain("This step works towards (level 12):");
  });

  it("keeps the points per level out of every text without a level", () => {
    const withTable = guide();
    const without = old();
    expect(guideText(withTable)).toBe(guideText(without));
    expect(guideBlocks(withTable)).toEqual(guideBlocks(without));
    expect(guidePdf(withTable).bytes).toEqual(guidePdf(without).bytes);
    expect(withTable.pointsByLevel).toHaveLength(20);
  });

  it("splits the text in what is behind you and what the step works towards", () => {
    const text = guideText(guide(), { playerLevel: 8 });
    const i = text.indexOf("Behind you (by level 5):");
    const j = text.indexOf("This step works towards (level 12):");
    expect(i).toBeGreaterThan(0);
    expect(j).toBeGreaterThan(i);
    expect(text).not.toContain("By now your character should have");
    expect(text).toContain("- Next big passive node: Node 3, 1 point away");
    expect(text).toContain("- None of this step's 2 passive nodes yet");
    expect(text).toContain(
      "- The first 1 of this step's 2 ascendancy nodes, in the order the step lists them",
    );
    expect(guideText(guide(), { playerLevel: 3 })).not.toContain("Behind you");
  });

  it("leaves the numbers of the steps alone", () => {
    const g = guide();
    const only = (t: string) => t.split("\n").filter((l) => /^(- |\d+\. )/.test(l) && !l.includes("Quest"));
    const withLevel = guideText(g, { playerLevel: 8 });
    const plain = guideText(g);
    for (const line of only(plain)) expect(withLevel).toContain(line);
  });

  it("gives a PDF with the block and the marks in it", () => {
    const g = guide();
    const marked = guidePdf(g, { playerLevel: 8 }).bytes;
    const plain = guidePdf(g).bytes;
    expect(marked.length).toBeGreaterThan(plain.length);
    const asText = String.fromCharCode(...marked);
    expect(asText).toContain("Where you are");
    expect(asText).toContain("you are here");
  });
});
