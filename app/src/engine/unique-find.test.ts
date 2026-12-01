import { describe, expect, it } from "vitest";
import type { NewBuildCode } from "./pool";
import type { Stats, UniqueCandidate, UniqueSlot, WornUnique } from "./protocol";
import {
  failedRow,
  orderRows,
  PICK_MAX,
  pickUniques,
  rowOf,
  type UniqueRow,
  uniqueVerdict,
  verdictWithAttributes,
  wearWith,
} from "./unique-find";

const cand = (
  name: string,
  slot: UniqueSlot,
  damageChange: number,
  survivalChange = 0,
  over: Partial<UniqueCandidate> = {},
): UniqueCandidate => ({
  name,
  base: "Base",
  slot,
  levelRequirement: 10,
  damageChange,
  survivalChange,
  unmetAttributes: [],
  notCalculated: [],
  grantsSkill: null,
  costsSurvival: survivalChange < 0,
  league: null,
  variant: null,
  ...over,
});

const ranking = (list: UniqueCandidate[]) => ({
  slots: (["Helmet", "Ring 1", "Gloves"] as UniqueSlot[]).map((slot) => ({
    slot,
    candidates: list.filter((c) => c.slot === slot),
  })),
});

const names = (list: ReturnType<typeof pickUniques>) => list.map((p) => p.candidate.name);

describe("the pre-selection", () => {
  it("takes per place the two best by damage change, from two percent", () => {
    const list = [
      cand("a", "Helmet", 0.5),
      cand("b", "Helmet", 0.3),
      cand("c", "Helmet", 0.2),
      cand("d", "Helmet", 0.01),
      cand("e", "Gloves", 0.019),
      cand("f", "Gloves", 0.02),
    ];
    expect(names(pickUniques(ranking(list), { level: 90, worn: [] }))).toEqual(["a", "b", "f"]);
  });

  it("adds the one best by the estimated survival change, from five percent, when it is not chosen already", () => {
    const worn = (s: number) => ({ damageChange: 0, survivalChange: s });
    const list = [
      cand("a", "Helmet", 0.5, -0.3, { worn: worn(0.5) }),
      cand("b", "Helmet", 0.4),
      cand("s1", "Helmet", 0.0, -0.1, { worn: worn(0.3) }),
      cand("s2", "Helmet", 0.0, -0.1, { worn: worn(0.2) }),
      cand("low", "Gloves", 0.0, 0.0, { worn: worn(0.049) }),
      cand("edge", "Ring 1", 0.0, 0.0, { worn: worn(0.05) }),
    ];
    // a is taken by damage, so the survival pick is the best of the others
    expect(names(pickUniques(ranking(list), { level: 90, worn: [] })).sort()).toEqual([
      "a",
      "b",
      "edge",
      "s1",
    ]);
  });

  it("leaves out items above the build's level and the item the build wears in that place", () => {
    const list = [
      cand("high", "Helmet", 0.9, 0, { levelRequirement: 41 }),
      cand("fits", "Helmet", 0.8, 0, { levelRequirement: 40 }),
      cand("worn", "Helmet", 0.7),
      cand("next", "Helmet", 0.6),
      cand("third", "Helmet", 0.5),
    ];
    expect(
      names(pickUniques(ranking(list), { level: 40, worn: [{ slot: "Helmet", name: "worn" }] })),
    ).toEqual(["fits", "next"]);
  });

  it("fits a ring in Ring 1, or in Ring 2 when Ring 1 wears a unique, and never an item a ring wears", () => {
    const list = [cand("r1", "Ring 1", 0.3), cand("r2", "Ring 1", 0.2)];
    expect(pickUniques(ranking(list), { level: 90, worn: [] }).map((p) => p.slot)).toEqual([
      "Ring 1",
      "Ring 1",
    ]);
    const second = pickUniques(ranking(list), { level: 90, worn: [{ slot: "Ring 1", name: "mine" }] });
    expect(second.map((p) => p.slot)).toEqual(["Ring 2", "Ring 2"]);
    const dup = pickUniques(ranking(list), { level: 90, worn: [{ slot: "Ring 2", name: "r1" }] });
    expect(names(dup)).toEqual(["r2"]);
    expect(dup[0]?.slot).toBe("Ring 1");
  });

  it("keeps at most twelve, by the larger of the two numbers, descending, ties by name", () => {
    const list: UniqueCandidate[] = [];
    for (let i = 0; i < 8; i++) list.push(cand(`h${i}`, "Helmet", 0.1 + i / 100));
    for (let i = 0; i < 8; i++) list.push(cand(`g${i}`, "Gloves", 0.1 + i / 100));
    const picked = pickUniques(ranking(list), { level: 90, worn: [] });
    expect(PICK_MAX).toBe(12);
    // two per place only: four in all, ordered by damage change, the tie of 0.17 and 0.16 by name
    expect(names(picked)).toEqual(["g7", "h7", "g6", "h6"]);
    const many = ranking(
      (["Helmet", "Gloves", "Ring 1"] as UniqueSlot[]).flatMap((slot) =>
        [0, 1, 2].map((i) =>
          cand(`${slot}${i}`, slot, 0.5, 0, { worn: { damageChange: 0, survivalChange: 0.4 } }),
        ),
      ),
    );
    expect(pickUniques(many, { level: 90, worn: [] }).length).toBeLessThanOrEqual(PICK_MAX);
  });

  it("orders ties by name and counts the survival number of an item picked by it", () => {
    const list = [
      cand("b", "Helmet", 0.3),
      cand("a", "Gloves", 0.3),
      cand("z", "Ring 1", 0.0, 0, { worn: { damageChange: 0, survivalChange: 0.4 } }),
    ];
    expect(names(pickUniques(ranking(list), { level: 90, worn: [] }))).toEqual(["z", "a", "b"]);
  });

  it("gives the same list for the same ranking", () => {
    const list = [cand("a", "Helmet", 0.5), cand("b", "Gloves", 0.4), cand("c", "Ring 1", 0.3)];
    expect(pickUniques(ranking(list), { level: 50, worn: [] })).toEqual(
      pickUniques(ranking([...list].reverse()), { level: 50, worn: [] }),
    );
  });

  it("puts the pick in its place of the list of worn items", () => {
    const pick = { candidate: cand("n", "Ring 1", 0.1), slot: "Ring 2" as const };
    expect(
      wearWith(
        [
          { slot: "Ring 1", name: "x" },
          { slot: "Ring 2", name: "old" },
          { slot: "Helmet", name: "h" },
        ],
        pick,
      ),
    ).toEqual([
      { slot: "Ring 1", name: "x" },
      { slot: "Helmet", name: "h" },
      { slot: "Ring 2", name: "n" },
    ]);
  });
});

describe("the verdict", () => {
  it("turns a row that would be shown into attributes when the build lacks them, and leaves no alone", () => {
    expect(verdictWithAttributes("better", 1)).toBe("attributes");
    expect(verdictWithAttributes("trade", 2)).toBe("attributes");
    expect(verdictWithAttributes("no", 2)).toBe("no");
    expect(verdictWithAttributes("better", 0)).toBe("better");
  });

  it.each([
    [0.02, -0.05, "better"],
    [0.02, -0.0501, "no"],
    [0.5, -0.05, "better"],
    [0.0, 0.02, "better"],
    [-0.02, 0.02, "better"],
    [-0.0201, 0.5, "no"],
    [0.01, 0.01, "no"],
    [0.1, -0.0501, "trade"],
    [0.0999, -0.3, "no"],
    [0.3, -0.5, "trade"],
    [-0.1, -0.1, "no"],
  ] as const)("damage %f and survival %f is %s", (d, s, verdict) => {
    expect(uniqueVerdict(d, s)).toBe(verdict);
  });
});

const header = { damage: 1000, totalEhp: 2000 };
const pick = {
  candidate: cand("n", "Helmet", 0.1, 0, { base: "From ranking", levelRequirement: 5 }),
  slot: "Helmet" as const,
};
const said = (over: Partial<WornUnique> = {}): WornUnique => ({
  slot: "Helmet",
  name: "n",
  base: "Said Base",
  levelRequirement: 12,
  worn: true,
  notCalculated: ["a line"],
  grantsSkill: "Some Skill",
  unmetAttributes: [{ attribute: "str", required: 50, have: 40 }],
  ...over,
});
const fitOf = (over: Partial<NewBuildCode> = {}): NewBuildCode =>
  ({
    code: "c",
    gear: [],
    skillDisabled: null,
    stats: { TotalDPS: 1100, CombinedDPS: 900, TotalEHP: 2100, Life: 600 } as unknown as Stats,
    gearCheck: [{ element: "fire", resist: 75, cap: 75, atCap: true }],
    uniques: [said()],
    ...over,
  }) as NewBuildCode;

describe("a row", () => {
  it("takes the changes from the fit against the header and everything else from the engine's answer", () => {
    const row = rowOf(pick, fitOf(), header);
    expect(row).toMatchObject({
      slot: "Helmet",
      name: "n",
      base: "Said Base",
      levelRequirement: 12,
      // it would be better, but the build lacks Strength for it
      verdict: "attributes",
      notCalculated: ["a line"],
      grantsSkill: "Some Skill",
      unmetAttributes: [{ attribute: "str", required: 50, have: 40 }],
      resistances: [{ element: "fire", resist: 75, cap: 75, atCap: true }],
      numbers: { damage: 1100, life: 600, totalEhp: 2100 },
    });
    expect(row.damageChange).toBeCloseTo(0.1, 12);
    expect(row.survivalChange).toBeCloseTo(0.05, 12);
  });

  it("uses the larger of the two damage numbers", () => {
    const row = rowOf(
      pick,
      fitOf({ stats: { TotalDPS: 100, CombinedDPS: 1300, TotalEHP: 2000, Life: 1 } as unknown as Stats }),
      header,
    );
    expect(row.numbers?.damage).toBe(1300);
    expect(row.damageChange).toBeCloseTo(0.3, 12);
    expect(row.verdict).toBe("attributes");
    const fits = rowOf(
      pick,
      fitOf({
        stats: { TotalDPS: 100, CombinedDPS: 1300, TotalEHP: 2000, Life: 1 } as unknown as Stats,
        uniques: [said({ unmetAttributes: [] })],
      }),
      header,
    );
    expect(fits.verdict).toBe("better");
  });

  it("is a failed row with its sentence when the fit gave no numbers or does not say the item was worn", () => {
    for (const bad of [
      fitOf({ skillDisabled: "The skill cannot be used" }),
      fitOf({ stats: undefined }),
      fitOf({ uniques: [] }),
      fitOf({ uniques: [said({ worn: false })] }),
    ]) {
      const row = rowOf(pick, bad, header);
      expect(row.verdict).toBe("no");
      expect(row.damageChange).toBeNull();
      expect(row.numbers).toBeNull();
      expect(row.error).toMatch(/\.$/);
    }
    expect(failedRow(pick, "It broke")).toMatchObject({
      name: "n",
      base: "From ranking",
      error: "It broke.",
    });
  });
});

describe("the order of the rows", () => {
  const row = (name: string, verdict: UniqueRow["verdict"], d: number | null): UniqueRow => ({
    ...failedRow(pick, "x"),
    name,
    verdict,
    damageChange: d,
  });
  it("is better, trade, no; inside by damage change descending, a failed row last, then by name", () => {
    const rows = [
      row("no-low", "no", -0.2),
      row("trade", "trade", 0.4),
      row("fail", "no", null),
      row("better-b", "better", 0.1),
      row("better-a", "better", 0.1),
      row("better-top", "better", 0.3),
      row("no-high", "no", 0.0),
    ];
    expect(orderRows(rows).map((r) => r.name)).toEqual([
      "better-top",
      "better-a",
      "better-b",
      "trade",
      "no-high",
      "no-low",
      "fail",
    ]);
  });
});
