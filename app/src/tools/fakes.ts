// Invented tree, numbers and dependencies for the tests of the tools. Nothing here is game data.
import { signal } from "@preact/signals";
import { makeTree } from "../../tests/helpers/make-tree";
import type { Stats } from "../engine/protocol";
import { statsOf } from "../optimizer/fake";
import { allocateNodes, type BuildState, createBuild } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { computeReach } from "../tree/path";
import { pointsOf } from "../tree/rules";
import type { OptimisePhase, Proposal } from "../ui/optimise";
import { nodeInfo } from "../ui/state";
import type { OptimiseHandle, ToolDeps } from "./types";

/**
 * Start 1, an arm 101 - 102 (notable Alpha) - 103 - 104 (keystone Omega), a second arm 201 - 202 (notable Beta), and an
 * attribute node 301 off the start.
 */
export function toolGraph(): TreeGraph {
  return buildGraph(
    makeTree({
      classes: [{ name: "Tester", ascendancies: [{ id: "Ascender", name: "Ascender" }] }],
      nodes: [
        { id: 1, start: [0], name: "START" },
        { id: 101, name: "Small One", stats: ["+5 to [Strength|Strength]"] },
        { id: 102, name: "Alpha", kind: "notable", stats: ["10% increased damage"] },
        { id: 103, name: "Small Two", stats: ["+10 to maximum Life"] },
        { id: 104, name: "Omega", kind: "keystone", stats: ["Cannot be frozen"] },
        { id: 201, name: "Small Three", stats: ["+20 to maximum Mana"] },
        { id: 202, name: "Beta", kind: "notable", stats: ["Alpha-like increased damage"] },
        { id: 301, name: "Attribute", attribute: true },
        { id: 401, name: "Island", stats: ["Nowhere"] },
      ],
      edges: [
        [1, 101],
        [101, 102],
        [102, 103],
        [103, 104],
        [1, 201],
        [201, 202],
        [1, 301],
      ],
    }),
  );
}

export const idx = (g: TreeGraph, id: number): number => {
  const i = g.indexById.get(id);
  if (i === undefined) throw new Error(`no node ${id}`);
  return i;
};

export const baseNumbers = (): Stats =>
  statsOf({ TotalDPS: 1000, Life: 500, Mana: 100, TotalEHP: 2000, Armour: 300, FireResist: 75 });

export interface FakeSetup {
  graph?: TreeGraph;
  build?: BuildState;
  stats?: Stats | null;
  engineOn?: boolean;
  engineKind?: ToolDeps["engineKind"] extends () => infer K ? K : never;
  evaluate?: (add: number[], remove: number[]) => Promise<Stats | null>;
  evaluator?: ToolDeps["evaluator"];
  optimise?: OptimiseHandle;
  optimiseAvailable?: boolean;
  searchWaitMs?: number;
}

/** Dependencies over the invented tree: the build holds 101 and 102. */
export function fakeDeps(setup: FakeSetup = {}): ToolDeps {
  const graph = setup.graph ?? toolGraph();
  const build = setup.build ?? allocateNodes(graph, createBuild(0, 40), [idx(graph, 101), idx(graph, 102)]);
  const stats = setup.stats === undefined ? baseNumbers() : setup.stats;
  return {
    graph: () => graph,
    build: () => build,
    points: () => pointsOf(graph, build),
    stats: () => stats,
    engineOn: () => setup.engineOn ?? true,
    engineKind: () => setup.engineKind ?? "ready",
    mainSkill: () => "Test Skill",
    treeVersion: () => "9.9.9",
    pobCommit: "0123456789abcdef0123456789abcdef01234567",
    search: (query) => {
      const q = query.toLowerCase();
      return graph.nodes.filter((n) => n.name.toLowerCase().includes(q)).map((n) => n.index);
    },
    describe: (i) => nodeInfo(graph, build, computeReach(graph, build), i),
    evaluator:
      setup.evaluator ??
      (() =>
        setup.evaluate
          ? async (c) =>
              setup.evaluate?.(
                c.add.map((i) => graph.nodes[i]?.id ?? -1),
                c.remove.map((i) => graph.nodes[i]?.id ?? -1),
              ) ?? null
          : null),
    optimiseAvailable: () => setup.optimiseAvailable ?? true,
    optimise: setup.optimise ?? fakeOptimise().handle,
    ...(setup.searchWaitMs !== undefined && { searchWaitMs: setup.searchWaitMs }),
  };
}

/** An optimiser whose Start does what a script says: `onStart` runs when the search starts. */
export function fakeOptimise(initial: OptimisePhase = "closed") {
  const phase = signal<OptimisePhase>(initial);
  const goal = signal<"damage" | "defence" | "balanced">("damage");
  const proposal = signal<Proposal | null>(null);
  const notice = signal("");
  const calls: string[] = [];
  const hooks: { onStart: () => void } = { onStart: () => {} };
  const handle = {
    phase,
    goal,
    proposal,
    notice,
    open: () => {
      calls.push("open");
      proposal.value = null;
      phase.value = "setup";
    },
    start: () => {
      calls.push(`start:${goal.peek()}`);
      phase.value = "running";
      hooks.onStart();
    },
    cancel: () => {
      calls.push("cancel");
      phase.value = "setup";
    },
  } as unknown as OptimiseHandle;
  return { handle, phase, goal, proposal, notice, calls, hooks };
}
