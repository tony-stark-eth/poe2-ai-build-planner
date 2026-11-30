import { describe, expect, it } from "vitest";
import { input } from "./fixtures";
import { assembleGuide, guideRequests } from "./guide";
import { preferredSupports, SUPPORT_PREFER_WITHIN } from "./prefer";

// invented step lists: 2 sockets up to level 19, 3 up to 39, 4 from 40; tier cap 1 up to 29, 2 up to 49, 3 from 50
const rules = {
  assumptions: {
    supportSockets: [
      { fromLevel: 1, toLevel: 19, value: 2 },
      { fromLevel: 20, toLevel: 39, value: 3 },
      { fromLevel: 40, toLevel: 100, value: 4 },
    ],
    supportTier: [
      { fromLevel: 1, toLevel: 29, value: 1 },
      { fromLevel: 30, toLevel: 49, value: 2 },
      { fromLevel: 50, toLevel: 100, value: 3 },
    ],
  },
};
const finished = [
  { id: "s.a", tier: 1 },
  { id: "s.b", tier: 3 },
  { id: "s.c", tier: 2 },
  { id: "s.d", tier: 1 },
  { id: "s.e", tier: 3 },
];

describe("preferredSupports", () => {
  it("takes the next gems of the finished build, in its order, as far as sockets and tier cap allow", () => {
    const out = preferredSupports(finished, [10, 25, 35, 45, 60], rules);
    expect(out.get(10)).toEqual(["s.a", "s.d"]);
    expect(out.get(25)).toEqual(["s.a", "s.d"]);
    expect(out.get(35)).toEqual(["s.a", "s.d", "s.c"]);
    expect(out.get(45)).toEqual(["s.a", "s.d", "s.c"]); // the tier-3 gems wait for their cap
    expect(out.get(60)).toEqual(["s.a", "s.d", "s.c", "s.b"]);
  });

  it("never lets a gem leave: each step holds the step before's list as its start", () => {
    const levels = [5, 15, 22, 31, 42, 55, 70, 90];
    const out = preferredSupports(finished, levels, rules);
    let before: string[] = [];
    for (const level of levels) {
      const now = out.get(level) ?? [];
      expect(now.slice(0, before.length)).toEqual(before);
      before = now;
    }
  });

  it("sorts the levels, counts a level once and does not depend on the order it is given in", () => {
    expect(preferredSupports(finished, [60, 10, 10, 35], rules)).toEqual(
      preferredSupports(finished, [10, 35, 60], rules),
    );
  });

  it("gives the same answer twice and does not change its inputs", () => {
    const copy = JSON.stringify(finished);
    expect(preferredSupports(finished, [10, 60], rules)).toEqual(
      preferredSupports(finished, [10, 60], rules),
    );
    expect(JSON.stringify(finished)).toBe(copy);
  });

  it("prefers nothing when the rules do not hold both step lists, or the build has no gems", () => {
    expect(preferredSupports(finished, [10, 60], {}).size).toBe(0);
    expect(preferredSupports(finished, [10, 60], null).size).toBe(0);
    expect(
      preferredSupports(finished, [10], { assumptions: { supportSockets: rules.assumptions.supportSockets } })
        .size,
    ).toBe(0);
    expect(
      preferredSupports(finished, [10], { assumptions: { supportSockets: "x", supportTier: [] } }).size,
    ).toBe(0);
    for (const list of preferredSupports([], [10, 60], rules).values()) expect(list).toEqual([]);
  });

  it("skips a gem without an id", () => {
    expect(
      preferredSupports(
        [
          { id: "", tier: 1 },
          { id: "s.a", tier: 1 },
        ],
        [10],
        rules,
      ).get(10),
    ).toEqual(["s.a"]);
  });
});

describe("the guide's requests with preferred Support Gems", () => {
  const withRules = () => {
    const i = input();
    return {
      ...i,
      build: { ...i.build, supports: finished },
      pack: { rules: { resistancePenalty: undefined, assumptions: rules.assumptions } },
    };
  };

  it("carries prefer on every step but the last, and not on a step without finished gems", () => {
    const requests = guideRequests(withRules());
    expect(requests.length).toBeGreaterThan(2);
    for (const r of requests.slice(0, -1)) {
      expect(r.prefer?.length).toBeGreaterThan(0);
      expect(r.preferWithin).toBe(SUPPORT_PREFER_WITHIN);
    }
    expect(requests.at(-1)).not.toHaveProperty("prefer");
    expect(requests.at(-1)).not.toHaveProperty("preferWithin");
    for (const r of guideRequests(input())) expect(r).not.toHaveProperty("prefer");
  });

  it("is the same twice and never takes a gem back from one step to the next", () => {
    const a = guideRequests(withRules());
    expect(guideRequests(withRules())).toEqual(a);
    let before: string[] = [];
    for (const r of a.slice(0, -1)) {
      expect((r.prefer ?? []).slice(0, before.length)).toEqual(before);
      before = r.prefer ?? [];
    }
  });

  it("leaves the steps of a stand-in skill without prefer", () => {
    const first = guideRequests(withRules())[0];
    const level = first?.level ?? 1;
    const requests = guideRequests({
      ...withRules(),
      standIn: [{ from: 1, to: level, id: "k.stand", name: "Stand" }],
    });
    expect(requests[0]?.skill).toBe("k.stand");
    expect(requests[0]).not.toHaveProperty("prefer");
    expect(requests[0]).not.toHaveProperty("preferWithin");
    expect(requests[1]?.prefer?.length).toBeGreaterThan(0);
  });

  it("names the rule among the assumptions only when the build has Support Gems", () => {
    const text = (supports?: { id: string; tier: number }[]) => {
      const i = input();
      return assembleGuide({ ...i, build: { ...i.build, ...(supports && { supports }) } }).assumptions.join(
        "\n",
      );
    };
    expect(text(finished)).toContain("finished build's Support Gems");
    expect(text(finished)).toContain(`${Math.round(SUPPORT_PREFER_WITHIN * 100)} percent`);
    expect(text()).not.toContain("finished build's Support Gems");
  });
});
