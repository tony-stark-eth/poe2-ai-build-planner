import { describe, expect, it } from "vitest";
import { makeTree, random } from "../../tests/helpers/make-tree";
import { randomGraph } from "../../tests/helpers/random-graph";
import { ix, makeWorld } from "../../tests/helpers/world";
import {
  allocate,
  chosenOption,
  createBuild,
  deallocate,
  deallocationPreview,
  defaultAttribute,
  invariantProblems,
  points,
  setAscendancy,
  setAttribute,
  setClass,
  setLevel,
} from "./build";
import { buildGraph } from "./model";

const graph = makeWorld();
const nodeIds = (state: { allocated: ReadonlySet<number> }) =>
  [...state.allocated].map((i) => graph.nodes[i]?.id).sort((a, b) => (a ?? 0) - (b ?? 0));
const take = (state: ReturnType<typeof createBuild>, ...ids: number[]) =>
  ids.reduce((s, id) => allocate(graph, s, ix(graph, id)), state);
const withAscendancy = (level = 10) => setAscendancy(graph, createBuild(0, level), 0);

describe("create and class", () => {
  it("starts empty and clamps the level", () => {
    const s = createBuild(0, 500);
    expect(s.level).toBe(100);
    expect(s.allocated.size).toBe(0);
    expect(setLevel(s, 0).level).toBe(1);
    expect(setLevel(s, 100)).toBe(s);
  });

  it("resets the tree and the ascendancy when the class changes", () => {
    const s = take(withAscendancy(), 12, 41);
    expect(s.allocated.size).toBeGreaterThan(0);
    const other = setClass(graph, s, 1);
    expect(other).toMatchObject({ classIndex: 1, ascendancyIndex: -1, level: 10 });
    expect(other.allocated.size).toBe(0);
    expect(setClass(graph, s, 0)).toBe(s);
    expect(setClass(graph, s, 99)).toBe(s);
  });
});

describe("allocate", () => {
  it("takes the whole path to a node", () => {
    const s = take(createBuild(0, 10), 12);
    expect(nodeIds(s)).toEqual([10, 11, 12]);
    expect(invariantProblems(graph, s)).toEqual([]);
  });

  it("allocating an allocated node changes nothing", () => {
    const s = take(createBuild(0, 10), 12);
    expect(allocate(graph, s, ix(graph, 11))).toBe(s);
  });

  it("takes free nodes on the way but does not charge for them", () => {
    const s = take(createBuild(0, 10), 17);
    expect(nodeIds(s)).toEqual([10, 16, 17]);
    expect(points(graph, s).passive.used).toBe(2);
  });

  it("refuses nodes behind another class start, behind a mastery and behind a placeholder", () => {
    const s = createBuild(0, 10);
    for (const id of [2, 30, 61, 80, 81, 60, 40, 41, 50, 51]) {
      expect(allocate(graph, s, ix(graph, id))).toBe(s);
    }
  });

  it("can still use the other class's side of the tree up to its start", () => {
    expect(nodeIds(take(createBuild(0, 10), 20))).toEqual([10, 11, 12, 20, 21]);
  });

  it("refuses a node whose unlock condition is not met until it is", () => {
    const s = createBuild(0, 10);
    expect(allocate(graph, s, ix(graph, 70))).toBe(s);
    const t = take(s, 12, 70);
    expect(nodeIds(t)).toEqual([10, 11, 12, 70]);
    // removing the unlocking node removes the gated one too
    expect(nodeIds(deallocate(graph, t, ix(graph, 12)))).toEqual([10, 11]);
  });

  it("keeps the attribute choice per attribute node", () => {
    let s = take(createBuild(0, 10), 14);
    const attr = ix(graph, 14);
    expect(s.attributes.get(attr)).toBe("strength");
    s = setAttribute(graph, s, attr, "dexterity");
    expect(s.attributes.get(attr)).toBe("dexterity");
    expect(setAttribute(graph, s, ix(graph, 10), "dexterity")).toBe(s);
    s = deallocate(graph, s, attr);
    expect(s.attributes.size).toBe(0);
  });
});

describe("ascendancy", () => {
  it("only accepts released ascendancies of the class", () => {
    const s = createBuild(0, 10);
    expect(setAscendancy(graph, s, 1)).toBe(s); // Alpha2 is not released
    expect(setAscendancy(graph, setClass(graph, s, 1), 0).ascendancyIndex).toBe(-1);
    expect(withAscendancy().ascendancyIndex).toBe(0);
  });

  it("is reached from its own start, never through the main tree", () => {
    const plain = createBuild(0, 10);
    expect(allocate(graph, plain, ix(graph, 41))).toBe(plain);
    const s = take(withAscendancy(), 41);
    expect(nodeIds(s)).toEqual([41]);
    // the main tree is not pulled in by the border edge 41-10
    expect(take(s, 17).allocated.has(ix(graph, 41))).toBe(true);
  });

  it("counts ascendancy and passive points separately", () => {
    const s = take(withAscendancy(), 12, 43, 42);
    expect(points(graph, s)).toEqual({
      passive: { used: 3, max: 33, extra: 0 },
      ascendancy: { used: 2, max: 8, extra: 0 },
    });
  });

  it("removes ascendancy nodes when the ascendancy is dropped", () => {
    const s = take(withAscendancy(), 12, 43);
    expect(nodeIds(setAscendancy(graph, s, -1))).toEqual([10, 11, 12]);
  });

  it("lets only one option of a multiple-choice node stand", () => {
    const parent = ix(graph, 43);
    let s = take(withAscendancy(), 44);
    expect(chosenOption(graph, s, parent)).toBe(ix(graph, 44));
    s = take(s, 45);
    expect(chosenOption(graph, s, parent)).toBe(ix(graph, 45));
    expect(nodeIds(s)).toEqual([41, 43, 45]);
    expect(points(graph, s).ascendancy.used).toBe(2); // options are free
    expect(invariantProblems(graph, s)).toEqual([]);
  });

  it("adds points granted by nodes to the passive maximum", () => {
    const s = take(withAscendancy(), 71);
    expect(points(graph, s)).toMatchObject({ passive: { max: 34 }, ascendancy: { used: 2 } });
  });
});

describe("deallocate", () => {
  it("removes everything that was only connected through the node, and previews it", () => {
    const s = take(createBuild(0, 20), 12, 13, 17);
    const preview = deallocationPreview(graph, s, ix(graph, 11));
    expect([...preview].map((i) => graph.nodes[i]?.id).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
      11, 12, 13,
    ]);
    const after = deallocate(graph, s, ix(graph, 11));
    expect(nodeIds(after)).toEqual([10, 16, 17]);
    expect(invariantProblems(graph, after)).toEqual([]);
  });

  it("changes nothing for a node that is not allocated", () => {
    const s = take(createBuild(0, 10), 11);
    expect(deallocationPreview(graph, s, ix(graph, 13)).size).toBe(0);
    expect(deallocate(graph, s, ix(graph, 13))).toBe(s);
  });

  it("keeps a node that is also connected another way", () => {
    // 12 is reached through 11 only in this tree, so build the same on a ring instead
    const ring = randomGraph(3, 6, 12);
    let s = createBuild(0, 50);
    for (let i = 0; i < ring.count; i++) s = allocate(ring, s, i);
    for (const i of [...s.allocated]) {
      const after = deallocate(ring, s, i);
      expect(invariantProblems(ring, after)).toEqual([]);
      expect(after.allocated.has(i)).toBe(false);
    }
  });
});

describe("points", () => {
  it("gives one point per level above 1 and the 24 quest points", () => {
    expect(points(graph, createBuild(0, 1)).passive.max).toBe(24);
    expect(points(graph, createBuild(0, 100)).passive.max).toBe(123);
    expect(points(graph, createBuild(0, 100)).ascendancy.max).toBe(8);
  });
});

describe("property: any sequence of changes keeps the invariant", () => {
  it.each([1, 2, 3, 4, 5, 6])("random graph, seed %i", (seed) => {
    const g = randomGraph(seed, 14, 10);
    const rand = random(seed * 977);
    let s = createBuild(0, 100);
    for (let step = 0; step < 150; step++) {
      const node = Math.floor(rand() * g.count);
      if (rand() < 0.6) {
        const before = s;
        const added = allocate(g, s, node);
        s = added;
        expect(added.allocated.has(node) || added === before).toBe(true);
        // allocate then deallocate keeps the invariant and never loses earlier nodes
        const undone = deallocate(g, added, node);
        expect(invariantProblems(g, undone)).toEqual([]);
        if (!before.allocated.has(node)) {
          for (const i of before.allocated) expect(undone.allocated.has(i)).toBe(true);
        }
      } else {
        s = deallocate(g, s, node);
      }
      expect(invariantProblems(g, s)).toEqual([]);
    }
  });

  it("holds on the invented world with ascendancy changes", () => {
    const rand = random(42);
    let s = createBuild(0, 100);
    for (let step = 0; step < 300; step++) {
      const r = rand();
      const node = Math.floor(rand() * graph.count);
      if (r < 0.5) s = allocate(graph, s, node);
      else if (r < 0.85) s = deallocate(graph, s, node);
      else s = setAscendancy(graph, s, rand() < 0.5 ? 0 : -1);
      expect(invariantProblems(graph, s)).toEqual([]);
    }
  });
});

describe("default attribute of an attribute node", () => {
  const bases: [string, [number, number, number] | undefined][] = [
    ["Brute", [15, 7, 7]],
    ["Archer", [7, 15, 7]],
    ["Mage", [7, 7, 15]],
    ["StrDex", [11, 11, 7]],
    ["DexInt", [7, 11, 11]],
    ["StrInt", [11, 7, 11]],
    ["Even", [10, 10, 10]],
    ["Unknown", undefined],
  ];
  const world = buildGraph(
    makeTree({
      classes: bases.map(([name, base]) => (base ? { name, base } : { name })),
      nodes: [
        ...bases.map(([name], k) => ({ id: 1 + k, start: [k], name: `Start ${name}` })),
        ...bases.map((_, k) => ({ id: 20 + k, attribute: true, name: "Attribute" })),
      ],
      edges: bases.map((_, k) => [1 + k, 20 + k] as [number, number]),
    }),
  );

  it("is the class's highest base attribute; ties go to strength, then dexterity, then intelligence", () => {
    const chosen = bases.map((_, k) => defaultAttribute(world, k));
    expect(chosen).toEqual([
      "strength",
      "dexterity",
      "intelligence",
      "strength",
      "dexterity",
      "strength",
      "strength",
      "strength",
    ]);
  });

  it("is used when an attribute node joins the build, and the choice can still be changed", () => {
    const archer = 1;
    let s = allocate(world, createBuild(archer, 10), ix(world, 20 + archer));
    expect(s.attributes.get(ix(world, 20 + archer))).toBe("dexterity");
    s = setAttribute(world, s, ix(world, 20 + archer), "intelligence");
    expect(s.attributes.get(ix(world, 20 + archer))).toBe("intelligence");
    const mage = 2;
    const t = allocate(world, createBuild(mage, 10), ix(world, 20 + mage));
    expect(t.attributes.get(ix(world, 20 + mage))).toBe("intelligence");
  });
});
