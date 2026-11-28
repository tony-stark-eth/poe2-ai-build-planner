import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, createBuild } from "../tree/build";
import { buildGraph } from "../tree/model";
import { indexOf, makeArms } from "./fake";
import {
  candidateKey,
  candidateOf,
  compoundMove,
  dropMoves,
  groupBranches,
  isValid,
  leafBranches,
  type SearchSpace,
  swapMoves,
  takeMoves,
} from "./moves";
import { createRng } from "./rng";

const graph = makeArms();
const ix = (id: number) => indexOf(graph, id);
const ids = (nodes: readonly number[]) =>
  nodes.map((i) => graph.nodes[i]?.id).sort((a, b) => (a ?? 0) - (b ?? 0));

function space(extra: Partial<SearchSpace> = {}, taken: number[] = [601, 602, 701, 702]): SearchSpace {
  const base = allocateNodes(graph, createBuild(0, 10), taken.map(ix));
  return {
    graph,
    base,
    fixed: new Set([ix(601), ix(602)]),
    locked: new Set(),
    redistributable: 0,
    limits: { passive: 6 },
    ...extra,
  };
}

describe("take moves", () => {
  it("take a notable through the shortest path and charge its length", () => {
    const s = space();
    const moves = takeMoves(s, s.base);
    const toA = moves.find((m) => m.taken[0]?.key === ix(102));
    expect(ids(toA?.taken[0]?.nodes ?? [])).toEqual([101, 102]);
    // 805 would cost 5 points but only 2 are free (4 used of 6).
    expect(moves.some((m) => m.taken[0]?.key === ix(805))).toBe(false);
    expect(moves.every((m) => isValid(s, m.state))).toBe(true);
  });

  it("never takes locked nodes or paths through them", () => {
    const s = space({ locked: new Set([ix(101)]) });
    expect(takeMoves(s, s.base).some((m) => m.taken[0]?.key === ix(102))).toBe(false);
  });

  it("only the listed key nodes when given", () => {
    const s = space({ keyNodes: [ix(202)] });
    expect(takeMoves(s, s.base).map((m) => m.taken[0]?.key)).toEqual([ix(202)]);
  });
});

describe("drop moves", () => {
  it("drop a leaf branch with the small nodes that led to it, not the fixed ones", () => {
    const s = space();
    const drops = dropMoves(s, s.base);
    expect(drops).toHaveLength(0); // base nodes are not redistributable
    const open = space({ redistributable: 2 });
    const open2 = dropMoves(open, open.base);
    expect(open2).toHaveLength(1);
    expect(ids(open2[0]?.dropped[0]?.nodes ?? [])).toEqual([701, 702]);
    const c = candidateOf(open.base, open2[0]?.state ?? open.base);
    expect(ids(c.remove)).toEqual([701, 702]);
  });

  it("drops the whole tail behind a notable, leaves the part that is still needed", () => {
    const s = space({ limits: { passive: 20 } }, [801, 802, 803, 804, 805]);
    const branches = leafBranches({ ...s, redistributable: 10, fixed: new Set() }, s.base);
    const byKey = new Map(branches.map((b) => [b.branch.key, ids(b.branch.nodes)]));
    expect(byKey.get(ix(805))).toEqual([804, 805]);
    // Dropping 803 takes 804 and 805 with it and trims 801 and 802 too.
    expect(byKey.get(ix(803))).toEqual([801, 802, 803, 804, 805]);
  });

  it("never drops fixed nodes", () => {
    const s = space({ redistributable: 10 });
    for (const m of dropMoves(s, s.base)) expect(m.state.allocated.has(ix(601))).toBe(true);
  });
});

describe("swap and compound moves", () => {
  it("a swap frees points by dropping and spends them by taking", () => {
    const s = space({ redistributable: 2, limits: { passive: 4 } });
    const swaps = swapMoves(s, s.base, createRng(1), 100);
    expect(swaps.length).toBeGreaterThan(0);
    for (const m of swaps) {
      expect(isValid(s, m.state)).toBe(true);
      expect(m.dropped).toHaveLength(1);
      expect(m.taken).toHaveLength(1);
    }
  });

  it("limits the number of swaps", () => {
    const s = space({ redistributable: 2, limits: { passive: 4 } });
    expect(swapMoves(s, s.base, createRng(1), 3)).toHaveLength(3);
  });

  it("compound moves are valid or absent", () => {
    const s = space({ redistributable: 2 });
    const rng = createRng(3);
    for (let i = 0; i < 40; i++) {
      const m = compoundMove(s, s.base, rng);
      if (m) expect(isValid(s, m.state)).toBe(true);
    }
  });
});

describe("validity", () => {
  it("rejects more points than the limit and missing fixed nodes", () => {
    const s = space();
    const over = allocateNodes(graph, s.base, [ix(101), ix(102), ix(201), ix(202), ix(301)]);
    expect(isValid(s, over)).toBe(false);
    const withoutFixed = { ...s.base, allocated: new Set([ix(701), ix(702)]) };
    expect(isValid(s, withoutFixed)).toBe(false);
  });

  it("groups a difference into connected branches", () => {
    const groups = groupBranches(graph, [101, 102, 201, 202].map(ix));
    expect(groups.map((g) => ids(g.nodes))).toEqual([
      [101, 102],
      [201, 202],
    ]);
    expect(groups.map((g) => g.key)).toEqual([ix(102), ix(202)]);
  });
});

describe("attribute choices", () => {
  // Class start 1; arm 1: attribute node 101 then notable 102; arm 2: attribute node 201 then notable 202.
  const tree = buildGraph(
    makeTree({
      nodes: [
        { id: 1, start: [0], name: "START" },
        { id: 101, attribute: true },
        { id: 102, kind: "notable" },
        { id: 201, attribute: true },
        { id: 202, kind: "notable" },
      ],
      edges: [
        [1, 101],
        [101, 102],
        [1, 201],
        [201, 202],
      ],
    }),
  );
  const at = (id: number) => indexOf(tree, id);
  const build = createBuild(0, 10);
  const attrSpace = (extra: Partial<SearchSpace> = {}): SearchSpace => ({
    graph: tree,
    base: build,
    fixed: new Set(),
    locked: new Set(),
    redistributable: 0,
    limits: { passive: 4 },
    ...extra,
  });

  it("keys a candidate by its attribute choices, in index order, and leaves the part out without choices", () => {
    expect(candidateKey({ add: [1, 2], remove: [3] })).toBe("1,2|3");
    expect(candidateKey({ add: [1, 2], remove: [3], attributes: {} })).toBe("1,2|3");
    expect(candidateKey({ add: [1, 9], remove: [], attributes: { 9: "dexterity", 1: "strength" } })).toBe(
      "1,9||1:strength,9:dexterity",
    );
    expect(candidateKey({ add: [1], remove: [], attributes: { 1: "strength" } })).not.toBe(
      candidateKey({ add: [1], remove: [], attributes: { 1: "intelligence" } }),
    );
  });

  it("fills the choices of added attribute nodes from the state, and omits the field without any", () => {
    const s = attrSpace({ attribute: "intelligence" });
    const move = takeMoves(s, build).find((m) => m.taken[0]?.key === at(102));
    const candidate = candidateOf(build, move?.state ?? build);
    expect(candidate.add).toEqual([at(101), at(102)].sort((a, b) => a - b));
    expect(candidate.attributes).toEqual({ [at(101)]: "intelligence" });
    expect(candidateOf(build, build)).not.toHaveProperty("attributes");
    // a choice of a node the base build already holds is no part of the difference
    const held = allocateNodes(tree, build, [at(101)]);
    expect(candidateOf(held, allocateNodes(tree, held, [at(102)]))).not.toHaveProperty("attributes");
  });

  it("gives added attribute nodes the option's choice and leaves the base build's choices alone", () => {
    const held = allocateNodes(tree, build, [at(101)]);
    const s = attrSpace({ base: held, attribute: "dexterity" });
    const moves = takeMoves(s, held);
    const viaOther = moves.find((m) => m.taken[0]?.key === at(202));
    expect(viaOther?.state.attributes.get(at(201))).toBe("dexterity");
    expect(viaOther?.state.attributes.get(at(101))).toBe(held.attributes.get(at(101)));
  });

  it("falls back to the class default without the option", () => {
    const s = attrSpace();
    const move = takeMoves(s, build).find((m) => m.taken[0]?.key === at(202));
    expect(move?.state.attributes.get(at(201))).toBe("strength");
  });
});
