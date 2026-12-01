import { describe, expect, it } from "vitest";
import type { SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import type { SkillFactsFile } from "../rules/skill-facts";
import facts055 from "../rules/skill-facts/0.5.5.json?raw";
import {
  choose,
  comparisonFigure,
  ehpThreshold,
  type FinalRow,
  finalists,
  GATE_NEEDS,
  gainsSentence,
  gemAttributes,
  NO_UNIQUE_BETTER,
  nextUnique,
  type PreRow,
  pickCandidates,
  uniqueId,
  uniquesInvalid,
} from "./rule";

// Invented skills and rows; nothing here is game data.
const row = (name: string, extra: Partial<RankRow> = {}): RankRow => ({
  id: name.toLowerCase().replace(/ /g, "-"),
  name,
  gemType: "Spell",
  role: "damage",
  figure: 1000,
  damageKind: "hit",
  minionLimit: null,
  castTime: 1,
  reach: ["area"],
  needs: [],
  description: "Does a thing.",
  allMinions: null,
  ehp: 1000,
  weapon: null,
  ...extra,
});

const skill = (r: RankRow, attributes: SkillInfo["attributes"], tags: string[] = []): SkillInfo => ({
  id: r.id,
  name: r.name,
  gemType: r.gemType,
  tags,
  weaponTypes: [],
  minLevel: 1,
  attribute: attributes?.[0] ?? null,
  attributes,
});

const facts: SkillFactsFile = {
  gameVersion: "9.9.9",
  treeVersion: "9_9",
  checked: "2026-01-01",
  facts: [{ skill: "Fact Bomb", statement: "Needs a made-up thing.", source: "test" }],
};

function setup(
  rows: RankRow[],
  attrs: Record<string, SkillInfo["attributes"]> = {},
  tags: Record<string, string[]> = {},
) {
  const skills = new Map(rows.map((r) => [r.id, skill(r, attrs[r.name] ?? ["int"], tags[r.name] ?? [])]));
  return { skills };
}

describe("pickCandidates", () => {
  it("keeps a plain damage skill and orders by figure, then by name", () => {
    const rows = [row("Beta", { figure: 500 }), row("Alpha", { figure: 500 }), row("Gamma", { figure: 900 })];
    const { skills } = setup(rows);
    const out = pickCandidates(rows, skills, new Set(["int"]), null);
    expect(out.candidates.map((c) => c.name)).toEqual(["Gamma", "Alpha", "Beta"]);
    expect(out.setAside).toEqual([]);
  });

  it("does not list rows without a figure or of role movement or trigger", () => {
    const rows = [
      row("No Figure", { figure: 0 }),
      row("Dash", { role: "movement" }),
      row("Meta", { role: "trigger" }),
      row("Broken", { error: "x" }),
      row("Good"),
    ];
    const out = pickCandidates(rows, setup(rows).skills, new Set(["int"]), null);
    expect(out.candidates.map((c) => c.name)).toEqual(["Good"]);
    expect(out.skipped).toBe(4);
    expect(out.setAside).toEqual([]);
  });

  it("sets aside a skill whose largest requirements are not all main attributes of the class", () => {
    const rows = [row("Tied"), row("Single"), row("Other")];
    const { skills } = setup(rows, { Tied: ["str", "dex"], Single: ["str"], Other: ["int"] });
    const warrior = pickCandidates(rows, skills, new Set(["str"]), null);
    expect(warrior.candidates.map((c) => c.name)).toEqual(["Single"]);
    expect(warrior.setAside.map((s) => [s.name, s.code]).sort()).toEqual([
      ["Other", "class"],
      ["Tied", "class"],
    ]);
    const mercenary = pickCandidates(rows, skills, new Set(["str", "dex"]), null);
    expect(mercenary.candidates.map((c) => c.name).sort()).toEqual(["Single", "Tied"]);
  });

  it("lets every skill fit when the class has no main attributes in the data", () => {
    const rows = [row("Any")];
    const out = pickCandidates(rows, setup(rows, { Any: ["str"] }).skills, new Set(), null);
    expect(out.candidates).toHaveLength(1);
  });

  it("falls back to the single attribute of an answer without the list", () => {
    expect(gemAttributes({ ...skill(row("X"), undefined), attribute: "dex" })).toEqual(["dex"]);
    expect(gemAttributes({ ...skill(row("X"), undefined), attribute: null })).toEqual([]);
  });

  it("sets aside what needs preparation: needs, a mark in the description, a listed fact, a warcry", () => {
    const rows = [
      row("Needs", { needs: ["corpse"] }),
      row("Marked A", { description: "It can only hit things." }),
      row("Marked B", { description: "REQUIRES a thing" }),
      row("Marked C", { description: "Will Detonate afterwards" }),
      row("Marked D", { description: "Primed for a blast" }),
      row("Marked E", { description: "Can cull the weak" }),
      row("Fact Bomb"),
      row("Shout", { needs: ["warcry"] }),
      row("Tagged Shout", {}),
      row("Fine", { description: "Consumes a bonus if possible." }),
    ];
    const { skills } = setup(rows, {}, { "Tagged Shout": ["warcry"] });
    const out = pickCandidates(rows, skills, new Set(["int"]), facts);
    expect(out.candidates.map((c) => c.name)).toEqual(["Fine"]);
    expect(out.setAside.every((s) => s.code === "preparation")).toBe(true);
    expect(out.setAside).toHaveLength(9);
    expect(out.setAside[0]?.reason).toMatch(/preparation/);
  });

  it("does not set aside a skill whose fact says it needs another skill; the planner chooses that skill", () => {
    const rows = [
      row("Carrier", { description: "It requires a thing." }),
      row("Gated", { needs: ["corpse"] }),
      row("Fact Bomb"),
    ];
    const withNeeds: SkillFactsFile = {
      ...facts,
      facts: [
        ...facts.facts,
        {
          skill: "Carrier",
          statement: "It works only while you cast a Fire Spell yourself.",
          source: "test",
          needs: { types: ["Fire", "Spell"], verb: "cast" },
        },
      ],
    };
    const { skills } = setup(rows);
    const out = pickCandidates(rows, skills, new Set(["int"]), withNeeds);
    expect(out.candidates.map((c) => c.name)).toEqual(["Carrier"]);
    expect(out.setAside.map((s) => s.name).sort()).toEqual(["Fact Bomb", "Gated"]);
  });

  it("sets aside only the gate codes of needs; every other code is a candidate that carries it as gains", () => {
    const gates = ["corpse", "usage condition", "requires charges", "combo", "consumes rage"];
    const gains = [
      "consumes charges",
      "consumes broken armour",
      "channel",
      "stages",
      "detonates after time",
      "detonator",
      "shield",
      "consumes ailment",
    ];
    expect([...GATE_NEEDS]).toEqual(gates);
    const rows = [
      ...gates.map((c) => row(`Gate ${c}`, { needs: [c] })),
      ...gains.map((c) => row(`Gain ${c}`, { needs: [c] })),
    ];
    const { skills } = setup(rows);
    const out = pickCandidates(rows, skills, new Set(["int"]), null);
    expect(out.setAside.map((s) => s.name).sort()).toEqual(gates.map((c) => `Gate ${c}`).sort());
    expect(out.candidates.map((c) => c.name).sort()).toEqual(gains.map((c) => `Gain ${c}`).sort());
    for (const c of out.candidates) expect(c.gains).toEqual([c.name.replace("Gain ", "")]);
  });

  it("keeps a gate code out of gains and the order of the codes", () => {
    const mixed = row("Mixed", { needs: ["channel", "stages"] });
    const plain = row("Plain");
    const both = row("Both", { needs: ["channel", "corpse"] });
    const rows = [mixed, plain, both];
    const out = pickCandidates(rows, setup(rows).skills, new Set(["int"]), null);
    expect(out.candidates.find((c) => c.name === "Mixed")?.gains).toEqual(["channel", "stages"]);
    expect(out.candidates.find((c) => c.name === "Plain")?.gains).toEqual([]);
    expect(out.setAside.map((s) => s.name)).toEqual(["Both"]);
  });

  it("sets aside a skill the real fact file names: Snap", () => {
    const real = JSON.parse(facts055) as SkillFactsFile;
    const snap = row("Snap", { needs: ["consumes charges"] });
    const out = pickCandidates([snap], setup([snap]).skills, new Set(["int"]), real);
    expect(out.setAside).toMatchObject([{ name: "Snap", code: "preparation" }]);
  });

  it("writes the hint in plain words", () => {
    expect(gainsSentence([])).toBe("");
    expect(gainsSentence(undefined)).toBe("");
    expect(gainsSentence(["consumes charges"])).toBe(
      "The figure is the plain use; the skill gains from: charges.",
    );
    expect(gainsSentence(["consumes freeze", "consumes instillment", "consumes parried"])).toBe(
      "The figure is the plain use; the skill gains from: a frozen enemy, an elemental infusion, a parried enemy.",
    );
    expect(
      gainsSentence([
        "consumes broken armour",
        "channel",
        "stages",
        "detonates after time",
        "detonator",
        "shield",
        "something new",
      ]),
    ).toBe(
      "The figure is the plain use; the skill gains from: broken armour, channelling, stages built up, a delayed explosion, something to detonate, a shield, something new.",
    );
  });

  it("sets aside a skill that reaches no group, unless it is a minion skill", () => {
    const rows = [
      row("Single", { reach: [] }),
      row("Zombies", {
        reach: [],
        role: "minion",
        damageKind: "per minion",
        minionLimit: 4,
        figure: 100,
        allMinions: 400,
      }),
    ];
    const out = pickCandidates(rows, setup(rows).skills, new Set(["int"]), null);
    expect(out.candidates.map((c) => c.name)).toEqual(["Zombies"]);
    expect(out.candidates[0]?.figure).toBe(400);
    expect(out.candidates[0]?.minionRatio).toBe(4);
    expect(out.setAside).toMatchObject([{ name: "Single", code: "single-target" }]);
  });

  it("sets aside a per-minion row without a figure for all minions", () => {
    const rows = [row("Skeletons", { reach: [], damageKind: "per minion", role: "buff", figure: 50 })];
    const out = pickCandidates(rows, setup(rows).skills, new Set(["int"]), null);
    expect(out.candidates).toEqual([]);
    expect(out.setAside).toMatchObject([{ name: "Skeletons", code: "minions" }]);
  });

  it("names the first reason only, in the order class, preparation, single target, minions", () => {
    const rows = [row("Many", { needs: ["corpse"], reach: [] })];
    const out = pickCandidates(rows, setup(rows, { Many: ["str"] }).skills, new Set(["int"]), null);
    expect(out.setAside).toMatchObject([{ code: "class" }]);
    const again = pickCandidates(rows, setup(rows).skills, new Set(["int"]), null);
    expect(again.setAside).toMatchObject([{ code: "preparation" }]);
  });

  it("compares a per-minion row by all minions and any other row by its figure", () => {
    expect(comparisonFigure(row("A", { damageKind: "per minion", allMinions: 9, figure: 3 }))).toBe(9);
    expect(comparisonFigure(row("B", { damageKind: "hit", allMinions: 9, figure: 3 }))).toBe(3);
  });

  it("gives the same answer for the same rows in any input order", () => {
    const rows = ["a", "b", "c", "d"].map((n, i) => row(n.toUpperCase(), { figure: i % 2 === 0 ? 10 : 20 }));
    const { skills } = setup(rows);
    const first = pickCandidates(rows, skills, new Set(["int"]), null);
    const second = pickCandidates([...rows].reverse(), skills, new Set(["int"]), null);
    expect(second).toEqual(first);
  });
});

const pre = (name: string, order: number, compare: number, error?: string): PreRow => ({
  id: name,
  name,
  order,
  figure: compare,
  compare,
  damageKind: "hit",
  ehp: 1000,
  ...(error && { error }),
});

describe("finalists", () => {
  it("takes the best figures, breaks ties by candidate order and skips failures", () => {
    const rows = [
      pre("A", 0, 100),
      pre("B", 1, 300),
      pre("C", 2, 300),
      pre("D", 3, 50),
      pre("E", 4, 900, "x"),
    ];
    expect(finalists(rows).map((r) => r.name)).toEqual(["B", "C", "A"]);
    expect(finalists(rows, 2).map((r) => r.name)).toEqual(["B", "C"]);
  });
});

const fin = (
  name: string,
  asc: string,
  order: number,
  ascendancyOrder: number,
  compare: number,
  ehp: number | null,
  error?: string,
): FinalRow => ({
  id: name,
  name,
  ascendancy: asc,
  order,
  ascendancyOrder,
  figure: compare,
  compare,
  damageKind: "hit",
  ehp,
  code: null,
  ...(error && { error }),
});

describe("choose", () => {
  it("takes the highest figure among the builds that hold three quarters of the median EHP", () => {
    const rows = [
      fin("A", "x", 0, 0, 1000, 5999), // under 75 % of the median 8000: out
      fin("B", "x", 1, 0, 700, 10000),
      fin("C", "x", 2, 0, 800, 8000),
    ];
    expect(choose(rows)?.name).toBe("C");
    // exactly 75 % of the median: in
    expect(choose([fin("A", "x", 0, 0, 1000, 6000), ...rows.slice(1)])?.name).toBe("A");
  });

  it("does not let one very sturdy build push out the others", () => {
    const rows = [
      fin("A", "x", 0, 0, 500, 20000),
      fin("B", "x", 1, 0, 900, 9000), // under 75 % of the highest, well above 75 % of the median 9500
      fin("C", "x", 2, 0, 600, 9500),
    ];
    expect(choose(rows)?.name).toBe("B");
  });

  it("takes the lower middle value for an even count, and counts a build that loses", () => {
    // median of 4000, 9000, 10000, 20000 is 9000: the floor is 6750
    const rows = [
      fin("A", "x", 0, 0, 900, 4000),
      fin("B", "x", 1, 0, 100, 20000),
      fin("C", "x", 2, 0, 800, 9000),
      fin("D", "x", 3, 0, 700, 10000),
    ];
    expect(choose(rows)?.name).toBe("C");
  });

  it("breaks a tie by candidate order, then by ascendancy order", () => {
    const rows = [
      fin("B", "y", 1, 1, 500, 1000),
      fin("B", "x", 1, 0, 500, 1000),
      fin("A", "y", 0, 1, 500, 1000),
      fin("A", "x", 0, 0, 500, 1000),
    ];
    expect(choose(rows)).toMatchObject({ name: "A", ascendancy: "x" });
    expect(choose(rows.slice(0, 3))).toMatchObject({ name: "A", ascendancy: "y" });
  });

  it("ignores failed rows and answers null when nothing is left", () => {
    expect(choose([fin("A", "x", 0, 0, 0, null, "failed")])).toBeNull();
    expect(choose([])).toBeNull();
    expect(choose([fin("A", "x", 0, 0, 100, null), fin("B", "x", 1, 0, 200, null)])?.name).toBe("B");
  });
});

describe("nextUnique", () => {
  const r = (slot: string, name: string, verdict: string, damageChange: number | null) => ({
    slot,
    name,
    verdict,
    damageChange,
  });
  const none = new Set<string>();

  it("takes the largest damage gain among the better rows", () => {
    const rows = [
      r("Helmet", "A", "better", 0.1),
      r("Boots", "B", "better", 0.3),
      r("Gloves", "C", "better", 0.2),
    ];
    expect(nextUnique(rows, none, none)?.name).toBe("B");
  });

  it("looks at attributes rows only when no better row is left, however large their gain", () => {
    const rows = [r("Helmet", "A", "attributes", 0.9), r("Boots", "B", "better", 0.01)];
    expect(nextUnique(rows, none, none)?.name).toBe("B");
    expect(nextUnique(rows, new Set(["Boots"]), none)?.name).toBe("A");
  });

  it("never takes a trade or a no row, a failed row or a row without a damage gain", () => {
    const rows = [
      r("Helmet", "A", "trade", 0.9),
      r("Boots", "B", "no", 0.9),
      r("Gloves", "C", "better", null),
      r("Belt", "D", "better", -0.01),
      r("Amulet", "E", "better", 0),
    ];
    expect(nextUnique(rows, none, none)).toBeNull();
  });

  it("uses a place once and never tries an item again", () => {
    const rows = [
      r("Helmet", "A", "better", 0.3),
      r("Helmet", "B", "better", 0.2),
      r("Boots", "C", "better", 0.1),
    ];
    expect(nextUnique(rows, new Set(["Helmet"]), none)?.name).toBe("C");
    expect(nextUnique(rows, none, new Set([uniqueId("Helmet", "A")]))?.name).toBe("B");
    expect(nextUnique(rows, new Set(["Helmet", "Boots"]), none)).toBeNull();
  });

  it("breaks a tie by the engine's order of places, then by name", () => {
    const rows = [
      r("Boots", "A", "better", 0.2),
      r("Helmet", "Z", "better", 0.2),
      r("Helmet", "Y", "better", 0.2),
    ];
    expect(nextUnique(rows, none, none)).toMatchObject({ slot: "Helmet", name: "Y" });
    expect(
      nextUnique([r("Ring 2", "A", "better", 0.2), r("Ring 1", "B", "better", 0.2)], none, none)?.slot,
    ).toBe("Ring 1");
  });
});

describe("the check of the version with unique items", () => {
  const ok = { compare: 120, ehp: 900, plainCompare: 100, threshold: 800, missing: 0 };

  it("is valid when the requirements are met, the floor holds and the figure is higher", () => {
    expect(uniquesInvalid(ok)).toBeNull();
    expect(uniquesInvalid({ ...ok, ehp: 800 })).toBeNull();
  });

  it("names the first thing that fails", () => {
    expect(uniquesInvalid({ ...ok, missing: 1 })).toMatch(/lacks attributes/);
    expect(uniquesInvalid({ ...ok, ehp: 799 })).toMatch(/hit points/);
    expect(uniquesInvalid({ ...ok, ehp: null })).toMatch(/hit points/);
    expect(uniquesInvalid({ ...ok, compare: 100 })).toBe(NO_UNIQUE_BETTER);
    expect(uniquesInvalid({ ...ok, compare: 99 })).toBe(NO_UNIQUE_BETTER);
  });

  it("has no floor when the round gave no threshold", () => {
    expect(uniquesInvalid({ ...ok, ehp: 1, threshold: null })).toBeNull();
  });
});

describe("ehpThreshold", () => {
  it("is the floor times the median of the round, the same number choose holds builds to", () => {
    const rows = [
      fin("A", "x", 0, 0, 900, 4000),
      fin("B", "x", 1, 0, 100, 20000),
      fin("C", "x", 2, 0, 800, 9000),
    ];
    expect(ehpThreshold(rows)).toBe(0.75 * 9000);
    expect(ehpThreshold(rows, 0.5)).toBe(4500);
    expect(choose(rows)?.name).toBe("C");
    expect(ehpThreshold([])).toBeNull();
  });
});
