import { describe, expect, it } from "vitest";
import { endgamePenaltyOf, fitRequest } from "./fit";
import { checkpoints, input, order, points } from "./fixtures";
import { guideRequests } from "./guide";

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

  it("asks for helper skills only when they are on, with the left-out ones sorted", () => {
    expect(fitRequest({ ...base, companions: { exclude: ["y", "x"] } }).companions).toEqual({
      exclude: ["x", "y"],
    });
    expect(fitRequest(base)).not.toHaveProperty("companions");
  });

  it("sends the tolerance only with a non-empty prefer list, in the list's order", () => {
    expect(fitRequest({ ...base, prefer: ["z", "a"], preferWithin: 0.05 })).toMatchObject({
      prefer: ["z", "a"],
      preferWithin: 0.05,
    });
    expect(fitRequest({ ...base, prefer: [], preferWithin: 0.05 })).not.toHaveProperty("preferWithin");
    expect(fitRequest({ ...base, preferWithin: 0.05 })).not.toHaveProperty("prefer");
    expect(fitRequest({ ...base, prefer: ["a"] })).not.toHaveProperty("preferWithin");
  });

  it("names the resistance penalty and the weapon sets only when it has them", () => {
    expect(fitRequest(base)).not.toHaveProperty("resistancePenalty");
    expect(fitRequest({ ...base, resistancePenalty: -60 }).resistancePenalty).toBe(-60);
    expect(fitRequest({ ...base, weaponSetNodes: {} }).tree).not.toHaveProperty("weaponSetNodes");
    expect(fitRequest({ ...base, weaponSetNodes: { "1": [3] } }).tree.weaponSetNodes).toEqual({ "1": [3] });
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
