import { describe, expect, it } from "vitest";
import {
  type GroupBlock,
  groupItems,
  guideBlocks,
  NEW_MARK,
  NO_SUPPORTS_TEXT,
  printBlocks,
  SUPPORT_TIER_SENTENCE,
} from "./blocks";
import { exactAnswers, gearCheck, gearFacts, gearPlan, input } from "./fixtures";
import { GEAR_HOW_HEADING } from "./gear";
import { assembleGuide } from "./guide";
import { guideText } from "./text";

const groups = (blocks: ReturnType<typeof guideBlocks>): GroupBlock[] =>
  blocks.filter((b): b is GroupBlock => b.kind === "group");

describe("socket groups in the guide", () => {
  it("gives every step one group for the main skill, with the gems that joined marked new", () => {
    const g = groups(guideBlocks(assembleGuide(input())));
    expect(g).toHaveLength(3);
    expect(g.map((x) => [x.text, x.role])).toEqual(Array(3).fill(["Skill Z", "main skill"]));
    const names = (x: GroupBlock) => x.supports?.map((s) => `${s.name}${s.isNew ? " new" : ""}`);
    expect(names(g[0] as GroupBlock)).toEqual(["Support A new"]);
    expect(names(g[1] as GroupBlock)).toEqual(["Support A", "Support B new"]);
    expect(names(g[2] as GroupBlock)).toEqual(["Support B", "Support C new"]);
    expect(g[1]?.supports?.map((s) => s.tier)).toEqual([1, 2]);
  });

  it("names the stand-in skill of a step as the skill of its group", () => {
    const g = groups(
      guideBlocks(assembleGuide(input({ standIn: [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }] }))),
    );
    expect(g.map((x) => [x.text, x.role])).toEqual([
      ["Stand In", "skill for these levels"],
      ["Skill Z", "main skill"],
      ["Skill Z", "main skill"],
    ]);
  });

  it("prints a group as a short list in the text and says none yet for a group without gems", () => {
    const group: GroupBlock = {
      kind: "group",
      text: "Spark",
      role: "main skill",
      isNew: false,
      supports: [{ name: "Gem", tier: 2, isNew: true }],
    };
    expect(groupItems(group).map((b) => b.text)).toEqual(["Spark (main skill)", `Gem (tier 2), ${NEW_MARK}`]);
    expect(groupItems({ ...group, supports: [] }).map((b) => b.text)).toEqual([
      "Spark (main skill)",
      NO_SUPPORTS_TEXT,
    ]);
    expect(groupItems({ ...group, supports: undefined, isNew: true }).map((b) => b.text)).toEqual([
      `Spark (main skill), ${NEW_MARK}`,
    ]);
    expect(printBlocks(guideBlocks(assembleGuide(input()))).some((b) => b.kind === ("group" as string))).toBe(
      false,
    );
    const text = guideText(assembleGuide(input()));
    expect(text).toContain("- Skill Z (main skill)\n  - Support A (tier 1), new");
    // "Support Gems" stays the word, and the tier is explained once
    expect(text).toContain("### Support Gems");
    expect(text.split(SUPPORT_TIER_SENTENCE).length - 1).toBe(1);
  });
});

describe("the Gear part of the guide", () => {
  const withGear = () => {
    const answers = exactAnswers();
    const last = answers[2];
    if (last) {
      last.gearPlan = gearPlan();
      last.gearCheck = gearCheck();
      last.gearFacts = gearFacts();
    }
    return assembleGuide(input({ answers }));
  };

  it("opens with one plain sentence and keeps how the gear is chosen under its own heading", () => {
    const blocks = guideBlocks(withGear());
    const at = blocks.findIndex((b) => b.kind === "h2" && b.text === "Gear");
    expect(at).toBeGreaterThan(0);
    expect(blocks[at + 1]?.text).toContain("(tier typical)");
    expect(blocks[at + 1]?.text).not.toContain("five stats per piece");
    expect(blocks[at + 2]).toEqual({ kind: "h3", text: GEAR_HOW_HEADING });
    expect(blocks[at + 3]?.text).toContain("Typical: five stats per piece");
  });
});
