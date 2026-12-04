import { describe, expect, it } from "vitest";
import { whereYouAre } from "./blocks";
import { exactAnswers, input, node } from "./fixtures";
import { assembleGuide, type Guide, type OrderNode } from "./guide";
import { type NodeReach, reachGroups, reachLevels } from "./reach";

const PASSIVE = [0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20];
const ASCENDANCY = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3];
const pointsByLevel = PASSIVE.map((passive, i) => ({ passive, ascendancy: ASCENDANCY[i] as number }));
const fixture = (): Guide => assembleGuide(input({ answers: exactAnswers(), pointsByLevel }));

/** A guide of one step (level 40) over the given nodes and table, for the cases the fixture does not hold. */
const single = (
  passive: OrderNode[],
  table: Array<[number, number]>,
  ascendancy: OrderNode[] = [],
): Guide => {
  const g = fixture();
  return {
    ...g,
    sections: [
      {
        ...(g.sections[0] as Guide["sections"][number]),
        level: table.length,
        passiveNodes: passive,
        ascendancyNodes: ascendancy,
      },
    ],
    pointsByLevel: table.map(([p, a]) => ({ passive: p, ascendancy: a })),
  };
};
const big = (id: number, name = `Node ${id}`) => node(id, undefined, "notable", name);
const free = (id: number): OrderNode => ({ ...node(id), free: true });
const levels = (r: NodeReach[]) => r.map((x) => x.level);

describe("reachLevels", () => {
  it("agrees with whereYouAre: the nodes reached at level L are those with a level of at most L", () => {
    const g = fixture();
    for (let level = 2; level <= 20; level++) {
      const w = whereYouAre(g, level)?.have.atLevel;
      const r = reachLevels(g, level);
      expect(w).toBeDefined();
      expect(r).not.toBeNull();
      const s = g.sections.find((x) => x.level >= level) ?? (g.sections.at(-1) as Guide["sections"][number]);
      for (const key of ["passive", "ascendancy"] as const) {
        const list = (key === "passive" ? s.passiveNodes : s.ascendancyNodes).length;
        const open = (r as NonNullable<typeof r>)[key];
        expect(list - open.length).toBe((w as NonNullable<typeof w>)[key].taken);
        // every listed node lies after the level
        for (const x of open) expect(x.level === null || x.level > level).toBe(true);
        // for every later level of the same step the count matches whereYouAre
        for (let l2 = level; l2 <= s.level; l2++) {
          const w2 = whereYouAre(g, l2)?.have.atLevel;
          const taken = list - open.length + open.filter((x) => x.level !== null && x.level <= l2).length;
          expect(taken).toBe((w2 as NonNullable<typeof w2>)[key].taken);
        }
      }
    }
  });

  it("gives hand-counted levels", () => {
    // five paid nodes; points 0,0,1,1,2,2,2,... at levels 1 to 7 (one point at level 3, a second at level 5)
    const g = single(
      [node(1), node(2), big(3), node(4), big(5)],
      [0, 0, 1, 1, 2, 2, 3, 4, 4, 5].map((p) => [p, 0] as [number, number]),
    );
    const r = reachLevels(g, 3) as NonNullable<ReturnType<typeof reachLevels>>;
    expect(r.passive.map((x) => x.node.id)).toEqual([2, 3, 4, 5]);
    expect(levels(r.passive)).toEqual([5, 7, 8, 10]);
  });

  it("takes a free node with the node before it and counts one at the step start as taken", () => {
    const g = single(
      [free(1), node(2), free(3), node(4)],
      [
        [0, 0],
        [1, 0],
        [1, 0],
        [2, 0],
        [2, 0],
      ],
    );
    const r = reachLevels(g, 2) as NonNullable<ReturnType<typeof reachLevels>>;
    // level 2 buys one point: nodes 1 (free), 2 and 3 (free with 2)
    expect(r.passive.map((x) => x.node.id)).toEqual([4]);
    expect(levels(r.passive)).toEqual([4]);
  });

  it("counts ascendancy points against ascendancy nodes only", () => {
    const g = single(
      [node(1), node(2)],
      [
        [0, 0],
        [2, 0],
        [2, 0],
        [2, 1],
        [2, 2],
      ],
      [node(101), node(102)],
    );
    const r = reachLevels(g, 2) as NonNullable<ReturnType<typeof reachLevels>>;
    expect(r.passive).toEqual([]);
    expect(levels(r.ascendancy)).toEqual([4, 5]);
  });

  it("reaches earlier levels when the build spends fewer points than the level gives", () => {
    // the table gives 3 points at level 4, but the step has only 2 nodes
    const g = single([node(1), node(2), node(3)].slice(0, 2), [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    expect(reachLevels(g, 2)?.passive.map((x) => x.level)).toEqual([3]);
  });

  it("says null for a node the table never reaches", () => {
    const g = single(
      [node(1), node(2), node(3)],
      [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
    );
    const r = reachLevels(g, 2) as NonNullable<ReturnType<typeof reachLevels>>;
    expect(levels(r.passive)).toEqual([3, null]);
  });

  it("gives null without a table, at level 1 and for an invalid level", () => {
    const old = assembleGuide(input({ answers: exactAnswers() }));
    expect(reachLevels(old, 8)).toBeNull();
    const g = fixture();
    for (const level of [1, 0, -2, 2.5, Number.NaN, null, undefined, "8", 101]) {
      expect(reachLevels(g, level)).toBeNull();
    }
  });
});

describe("reachGroups", () => {
  it("keeps small nodes after the last big node of the same level in their own group", () => {
    const out = reachGroups([r(big(1, "A"), 35), r(small(2), 35)]);
    expect(out.groups).toEqual([
      { level: 35, names: ["A"], small: 0 },
      { level: 35, names: [], small: 1 },
    ]);
  });

  const r = (n: OrderNode, level: number | null): NodeReach => ({ node: n, level });
  const small = (id: number) => node(id);

  it("folds small nodes into the next big one", () => {
    const out = reachGroups([r(small(1), 5), r(small(2), 5), r(big(3, "A"), 6), r(big(4, "B"), 9)]);
    expect(out).toEqual({
      groups: [
        { level: 6, names: ["A"], small: 2 },
        { level: 9, names: ["B"], small: 0 },
      ],
      unreachable: 0,
    });
  });

  it("joins big neighbours of the same level that have no small node between them and keeps trailing small nodes", () => {
    const out = reachGroups([r(big(1, "A"), 5), r(big(3, "B"), 5), r(small(4), 7), r(small(5), 8)]);
    expect(out.groups).toEqual([
      { level: 5, names: ["A", "B"], small: 0 },
      { level: 8, names: [], small: 2 },
    ]);
  });

  it("does not join two big nodes of the same level with a small node between them", () => {
    const out = reachGroups([r(big(1, "A"), 5), r(small(2), 5), r(big(3, "B"), 5)]);
    expect(out.groups).toEqual([
      { level: 5, names: ["A"], small: 0 },
      { level: 5, names: ["B"], small: 1 },
    ]);
  });

  it("caps at four groups and counts the rest with its level span", () => {
    const list = [1, 2, 3, 4, 5, 6].flatMap((i) => [r(small(i * 10), 10 + i), r(big(i, `N${i}`), 10 + i)]);
    const out = reachGroups(list);
    expect(out.groups).toHaveLength(5);
    expect(out.groups[4]).toEqual({ level: 15, toLevel: 16, names: [], small: 0, more: 4 });
    const same = reachGroups(
      [1, 2, 3, 4, 5, 6]
        .map((i) => r(big(i), i))
        .concat([r(big(7), 9), r(big(8), 9), r(big(9), 9)])
        .map((x, i) => ({ ...x, level: i < 4 ? i + 1 : 9 })),
    );
    expect(same.groups.at(-1)).toEqual({ level: 9, names: [], small: 0, more: 5 });
  });

  it("only counts the nodes no level reaches", () => {
    const out = reachGroups([r(big(1, "A"), 5), r(big(2), null), r(small(3), null)]);
    expect(out).toEqual({ groups: [{ level: 5, names: ["A"], small: 0 }], unreachable: 2 });
  });
});
