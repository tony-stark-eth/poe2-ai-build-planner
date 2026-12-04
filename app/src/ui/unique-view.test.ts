import { describe, expect, it } from "vitest";
import type { UniqueFindings, UniqueRow } from "../engine/unique-find";
import {
  attributeSentence,
  findingsView,
  percentText,
  splitName,
  uniqueBusySentence,
  uniqueRunFraction,
  uniquesViewOf,
  wornView,
} from "./unique-view";

const row = (over: Partial<UniqueRow> = {}): UniqueRow => ({
  slot: "Gloves",
  name: "Item A, Base One",
  base: "Base One",
  levelRequirement: 45,
  verdict: "better",
  damageChange: 0.123,
  survivalChange: -0.04,
  numbers: { damage: 1, life: 1, totalEhp: 1 },
  resistances: [],
  unmetAttributes: [],
  notCalculated: [],
  grantsSkill: null,
  ...over,
});

const findings = (rows: UniqueRow[], over: Partial<UniqueFindings> = {}): UniqueFindings => ({
  fingerprint: "f",
  level: 60,
  tier: "typical",
  header: { damage: 100, totalEhp: 100 },
  candidates: 299,
  measured: 10,
  rows,
  ...over,
});

describe("percent wording", () => {
  it("signs a change and rounds to one decimal", () => {
    expect(percentText(0.123)).toBe("+12.3 %");
    expect(percentText(-0.0404)).toBe("-4.0 %");
  });
  it("says about the same within half a percent either way", () => {
    expect(percentText(0.0049)).toBe("about the same");
    expect(percentText(-0.0049)).toBe("about the same");
    expect(percentText(0)).toBe("about the same");
    expect(percentText(0.005)).toBe("+0.5 %");
    expect(percentText(-0.005)).toBe("-0.5 %");
  });
  it("says so when the fit gave no number", () => {
    expect(percentText(null)).toBe("not calculated");
  });
});

describe("attribute sentence", () => {
  it("names what is missing in words", () => {
    expect(attributeSentence([{ attribute: "str", required: 41, have: 12 }])).toBe("needs 29 more Strength");
    expect(
      attributeSentence([
        { attribute: "str", required: 41, have: 12 },
        { attribute: "dex", required: 41, have: 7 },
      ]),
    ).toBe("needs 29 more Strength and 34 more Dexterity");
  });
  it("is empty when nothing is missing", () => {
    expect(attributeSentence([])).toBe("");
    expect(attributeSentence([{ attribute: "int", required: 10, have: 10 }])).toBe("");
  });
});

describe("the groups", () => {
  it("shows only groups with rows, in the fixed order, with the row's words", () => {
    const view = findingsView(
      findings([
        row({ name: "Item B, Base Two", verdict: "trade", damageChange: 0.3, survivalChange: -0.11 }),
        row(),
        row({
          name: "Item C, Base Three",
          verdict: "attributes",
          unmetAttributes: [{ attribute: "dex", required: 56, have: 22 }],
          notCalculated: ["Invented line one", "Invented line two"],
          grantsSkill: "Invented Skill",
        }),
        row({ name: "Item D, Base Four", verdict: "no" }),
      ]),
    );
    expect(view.groups.map((g) => g.title)).toEqual([
      "Better than the assumed piece",
      "More damage, less survival",
      "Would help, but your build lacks the attributes",
    ]);
    const first = view.groups[0]?.rows[0];
    expect(first).toMatchObject({
      name: "Item A",
      base: "Base One",
      wearName: "Item A, Base One",
      slot: "Gloves",
      level: "from level 45",
      damage: "Damage +12.3 %",
      survival: "Survival -4.0 %",
      notCalculated: null,
      grants: null,
      lacks: null,
    });
    const last = view.groups[2]?.rows[0];
    expect(last?.lacks).toBe(
      "Your character cannot wear it yet: needs 34 more Dexterity. Wear it, then tap Optimise: it can switch attribute nodes you already have to what is missing.",
    );
    expect(last?.notCalculated).toEqual({
      summary: "2 effects are not in the numbers",
      lines: ["Invented line one", "Invented line two"],
    });
    expect(last?.grants).toBe("Grants the skill Invented Skill");
  });

  it("says one effect in the singular", () => {
    const v = findingsView(findings([row({ notCalculated: ["x"] })]));
    expect(v.groups[0]?.rows[0]?.notCalculated?.summary).toBe("1 effect is not in the numbers");
  });

  it("counts what did not help in the one line under the groups", () => {
    const v = findingsView(
      findings([row(), row({ verdict: "no" }), row({ verdict: "no", error: "failed", damageChange: null })]),
    );
    expect(v.summary).toBe(
      "10 items calculated in full, 299 looked at; 1 did not help; 1 could not be calculated",
    );
    expect(findingsView(findings([row()], { measured: 1 })).summary).toBe(
      "1 item calculated in full, 299 looked at",
    );
  });

  it("says none beats the assumed gear when no group has a row", () => {
    const v = findingsView(findings([row({ verdict: "no" })]));
    expect(v.groups).toEqual([]);
    expect(v.none).toBe("No unique item beats the assumed gear for this build.");
    expect(findingsView(findings([row()])).none).toBeNull();
  });
});

describe("the state of the section", () => {
  it("is idle with the intro and the button", () => {
    const v = uniquesViewOf({ kind: "idle" }, false);
    expect(v).toMatchObject({ kind: "idle", button: "Find unique items" });
  });
  it("counts items while measuring and builds while fitting, without a time", () => {
    const m = uniquesViewOf(
      { kind: "running", fingerprint: "f", phase: "measuring", done: 30, total: 299 },
      false,
    );
    expect(m).toMatchObject({ kind: "running", text: "Measuring 30 of 299 unique items" });
    const f = uniquesViewOf(
      { kind: "running", fingerprint: "f", phase: "fitting", done: 3, total: 10 },
      false,
    );
    expect(f).toMatchObject({ text: "Calculating the build with each of the best 10: 3 done" });
    expect(JSON.stringify([m, f])).not.toMatch(/second|minute|left|remaining/);
  });
  it("has a bar that only grows", () => {
    const at = (phase: "measuring" | "fitting", done: number, total: number) =>
      uniqueRunFraction({ kind: "running", fingerprint: "f", phase, done, total });
    expect(at("measuring", 0, 0)).toBeNull();
    expect(at("measuring", 299, 299)).toBe(0.25);
    expect(at("fitting", 0, 10)).toBe(0.25);
    expect(at("fitting", 10, 10)).toBe(1);
  });
  it("does not show an old list when the build changed", () => {
    const v = uniquesViewOf({ kind: "ready", fingerprint: "f", findings: findings([row()]) }, true);
    expect(v).toMatchObject({ kind: "stale", button: "Measure again" });
    expect(v).not.toHaveProperty("groups");
  });
  it("shows a failure and a superseded run with the button again", () => {
    expect(uniquesViewOf({ kind: "failed", fingerprint: "f", message: "Invented failure." }, false)).toEqual({
      kind: "failed",
      text: "Invented failure.",
      button: "Measure again",
    });
    expect(uniquesViewOf({ kind: "superseded" }, false)).toMatchObject({ kind: "failed" });
  });
  it("names what runs when the start was answered busy", () => {
    const none = { optimise: false, guide: false, rank: false, best: false, fit: false };
    expect(uniqueBusySentence({ ...none, optimise: true })).toMatch(/Optimise is running/);
    expect(uniqueBusySentence({ ...none, guide: true })).toMatch(/leveling guide/);
    expect(uniqueBusySentence({ ...none, rank: true })).toMatch(/ranked/);
    expect(uniqueBusySentence({ ...none, best: true })).toMatch(/best-build/);
    expect(uniqueBusySentence({ ...none, fit: true })).toMatch(/Gear and gems/);
  });
});

describe("names and the worn item", () => {
  it("splits the engine's spelling at the first comma", () => {
    expect(splitName("Item A, Base One")).toEqual({ name: "Item A", base: "Base One" });
    expect(splitName("Item A")).toEqual({ name: "Item A", base: "" });
  });
  it("says what a worn item lacks, when it can be worn and what is left out", () => {
    const v = wornView({
      slot: "Helmet",
      name: "Item E, Base Five",
      base: "Base Five",
      levelRequirement: 52,
      worn: true,
      notCalculated: ["Invented line"],
      grantsSkill: "Invented Skill",
      unmetAttributes: [{ attribute: "str", required: 40, have: 12 }],
    });
    expect(v).toMatchObject({
      name: "Item E",
      base: "Base Five",
      label: "Unique item",
      level: "Can be worn from level 52",
      grants: "Grants the skill Invented Skill",
      lacks: "Your character cannot wear it yet: needs 28 more Strength.",
      pending: false,
    });
    expect(v.notCalculated?.summary).toBe("1 effect is not in the numbers");
  });
  it("marks an item the level does not allow yet", () => {
    const v = wornView({
      slot: "Helmet",
      name: "Item E",
      base: "Base Five",
      levelRequirement: 52,
      worn: false,
      notCalculated: [],
      grantsSkill: null,
      unmetAttributes: [],
    });
    expect(v.pending).toBe(true);
    expect(v.level).toContain("until then this place keeps the assumed piece");
  });
});
