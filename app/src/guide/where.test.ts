import { describe, expect, it } from "vitest";
import { BEHIND_MARK, guideBlocks, HERE_MARK, stepOfLevel, WHERE_HEADING, whereYouAre } from "./blocks";
import { exactAnswers, input } from "./fixtures";
import { assembleGuide, type Guide } from "./guide";
import { guidePdf } from "./pdf";
import { guideText } from "./text";

// The fixture guide has three steps: End of Act 1 (level 5), End of Act 2 (level 12) and Level 20, the build's level.
const guide = (): Guide => assembleGuide(input({ answers: exactAnswers() }));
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
    expect(headings(g, 8).slice(0, 5)).toEqual([
      WHERE_HEADING,
      `End of Act 1 (level 5) ${BEHIND_MARK}`,
      `End of Act 2 (level 12) ${HERE_MARK}`,
      "Level 20",
      "Not placed in the order",
    ]);
    const plain = guideBlocks(g).map((b) => b.text);
    const marked = guideBlocks(g, { playerLevel: 8 }).map((b) => b.text);
    // every old block is still there, in order; only the heading texts of the steps and the new block differ
    const gone = plain.filter((t) => !marked.includes(t));
    expect(gone).toEqual(["End of Act 1 (level 5)", "End of Act 2 (level 12)"]);
    expect(marked.indexOf(WHERE_HEADING)).toBeGreaterThan(0);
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
    expect(h(12)).toEqual([`End of Act 1 (level 5) ${BEHIND_MARK}`, `End of Act 2 (level 12) ${HERE_MARK}`]);
    expect(h(13)).toEqual([
      `End of Act 1 (level 5) ${BEHIND_MARK}`,
      `End of Act 2 (level 12) ${BEHIND_MARK}`,
      `Level 20 ${HERE_MARK}`,
    ]);
  });

  it("marks the last step for a level above the build's level and says so", () => {
    const g = guide();
    const w = whereYouAre(g, 100);
    expect(w).toMatchObject({ checkpoint: 3, aboveBuild: true, level: 100 });
    expect(headings(g, 100).filter((x) => x.endsWith(HERE_MARK))).toEqual([`Level 20 ${HERE_MARK}`]);
    expect(guideText(g, { playerLevel: 100 })).toContain("above the build's level");
    expect(whereYouAre(g, 20)?.aboveBuild).toBe(false);
  });

  it("states what the guide itself holds at that level", () => {
    const g = guide();
    const w = whereYouAre(g, 8);
    const s = g.sections[1];
    const before = g.sections[0];
    expect(w?.have.passivePoints).toEqual({ before: before?.spent.passive, atEnd: s?.spent.passive });
    expect(w?.have.ascendancyPoints).toEqual({
      before: before?.spent.ascendancy,
      atEnd: s?.spent.ascendancy,
    });
    expect(w?.have.supportGems).toEqual(s?.answer?.supports.map((x) => x.name));
    expect(w?.have.skill).toBe(g.header.skill?.name);
    // the last big node before the step and the first one in it are read from the order
    expect(w?.have.lastBigNode).toBeNull();
    expect(w?.have.nextBigNode).toBe("Node 3");
    expect(whereYouAre(g, 20)?.have.lastBigNode).toBe("Node 3");
    expect(whereYouAre(g, 20)?.have.nextBigNode).toBe("Node 6");
    // only quest rewards up to the level, and only from steps up to the player's
    expect(whereYouAre(g, 3)?.have.questRewards).toEqual([]);
    expect(whereYouAre(g, 5)?.have.questRewards).toEqual(["Act 1, area level 5, Quest A: Reward A"]);
    expect(whereYouAre(g, 12)?.have.questRewards).toHaveLength(2);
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
