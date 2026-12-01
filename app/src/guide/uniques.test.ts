import { describe, expect, it } from "vitest";
import type { WornUnique } from "../engine/protocol";
import type { UniqueFindings, UniqueRow } from "../engine/unique-find";
import { guideBlocks, shownUniqueRows } from "./blocks";
import { exactAnswers, gearCheck, gearFacts, gearPlan, input } from "./fixtures";
import { assembleGuide } from "./guide";
import { guidePdf } from "./pdf";
import { guideSummary } from "./summary";
import { guideText } from "./text";

const row = (name: string, verdict: UniqueRow["verdict"], over: Partial<UniqueRow> = {}): UniqueRow => ({
  slot: "Helmet",
  name: `${name}, Invented Base`,
  base: "Invented Base",
  levelRequirement: 30,
  verdict,
  damageChange: 0.123,
  survivalChange: 0.05,
  numbers: null,
  resistances: [],
  unmetAttributes: [],
  notCalculated: [],
  grantsSkill: null,
  ...over,
});

const findings = (rows: UniqueRow[], over: Partial<UniqueFindings> = {}): UniqueFindings => ({
  fingerprint: "fp",
  level: 20,
  tier: "typical",
  header: { damage: 100, totalEhp: 100 },
  candidates: 299,
  measured: 10,
  rows,
  ...over,
});

const plain = () => assembleGuide(input({ answers: exactAnswers() }));

const gearGuide = (uniques?: { last?: WornUnique[]; first?: WornUnique[] }) => {
  const answers = exactAnswers();
  for (const a of answers) {
    a.gearPlan = gearPlan();
    a.gearCheck = gearCheck();
    a.gearFacts = gearFacts();
  }
  const last = answers.at(-1);
  const first = answers[0];
  if (uniques?.last && last) {
    last.uniques = uniques.last;
    const piece = last.gearPlan?.[1];
    if (piece) Object.assign(piece, { unique: true, mods: [], ranking: [] });
  }
  if (uniques?.first && first) first.uniques = uniques.first;
  return assembleGuide(input({ answers }));
};

const worn = (over: Partial<WornUnique> = {}): WornUnique => ({
  slot: "Slot Two" as WornUnique["slot"],
  name: "Item Q, Invented Base Two",
  base: "Invented Base Two",
  levelRequirement: 12,
  worn: true,
  notCalculated: ["Invented line one", "Invented line two"],
  grantsSkill: null,
  unmetAttributes: [],
  ...over,
});

describe("the block of unique items", () => {
  it("is byte-identical to the guide without it when there are no findings", () => {
    const g = plain();
    expect(guideBlocks(g, { uniques: null })).toEqual(guideBlocks(g));
    expect(guideBlocks(g, { uniques: undefined })).toEqual(guideBlocks(g));
    expect(guideText(g, { uniques: null })).toBe(guideText(g));
    expect(guidePdf(g, { uniques: null }).bytes).toEqual(guidePdf(g).bytes);
    expect(guideText(g)).not.toContain("Unique items worth looking for");
  });

  it("follows the block Gear and shows the three lists in order with the plain opening", () => {
    const g = gearGuide();
    const f = findings([
      row("Item A", "better", { damageChange: 0.1234, survivalChange: -0.2 }),
      row("Item B", "trade", { damageChange: 0.3, survivalChange: -0.123 }),
      row("Item C", "attributes", {
        unmetAttributes: [{ attribute: "str", required: 70, have: 41 }],
      }),
    ]);
    const text = guideText(g, { uniques: f });
    const at = (s: string) => text.indexOf(s);
    expect(at("## Gear")).toBeGreaterThan(-1);
    expect(at("## Unique items worth looking for")).toBeGreaterThan(at("## Gear"));
    expect(at("## Unique items worth looking for")).toBeLessThan(
      at("## How to play") === -1 ? 1e9 : at("## How to play"),
    );
    expect(text).toContain("This build does not need any of them.");
    expect(text).toContain("with the item worn and the rest of the gear chosen again around it");
    expect(text).toContain(
      "### Better than the assumed piece\n\n- Helmet: Item A, Invented Base (from level 30): +12.3 % damage, -20 % survival",
    );
    expect(text).toContain(
      "### More damage, less survival\n\n- Helmet: Item B, Invented Base (from level 30): +30 % damage, -12.3 % survival",
    );
    expect(text).toContain(
      "### Would help, but your build lacks the attributes\n\nWear one in the planner and run Optimise: it can change attribute nodes you already have to the missing attribute, when another attribute has points to spare.\n\n- ",
    );
    expect(text).toContain(
      "Item C, Invented Base (from level 30): +12.3 % damage, +5 % survival; needs 29 more Strength",
    );
    expect(text).toContain('Wear it in the planner (under "Assumed gear")');
    expect(at("Better than")).toBeLessThan(at("More damage, less"));
    expect(at("More damage, less")).toBeLessThan(at("Would help, but"));
  });

  it("names what the numbers leave out and the skill an item grants, under its row", () => {
    const g = gearGuide();
    const f = findings([
      row("Item A", "better", { notCalculated: ["Line X", "Line Y"], grantsSkill: "Skill G" }),
    ]);
    const text = guideText(g, { uniques: f });
    expect(text).toContain(
      "Invented Base (from level 30): +12.3 % damage, +5 % survival\n  - Not in the numbers: Line X\n  - Not in the numbers: Line Y\n  - Grants the skill Skill G",
    );
  });

  it("reads a change between -0.5 and +0.5 percent as about the same", () => {
    const f = findings([
      row("Item A", "better", { damageChange: 0.0049, survivalChange: -0.0049 }),
      row("Item B", "better", { damageChange: 0.005, survivalChange: -0.005 }),
    ]);
    const text = guideText(gearGuide(), { uniques: f });
    expect(text).toContain(
      "Item A, Invented Base (from level 30): damage about the same, survival about the same",
    );
    expect(text).toContain("Item B, Invented Base (from level 30): +0.5 % damage, -0.5 % survival");
  });

  it("shows at most six better, three trade and three attribute rows", () => {
    const many = (n: number, verdict: UniqueRow["verdict"], prefix: string) =>
      Array.from({ length: n }, (_, i) => row(`${prefix}${i}`, verdict));
    const f = findings([...many(8, "better", "B"), ...many(5, "trade", "T"), ...many(5, "attributes", "A")]);
    const shown = shownUniqueRows(f);
    expect(shown.filter((r) => r.verdict === "better")).toHaveLength(6);
    expect(shown.filter((r) => r.verdict === "trade")).toHaveLength(3);
    expect(shown.filter((r) => r.verdict === "attributes")).toHaveLength(3);
    const text = guideText(gearGuide(), { uniques: f });
    expect(text).toContain("B5, Invented Base");
    expect(text).not.toContain("B6, Invented Base");
    expect(text).not.toContain("T3, Invented Base");
    expect(text).not.toContain("A3, Invented Base");
  });

  it("says in one sentence that none beats the assumed gear when no row has a verdict worth showing", () => {
    const f = findings([row("Item A", "no")], { measured: 12, candidates: 299 });
    const text = guideText(gearGuide(), { uniques: f });
    expect(text).toContain(
      "None of the 12 items measured in full (of 299 looked at) beats the assumed gear for this build.",
    );
    expect(text).not.toContain("### Better than");
    expect(text).not.toContain("Item A");
    expect(text).toContain("Found one?");
  });

  it("is laid out by the PDF too and does not change the guide's own numbers", () => {
    const g = gearGuide();
    const f = findings([row("Item A", "better")]);
    expect(guidePdf(g, { uniques: f }).bytes).not.toEqual(guidePdf(g).bytes);
    expect(guidePdf(g, { uniques: f }).bytes).toEqual(guidePdf(g, { uniques: f }).bytes);
    const blocks = guideBlocks(g, { uniques: f });
    const base = guideBlocks(g);
    // dropping the block gives the blocks of the guide alone
    const heading = blocks.findIndex((b) => b.kind === "h2" && b.text === "Unique items worth looking for");
    let end = blocks.findIndex((b, i) => i > heading && b.kind === "h2");
    if (end === -1) end = blocks.length;
    expect([...blocks.slice(0, heading), ...blocks.slice(end)]).toEqual(base);
  });

  it("goes with the player's level without changing either", () => {
    const f = findings([row("Item A", "better")]);
    const text = guideText(gearGuide(), { uniques: f, playerLevel: 5 });
    expect(text).toContain("## Where you are");
    expect(text).toContain("## Unique items worth looking for");
  });
});

describe("the summary of get_guide", () => {
  it("has no uniques part when none is asked for, says not measured for null, and lists the shown rows", () => {
    const g = gearGuide();
    expect(Object.keys(guideSummary(g))).not.toContain("uniques");
    expect(guideSummary(g, null, null).uniques).toEqual({ status: "not measured", next: "call get_uniques" });
    const f = findings([
      row("Item A", "better", { damageChange: 0.1234, survivalChange: -0.2 }),
      row("Item B", "no"),
      row("Item C", "attributes", { unmetAttributes: [{ attribute: "dex", required: 50, have: 30 }] }),
    ]);
    expect(guideSummary(g, null, f).uniques).toEqual({
      status: "measured",
      candidates: 299,
      measured: 10,
      shown: [
        {
          slot: "Helmet",
          name: "Item A, Invented Base",
          verdict: "better",
          damagePercent: 12.3,
          survivalPercent: -20,
        },
        {
          slot: "Helmet",
          name: "Item C, Invented Base",
          verdict: "attributes",
          damagePercent: 12.3,
          survivalPercent: 5,
          needs: "needs 20 more Dexterity",
        },
      ],
    });
  });
});

describe("a unique item the build wears", () => {
  it("keeps the bytes of a guide without uniques", () => {
    const answers = exactAnswers();
    for (const a of answers) {
      a.gearPlan = gearPlan();
      a.gearCheck = gearCheck();
      a.gearFacts = gearFacts();
    }
    const g = assembleGuide(input({ answers }));
    expect(guideText(gearGuide())).toBe(guideText(g));
    expect(gearGuide().gear?.uniques).toBeUndefined();
  });

  it("names it in its slot of the Gear block with its level, its lines and no rare mods", () => {
    const g = gearGuide({ last: [worn({ grantsSkill: "Skill G" })] });
    const text = guideText(g);
    const gear = text.slice(text.indexOf("## Gear"));
    const slot = gear.slice(gear.indexOf("- Slot Two:"), gear.indexOf("### Resistances"));
    expect(slot).toContain("- Slot Two: Item Q, Invented Base Two\n");
    expect(slot).toContain(
      "A unique item you chose. It can be worn from level 12; the steps before that level assume the rare piece.",
    );
    expect(slot).toContain("Not in the numbers: Invented line one");
    expect(slot).toContain("Not in the numbers: Invented line two");
    expect(slot).toContain("Grants the skill Skill G");
    expect(slot).not.toContain("Look for");
    expect(slot).not.toContain("Also assumed");
    // the other slot keeps its rare mods
    expect(gear).toContain("- Slot One: Invented Base One");
    expect(gear).toContain("Look for: +10% to Invented Resistance");
    // the lines are in the Gear block once, not in every step
    expect(text.split("Not in the numbers: Invented line one").length - 1).toBe(1);
  });

  it("is named in every step, and a step before its level says it assumes the rare piece", () => {
    const g = gearGuide({
      last: [worn()],
      first: [worn({ worn: false })],
    });
    const text = guideText(g);
    expect(g.sections[0]?.answer?.gearLook?.uniques).toEqual([
      "Slot Two: Item Q, Invented Base Two comes from level 12; this step assumes the rare piece",
    ]);
    expect(g.sections.at(-1)?.answer?.gearLook?.uniques).toEqual([
      "Slot Two: Item Q, Invented Base Two, the unique item you chose (from level 12)",
    ]);
    expect(text).toContain("Unique items:");
    expect(text).toContain(
      "- Slot Two: Item Q, Invented Base Two comes from level 12; this step assumes the rare piece",
    );
  });
});
