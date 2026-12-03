import { describe, expect, it } from "vitest";
import type { CampaignFile } from "../rules/campaign";
import { endgamePenaltyOf, fitRequest, penaltyAtLevel } from "./fit";
import { checkpoints, input, order, points } from "./fixtures";
import { guideRequests, inputIdOf, inputRequestOf } from "./guide";

const base = {
  className: "Class X",
  ascendancyName: "Ascendancy Y",
  level: 60,
  nodes: [5, 1, 3],
  attributeChoices: { "3": "strength" as const },
  tier: "typical" as const,
  exclude: ["b", "a"],
  companions: null,
};

describe("fitRequest", () => {
  it("sorts the nodes and the left-out gems, counts the quests up to the level and carries the level into the tree", () => {
    expect(fitRequest(base)).toEqual({
      level: 60,
      reasons: true,
      tree: {
        className: "Class X",
        ascendancyName: "Ascendancy Y",
        level: 60,
        nodes: [1, 3, 5],
        attributeChoices: { "3": "strength" },
      },
      tier: "typical",
      exclude: ["a", "b"],
      questsUpTo: 60,
    });
  });

  it("asks the engine to choose the quest rewards unless it is given the choices to apply", () => {
    expect(fitRequest(base)).not.toHaveProperty("questChoices");
    const given = [{ key: "q", option: "a", why: "damage" as const }];
    expect(fitRequest({ ...base, questChoices: given }).questChoices).toEqual(given);
    expect(fitRequest({ ...base, questChoices: [] }).questChoices).toEqual([]);
  });

  it("asks for helper skills only when they are on, with the left-out ones sorted", () => {
    expect(fitRequest({ ...base, companions: { exclude: ["y", "x"] } }).companions).toEqual({
      exclude: ["x", "y"],
    });
    expect(fitRequest(base)).not.toHaveProperty("companions");
  });

  it("names the resistance penalty and the weapon sets only when it has them", () => {
    expect(fitRequest(base)).not.toHaveProperty("resistancePenalty");
    expect(fitRequest({ ...base, resistancePenalty: -60 }).resistancePenalty).toBe(-60);
    expect(fitRequest({ ...base, weaponSetNodes: {} }).tree).not.toHaveProperty("weaponSetNodes");
    expect(fitRequest({ ...base, weaponSetNodes: { "1": [3] } }).tree.weaponSetNodes).toEqual({ "1": [3] });
  });

  it("sends the unique items sorted by place, with only the place and the name, and none for none", () => {
    expect(fitRequest(base)).not.toHaveProperty("uniques");
    expect(fitRequest({ ...base, uniques: [] })).not.toHaveProperty("uniques");
    const given = [
      { slot: "Weapon 1" as const, name: "w", extra: 1 },
      { slot: "Ring 2" as const, name: "r2" },
      { slot: "Helmet" as const, name: "h" },
      { slot: "Ring 1" as const, name: "r1" },
    ];
    expect(fitRequest({ ...base, uniques: given }).uniques).toEqual([
      { slot: "Helmet", name: "h" },
      { slot: "Ring 1", name: "r1" },
      { slot: "Ring 2", name: "r2" },
      { slot: "Weapon 1", name: "w" },
    ]);
    // the caller's list is not changed
    expect(given[0]?.slot).toBe("Weapon 1");
  });

  it("is the request of the guide's steps too, which send the build's unique items (a stand-in step sends none)", async () => {
    const plain = input();
    const worn = input({ build: { ...plain.build, uniques: [{ slot: "Helmet", name: "h" }] } });
    for (const request of guideRequests(worn))
      expect(request.uniques).toEqual([{ slot: "Helmet", name: "h" }]);
    for (const request of guideRequests(plain)) expect(request).not.toHaveProperty("uniques");
    expect(guideRequests(worn).at(-1)).toEqual({
      ...guideRequests(plain).at(-1),
      uniques: [{ slot: "Helmet", name: "h" }],
    });
    // a guide of a build with unique items is another input; without them the id is as it was
    expect(await inputIdOf(inputRequestOf(worn))).not.toBe(await inputIdOf(inputRequestOf(plain)));
    expect(await inputIdOf({ ...inputRequestOf(plain), uniques: [] })).toBe(
      await inputIdOf(inputRequestOf(plain)),
    );
    const two = inputRequestOf({
      ...worn,
      build: {
        ...plain.build,
        uniques: [
          { slot: "Helmet", name: "h" },
          { slot: "Belt", name: "b" },
        ],
      },
    });
    expect(await inputIdOf({ ...two, uniques: [...(two.uniques ?? [])].reverse() })).toBe(
      await inputIdOf(two),
    );
  });

  it("is the request the guide sends for its last step, for the same inputs", () => {
    const requests = guideRequests(input());
    const last = requests.at(-1);
    const cp = checkpoints.at(-1);
    const tree = last?.tree;
    expect(cp).toBeDefined();
    expect(tree).toBeDefined();
    expect(
      fitRequest({
        className: tree?.className ?? "",
        ascendancyName: tree?.ascendancyName ?? "",
        level: cp?.level ?? 0,
        nodes: tree?.nodes ?? [],
        attributeChoices: tree?.attributeChoices ?? {},
        tier: last?.tier ?? "typical",
        exclude: last?.exclude ?? [],
        companions: last?.companions && typeof last.companions === "object" ? last.companions : null,
        resistancePenalty: last?.resistancePenalty,
      }),
    ).toEqual(last);
    expect(fitRequest(base)).not.toHaveProperty("slotUpgrades");
    expect(fitRequest({ ...base, slotUpgrades: false })).not.toHaveProperty("slotUpgrades");
    // the slots to upgrade first are asked for up to the end of the campaign (the last act's checkpoint), not after it
    const campaignEnd = Math.max(...checkpoints.filter((c) => c.act !== undefined).map((c) => c.level));
    expect(campaignEnd).toBeGreaterThan(0);
    expect(requests.some((r) => r.slotUpgrades === true)).toBe(true);
    requests.forEach((r, i) => {
      expect(r.slotUpgrades === true).toBe((checkpoints[i]?.level ?? 0) <= campaignEnd);
    });
    expect(order.passive.length + points.length).toBeGreaterThan(0);
  });
});

describe("endgamePenaltyOf", () => {
  it("is the last entry of the penalty list", () => {
    const text = JSON.stringify({
      resistancePenalty: { entries: [{ penalty: 0 }, { penalty: -10 }, { penalty: -60 }] },
    });
    expect(endgamePenaltyOf(text)).toBe(-60);
  });

  it("says nothing for a text without a list or that is not JSON", () => {
    expect(endgamePenaltyOf("{}")).toBeUndefined();
    expect(endgamePenaltyOf(JSON.stringify({ resistancePenalty: { entries: [] } }))).toBeUndefined();
    expect(endgamePenaltyOf("not json")).toBeUndefined();
  });
});

describe("penaltyAtLevel", () => {
  const text = JSON.stringify({
    resistancePenalty: {
      entries: [
        { label: "Act 1 (0%)", penalty: 0 },
        { label: "Act 2 (-10%)", penalty: -10 },
        { label: "Endgame (-60%)", penalty: -60 },
      ],
    },
  });
  const facts = (...ends: number[]) =>
    ({
      facts: ends.map((last, i) => ({ id: `acts.act${i + 1}`, values: { lastAreaLevel: last } })),
    }) as unknown as CampaignFile;

  it("is the entry of the act the level lies in, and the last entry after the campaign", () => {
    expect([1, 10, 11, 20].map((l) => penaltyAtLevel(text, facts(10, 20), l))).toEqual([0, 0, -10, -10]);
    expect(penaltyAtLevel(text, facts(10, 20), 21)).toBe(-60);
  });

  it("is the last entry without campaign facts, and undefined without a list or for an act the list lacks", () => {
    expect(penaltyAtLevel(text, null, 5)).toBe(-60);
    expect(penaltyAtLevel("{}", null, 5)).toBeUndefined();
    expect(penaltyAtLevel("not json", null, 5)).toBeUndefined();
    expect(penaltyAtLevel(text, facts(10, 20, 30), 25)).toBeUndefined();
  });
});
