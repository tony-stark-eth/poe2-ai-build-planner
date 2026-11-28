import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import {
  allocate,
  createBuild,
  deallocate,
  defaultAttribute,
  invariantProblems,
  points,
  setAscendancy,
} from "./build";
import { buildGraph, type TreeGraph } from "./model";
import { computeReach, connectTargets, connectTargetsExact, UNREACHED } from "./path";
import { createSearchIndex, searchNodes } from "./search";
import { approximatePlan, requestFor, solveExact } from "./targets";

/** Runs only with `TREE_EXPORT=/path/to/data.json`; CI has no game data. */
const file = process.env.TREE_EXPORT;

describe.skipIf(!file)("real tree export", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(file as string, "utf8"))));
  });
  const count = (kind: string) => graph.nodes.filter((n) => n.kind === kind).length;

  it("builds with the node counts of export 0.5.5", () => {
    expect(graph.classes).toHaveLength(12);
    expect(count("classStart")).toBe(6);
    // 1192 nodes have isNotable; one of them (Crystalline Phylactery) is also a jewel socket.
    expect(count("notable")).toBe(1191);
    expect(count("keystone")).toBe(33);
    expect(count("jewelSocket")).toBe(19);
    expect(count("mastery")).toBe(368);
    expect(graph.nodes.filter((n) => n.attribute)).toHaveLength(293);
    expect(graph.nodes.filter((n) => n.ascendancyStart)).toHaveLength(36);
    expect(graph.nodes.filter((n) => !n.walkable && n.kind !== "mastery")).toHaveLength(240);
    expect(graph.count).toBe(5152);
  });

  it("lets every class reach most of the main tree", () => {
    for (const c of graph.classes) {
      expect(c.startNode, c.name).toBeGreaterThanOrEqual(0);
      const reach = computeReach(graph, createBuild(c.index, 100));
      let main = 0;
      for (let i = 0; i < graph.count; i++) {
        if (graph.nodes[i]?.ascendancy === -1 && graph.nodes[i]?.walkable && reach.cost[i] !== UNREACHED)
          main++;
      }
      expect(main, c.name).toBeGreaterThan(2000);
    }
  });

  it("builds a valid build for every class and ascendancy", () => {
    for (const c of graph.classes) {
      for (const a of c.ascendancies) {
        if (!graph.ascendancies[a]?.released) continue;
        let state = setAscendancy(graph, createBuild(c.index, 100), a);
        expect(state.ascendancyIndex).toBe(a);
        const reach = computeReach(graph, state);
        const target = graph.nodes.find(
          (n) => n.ascendancy === a && n.kind === "notable" && reach.cost[n.index] !== UNREACHED,
        );
        expect(target, graph.ascendancies[a]?.id).toBeDefined();
        state = allocate(graph, state, target?.index ?? 0);
        expect(state.allocated.size).toBeGreaterThan(0);
        expect(invariantProblems(graph, state)).toEqual([]);
        expect(deallocate(graph, state, target?.index ?? 0).allocated.size).toBeLessThan(
          state.allocated.size,
        );
      }
    }
  });

  it("connects several keystones, exact never worse than the approximation", () => {
    let state = createBuild(0, 100);
    const keystones = graph.nodes.filter((n) => n.kind === "keystone").map((n) => n.index);
    const reach = computeReach(graph, state);
    const targets = keystones.filter((i) => reach.cost[i] !== UNREACHED).slice(0, 5);
    expect(targets.length).toBe(5);
    const fast = connectTargets(graph, state, targets);
    const exact = connectTargetsExact(graph, state, targets);
    expect(fast).not.toBeNull();
    expect(exact).not.toBeNull();
    expect(exact?.cost ?? Infinity).toBeLessThanOrEqual(fast?.cost ?? 0);
    for (const t of targets) state = allocate(graph, state, t);
    expect(points(graph, state).passive.used).toBeGreaterThan(0);
    expect(invariantProblems(graph, state)).toEqual([]);
  });

  it("computes the reach of the full tree in under 5 ms", () => {
    const base = createBuild(0, 100);
    let state = base;
    for (const i of [...Array(graph.count).keys()]
      .filter((k) => graph.nodes[k]?.kind === "notable")
      .slice(0, 25)) {
      state = allocate(graph, state, i);
    }
    for (let i = 0; i < 20; i++) computeReach(graph, state); // warm up
    const runs = 200;
    const start = performance.now();
    for (let i = 0; i < runs; i++) computeReach(graph, state);
    const ms = (performance.now() - start) / runs;
    console.log(`computeReach on the full tree: ${ms.toFixed(3)} ms (${state.allocated.size} allocated)`);
    expect(ms).toBeLessThan(5);
  });

  it("plans eight spread-out targets: approximation at once, exact in a bounded time", () => {
    const state = createBuild(0, 100);
    const reach = computeReach(graph, state);
    const notables = graph.nodes.filter(
      (n) => n.kind === "notable" && n.ascendancy < 0 && n.walkable && reach.cost[n.index] !== UNREACHED,
    );
    const targets = Array.from(
      { length: 8 },
      (_, k) => notables[Math.floor((k * notables.length) / 8)]?.index ?? 0,
    );
    const t0 = performance.now();
    const fast = approximatePlan(graph, state, targets);
    const t1 = performance.now();
    const exact = solveExact(graph, requestFor(1, state, targets));
    const t2 = performance.now();
    console.log(
      `8 spread targets: approximation ${(t1 - t0).toFixed(1)} ms cost ${fast?.cost}, exact ${(t2 - t1).toFixed(0)} ms cost ${exact?.cost}`,
    );
    expect(fast).not.toBeNull();
    expect(exact?.cost ?? Infinity).toBeLessThanOrEqual(fast?.cost ?? 0);
    expect(t1 - t0).toBeLessThan(2000);
  });

  it("finds stat text through the cleaned markup", () => {
    const result = searchNodes(createSearchIndex(graph), "energy shield");
    const raw = graph.nodes.filter((n) => n.stats.some((s) => /\[EnergyShield\|/.test(s))).length;
    console.log(`"energy shield": ${result.count} hits; ${raw} nodes carry the markup [EnergyShield|...]`);
    expect(result.count).toBeGreaterThanOrEqual(raw);
    expect(raw).toBeGreaterThan(0);
  });

  it("has base attributes for every class; the default attribute is the highest", () => {
    const table = graph.classes.map(
      (c) => `${c.name} ${JSON.stringify(c.baseAttributes)} -> ${defaultAttribute(graph, c.index)}`,
    );
    console.log(`default attribute per class:\n${table.join("\n")}`);
    for (const c of graph.classes) expect(c.baseAttributes, c.name).not.toBeNull();
    const byName = (name: string) =>
      defaultAttribute(
        graph,
        graph.classes.findIndex((c) => c.name === name),
      );
    expect(byName("Marauder")).toBe("strength");
    expect(byName("Ranger")).toBe("dexterity");
    expect(byName("Witch")).toBe("intelligence");
    // 11/11/7 and 11/7/11 tie between two attributes: strength wins; 7/11/11: dexterity.
    expect(byName("Duelist")).toBe("strength");
    expect(byName("Templar")).toBe("strength");
    expect(byName("Shadow")).toBe("dexterity");
  });

  it("masteries: every one has connections (to notables), almost all have an icon", () => {
    const masteries = graph.nodes.filter((n) => n.kind === "mastery");
    const touching = graph.edges.filter(
      (e) => graph.nodes[e.from]?.kind === "mastery" || graph.nodes[e.to]?.kind === "mastery",
    );
    const connected = masteries.filter((m) => graph.adjStart[m.index + 1] !== graph.adjStart[m.index]);
    const neighbourKinds = new Map<string, number>();
    for (const e of touching) {
      const other = graph.nodes[graph.nodes[e.from]?.kind === "mastery" ? e.to : e.from];
      if (other?.kind !== "mastery")
        neighbourKinds.set(other?.kind ?? "?", (neighbourKinds.get(other?.kind ?? "?") ?? 0) + 1);
    }
    console.log(
      `masteries: ${masteries.length}, with a connection ${connected.length}, connections touching them ${touching.length}, with icon ${masteries.filter((m) => m.icon !== "").length}, neighbours ${JSON.stringify(Object.fromEntries(neighbourKinds))}`,
    );
    expect(masteries).toHaveLength(368);
    // The decision "masteries stay unwalkable and undrawn" rests on this: revisit it if it changes.
    expect(connected.length).toBe(368);
    expect(touching.length).toBeGreaterThan(600);
    expect(masteries.every((m) => !m.walkable)).toBe(true);
  });

  it("searches all nodes quickly", () => {
    const index = createSearchIndex(graph);
    const start = performance.now();
    const result = searchNodes(index, "fire damage");
    expect(performance.now() - start).toBeLessThan(5);
    expect(result.count).toBeGreaterThan(0);
  });
});
