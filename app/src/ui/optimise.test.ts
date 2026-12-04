import { signal } from "@preact/signals";
import { describe, expect, it, vi } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { NodePowerResult, Outcome } from "../engine/pool";
import type { NodeChange, PowerStat, Stats } from "../engine/protocol";
import { OPTIMISE_BUDGET } from "../optimizer/budget";
import { statsOf } from "../optimizer/fake";
import type { EvaluationPool } from "../optimizer/pool-evaluator";
import type { SearchResult } from "../optimizer/search";
import { timings } from "../timings";
import { allocateNodes, type BuildState, createBuild, setAscendancy } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import {
  createOptimise,
  GOAL_NOTE,
  KEEP_OTHER_SIDE,
  plainMessage,
  resultOfCandidate,
  stepsOf,
} from "./optimise";

const chain = Array.from({ length: 6 }, (_, k) => 301 + k);
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 101, attribute: true },
      { id: 102, kind: "notable" },
      { id: 201, attribute: true },
      { id: 202, kind: "notable" },
      ...chain.map((id) => ({ id })),
      { id: 316, kind: "notable" },
    ],
    edges: [
      [1, 101],
      [101, 102],
      [1, 201],
      [201, 202],
      [1, 301],
      ...chain.slice(1).map((id, k): [number, number] => [chain[k] as number, id]),
      [305, 316],
    ],
  }),
);

class FakePool implements EvaluationPool {
  size = 3;
  /** When set, evaluateMany waits for it (a slow search). */
  gate: Promise<void> | null = null;
  /** The gate holds only after this many answers (the base build is calculated first). */
  gateAfter = 0;
  private answers = 0;
  fail: string | null = null;
  /** Every candidate asked for. */
  asked: NodeChange[] = [];

  async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    this.asked.push(...candidates);
    if (this.fail) throw new Error(this.fail);
    if (this.gate && this.answers++ >= this.gateAfter) await this.gate;
    return {
      status: "ok",
      value: candidates.map((c) => {
        const gain = c.add.reduce((a, b) => a + b, 0) / 10 - c.remove.reduce((a, b) => a + b, 0) / 10;
        return statsOf({ CombinedDPS: 100 + gain, TotalDPS: 100 + gain, TotalEHP: 100 });
      }),
    };
  }

  async nodePower(_stat: PowerStat, nodeIds?: readonly number[]): Promise<Outcome<NodePowerResult>> {
    const power: Record<string, number | null> = {};
    for (const id of nodeIds ?? []) power[String(id)] = id / 100;
    return {
      status: "ok",
      value: {
        base: statsOf({ CombinedDPS: 100, TotalDPS: 100, TotalEHP: 100 }),
        power,
        attributes: { strength: 1, dexterity: 1, intelligence: 1 },
      },
    };
  }

  async powerGroups(): Promise<Outcome<number[][]>> {
    return { status: "ok", value: [] };
  }
}

// a pool that answers every tree the same has no use for the filling of free points: it would take the cheapest nodes
const NO_FILL = { ...OPTIMISE_BUDGET, fillEvaluations: 0 };

function setup(
  options: {
    graph?: TreeGraph;
    free?: number;
    freeAscendancy?: number;
    outside?: ReadonlySet<number>;
    fixed?: ReadonlySet<number>;
    avoided?: ReadonlySet<number>;
    pool?: FakePool | null;
    build?: BuildState;
    verify?: (state: BuildState) => Promise<Stats | null>;
    blocked?: () => string | null;
  } = {},
) {
  const pool = options.pool === undefined ? new FakePool() : options.pool;
  const build = signal<BuildState | null>(options.build ?? createBuild(0, 10));
  const free = signal(options.free ?? 5);
  const applied: BuildState[] = [];
  const afterApply = vi.fn();
  const optimise = createOptimise({
    graph: signal(options.graph ?? graph),
    build,
    pool: () => pool,
    freePoints: free,
    freeAscendancyPoints: signal(options.freeAscendancy ?? 0),
    outside: signal(options.outside ?? new Set<number>()),
    fixed: signal(options.fixed ?? new Set<number>()),
    ...(options.verify && { verify: options.verify }),
    avoided: signal(options.avoided ?? new Set<number>()),
    ...(options.blocked && { blocked: options.blocked }),
    apply: (state) => {
      applied.push(state);
      build.value = state;
    },
    afterApply,
  });
  const phases: string[] = [];
  optimise.phase.subscribe((p) => {
    if (phases[phases.length - 1] !== p) phases.push(p);
  });
  return { optimise, pool, build, free, applied, phases, afterApply };
}

const reaches = (o: ReturnType<typeof setup>["optimise"], phase: string) =>
  vi.waitFor(() => expect(o.phase.value).toBe(phase), { timeout: 3000 });

describe("optimise controller", () => {
  it("starts closed, opens into setup and closes", () => {
    const { optimise } = setup();
    expect(optimise.phase.value).toBe("closed");
    expect(optimise.goal.value).toBe("damage");
    optimise.open();
    expect(optimise.phase.value).toBe("setup");
    optimise.close();
    expect(optimise.phase.value).toBe("closed");
  });

  it("lets nothing move when the build has free points, and 10 points when it has none", () => {
    const withFree = setup({ free: 7 });
    expect(withFree.optimise.movable.value).toBe(0);
    const without = setup({ free: 0 });
    expect(without.optimise.movable.value).toBe(10);
    // the default follows the points at the time the panel opens
    without.free.value = 3;
    without.optimise.open();
    expect(without.optimise.movable.value).toBe(0);
  });

  it("does not search while it is blocked and says why where it shows its errors", () => {
    let reason: string | null = "The leveling guide is being made.";
    const { optimise, pool } = setup({ blocked: () => reason });
    optimise.open();
    optimise.start();
    expect(optimise.phase.value).toBe("notice");
    expect(optimise.notice.value).toBe("The leveling guide is being made.");
    expect(optimise.busy.value).toBe(false);
    expect(pool?.asked).toEqual([]);
    reason = null;
    optimise.close();
    optimise.open();
    optimise.start();
    expect(optimise.phase.value).toBe("running");
    optimise.cancel();
  });

  it("runs to a proposal with the difference to the build on screen", async () => {
    const { optimise, build } = setup();
    optimise.open();
    optimise.start();
    expect(optimise.phase.value).toBe("running");
    expect(optimise.busy.value).toBe(true);
    await reaches(optimise, "proposal");
    expect(optimise.busy.value).toBe(false);
    const p = optimise.proposal.value;
    expect(p).not.toBeNull();
    if (!p) return;
    const base = build.value as BuildState;
    expect(p.added.length).toBeGreaterThan(0);
    expect(p.empty).toBe(false);
    for (const i of p.added) {
      expect(p.result.state.allocated.has(i)).toBe(true);
      expect(base.allocated.has(i)).toBe(false);
    }
    for (const i of p.removed) {
      expect(base.allocated.has(i)).toBe(true);
      expect(p.result.state.allocated.has(i)).toBe(false);
    }
    expect([...p.added]).toEqual([...p.added].sort((a, b) => a - b));
  });

  it("asks the search to keep 90 % of the other side", async () => {
    const pool = new FakePool();
    // every added node costs more than a tenth of the defence
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map((x) =>
        statsOf({ CombinedDPS: 100 + x.add.length, TotalDPS: 100, TotalEHP: 100 - 20 * x.add.length }),
      ),
    });
    const { optimise } = setup({ pool });
    optimise.open();
    optimise.start();
    await reaches(optimise, "proposal");
    expect(optimise.proposal.value?.empty).toBe(true);
  });

  it("asks the run to meet the requirements by choosing attributes, and Apply keeps the choices", async () => {
    const pool = new FakePool();
    // Intelligence is 10 plus 5 for each attribute node chosen as intelligence; the skill needs 20
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map((x) =>
        statsOf({
          CombinedDPS: 100 + x.add.length,
          TotalDPS: 100 + x.add.length,
          TotalEHP: 100,
          Int: 10 + 5 * Object.values(x.attributes ?? {}).filter((a) => a === "intelligence").length,
          ReqInt: 20,
        }),
      ),
    });
    const { optimise, applied } = setup({ pool });
    optimise.open();
    optimise.start();
    await reaches(optimise, "proposal");
    const proposal = optimise.proposal.value;
    expect(proposal?.result.requirements?.chosen.int).toBeGreaterThan(0);
    expect(proposal?.result.requirements?.missing).toEqual({ str: 0, dex: 0, int: 0 });
    expect(proposal?.empty).toBe(false);
    const labelled = [...(proposal?.result.state.attributes ?? [])].filter(([, a]) => a === "intelligence");
    expect(labelled.length).toBeGreaterThan(0);
    optimise.applyProposal();
    for (const [node] of labelled) expect(applied[0]?.attributes.get(node)).toBe("intelligence");
  });

  it("lists removed nodes when points may move", async () => {
    const start = allocateNodes(
      graph,
      createBuild(0, 10),
      [301, 302, 303].map((id) => graph.indexById.get(id) as number),
    );
    const { optimise } = setup({ free: 0, build: start });
    optimise.movable.value = 5;
    optimise.start();
    await reaches(optimise, "proposal");
    const p = optimise.proposal.value;
    expect(p?.empty).toBe(p?.added.length === 0 && p?.removed.length === 0);
    for (const i of p?.removed ?? []) expect(start.allocated.has(i)).toBe(true);
  });

  it("marks a proposal without changes as empty", async () => {
    const pool = new FakePool();
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map(() => statsOf({ TotalDPS: 100, CombinedDPS: 100 })),
    });
    const { optimise } = setup({ pool });
    optimise.start({ budget: NO_FILL });
    await reaches(optimise, "proposal");
    const p = optimise.proposal.value;
    expect(p?.empty).toBe(true);
    expect(p?.added).toEqual([]);
    expect(p?.removed).toEqual([]);
  });

  it("cancel goes back to setup without a proposal", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { optimise } = setup({ pool });
    optimise.start();
    await new Promise((r) => setTimeout(r, 20));
    optimise.cancel();
    expect(optimise.phase.value).toBe("setup");
    expect(optimise.proposal.value).toBeNull();
    expect(optimise.busy.value).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(optimise.phase.value).toBe("setup");
  });

  it("finish shows the best result so far", async () => {
    const pool = new FakePool();
    let open!: () => void;
    pool.gateAfter = 1;
    pool.gate = new Promise((r) => {
      open = r;
    });
    const { optimise } = setup({ pool });
    optimise.start();
    await vi.waitFor(() => expect(optimise.run.value.kind).toBe("searching"), { timeout: 3000 });
    optimise.finish();
    await reaches(optimise, "proposal");
    expect(optimise.proposal.value).not.toBeNull();
    open();
  });

  it("close while running cancels the search", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { optimise, phases } = setup({ pool });
    optimise.start();
    optimise.close();
    expect(optimise.phase.value).toBe("closed");
    await new Promise((r) => setTimeout(r, 20));
    expect(phases[phases.length - 1]).toBe("closed");
    expect(phases).not.toContain("proposal");
  });

  it("says so when the build changes during the search", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { optimise, build } = setup({ pool });
    optimise.start();
    await new Promise((r) => setTimeout(r, 20));
    build.value = createBuild(0, 11);
    expect(optimise.phase.value).toBe("notice");
    expect(optimise.notice.value).toBe("The build changed, so the search stopped.");
    expect(optimise.busy.value).toBe(false);
  });

  it("reports an engine error", async () => {
    const pool = new FakePool();
    pool.fail = "boom";
    const { optimise } = setup({ pool });
    optimise.start();
    await reaches(optimise, "notice");
    expect(optimise.notice.value).toBe("The search failed: boom");
  });

  it("gives a notice when there is no pool to search with", () => {
    const { optimise } = setup({ pool: null });
    optimise.start();
    expect(optimise.phase.value).toBe("notice");
    expect(optimise.busy.value).toBe(false);
  });

  it("drops the proposal when the build changes by anything but applying it", async () => {
    const { optimise, build } = setup();
    optimise.start();
    await reaches(optimise, "proposal");
    build.value = createBuild(0, 12);
    expect(optimise.phase.value).toBe("closed");
    expect(optimise.proposal.value).toBeNull();
  });

  it("applies the proposal as one change and closes", async () => {
    const { optimise, applied } = setup();
    optimise.start();
    await reaches(optimise, "proposal");
    const state = optimise.proposal.value?.result.state;
    optimise.applyProposal();
    expect(applied).toEqual([state]);
    expect(optimise.phase.value).toBe("closed");
    expect(optimise.proposal.value).toBeNull();
  });

  it("asks once for the follow-up after the tree is applied, and not for an empty proposal", async () => {
    const { optimise, applied, afterApply } = setup();
    optimise.start();
    await reaches(optimise, "proposal");
    expect(afterApply).not.toHaveBeenCalled();
    optimise.applyProposal();
    expect(applied).toHaveLength(1);
    expect(afterApply).toHaveBeenCalledTimes(1);
    optimise.applyProposal();
    expect(afterApply).toHaveBeenCalledTimes(1);

    const pool = new FakePool();
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map(() => statsOf({ TotalDPS: 100, CombinedDPS: 100 })),
    });
    const empty = setup({ pool });
    empty.optimise.start({ budget: NO_FILL });
    await reaches(empty.optimise, "proposal");
    empty.optimise.applyProposal();
    expect(empty.afterApply).not.toHaveBeenCalled();
  });

  it("applies nothing for an empty proposal, and discard leaves the build alone", async () => {
    const pool = new FakePool();
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map(() => statsOf({ TotalDPS: 100, CombinedDPS: 100 })),
    });
    const empty = setup({ pool });
    empty.optimise.start({ budget: NO_FILL });
    await reaches(empty.optimise, "proposal");
    empty.optimise.applyProposal();
    expect(empty.applied).toEqual([]);

    const { optimise, applied } = setup();
    optimise.start();
    await reaches(optimise, "proposal");
    optimise.discard();
    expect(optimise.phase.value).toBe("closed");
    expect(applied).toEqual([]);
  });

  it("starts the next search with the new choices", async () => {
    const { optimise } = setup();
    optimise.goal.value = "defence";
    optimise.start();
    await reaches(optimise, "proposal");
    optimise.discard();
    optimise.open();
    expect(optimise.goal.value).toBe("defence");
    optimise.start();
    await reaches(optimise, "proposal");
  });

  it("never takes a node the engine holds outside the build, and spends only the free points", async () => {
    const outside = new Set([graph.indexById.get(102) as number]);
    const free = 2;
    const t = setup({ free, outside });
    t.optimise.open();
    t.optimise.movable.value = 0;
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    const pool = t.pool as FakePool;
    expect(pool.asked.length).toBeGreaterThan(0);
    const hidden = graph.nodes[graph.indexById.get(102) as number]?.id as number;
    for (const c of pool.asked) {
      expect(c.add).not.toContain(hidden);
      expect(c.add.length - c.remove.length).toBeLessThanOrEqual(free);
    }
    for (const i of t.optimise.proposal.value?.added ?? []) expect(outside.has(i)).toBe(false);
  });

  it("never removes a node that is fixed", async () => {
    const i201 = graph.indexById.get(201) as number;
    const base = allocateNodes(graph, createBuild(0, 10), [i201]);
    const t = setup({ free: 0, build: base, fixed: new Set([i201]) });
    t.optimise.open();
    t.optimise.movable.value = 10;
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    const pool = t.pool as FakePool;
    for (const c of pool.asked) expect(c.remove).not.toContain(201);
    expect(t.optimise.proposal.value?.removed ?? []).not.toContain(i201);
  });

  it("never takes an avoided node, nor runs a path through it", async () => {
    const first = setup();
    first.optimise.start();
    await reaches(first.optimise, "proposal");
    const taken = first.optimise.proposal.value?.added ?? [];
    expect(taken.length).toBeGreaterThan(0);
    const avoided = taken[0] as number;
    const id = graph.nodes[avoided]?.id as number;
    const t = setup({ avoided: new Set([avoided]) });
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    expect(t.optimise.proposal.value?.added ?? []).not.toContain(avoided);
    for (const c of (t.pool as FakePool).asked) expect(c.add).not.toContain(id);
  });

  it("shows the first line of an engine message, without the Lua traceback", async () => {
    const pool = new FakePool();
    pool.fail = "candidate 1: node 7777 is already allocated\nstack traceback:\n\t[C]: in function 'error'";
    const { optimise } = setup({ pool });
    optimise.open();
    optimise.start();
    await reaches(optimise, "notice");
    expect(optimise.notice.value).toBe("The search failed: candidate 1: node 7777 is already allocated");
    expect(plainMessage("a b stack traceback: x")).toBe("a b");
    expect(plainMessage("one\ntwo")).toBe("one");
  });
});

describe("levelling order of a proposal", () => {
  async function proposalFor() {
    const t = setup();
    t.optimise.open();
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    return t;
  }
  const orderPhase = (t: Awaited<ReturnType<typeof proposalFor>>) => t.optimise.order.value.phase;

  it("is not asked for until Show the order, and an empty proposal has none", async () => {
    const t = await proposalFor();
    expect(orderPhase(t)).toBe("idle");
    expect(t.optimise.selectedNodes.value).toBeNull();
    const pool = new FakePool();
    pool.evaluateMany = async (c) => ({
      status: "ok",
      value: c.map(() => statsOf({ TotalDPS: 100, CombinedDPS: 100 })),
    });
    const empty = setup({ pool });
    empty.optimise.start({ budget: NO_FILL });
    await reaches(empty.optimise, "proposal");
    empty.optimise.showOrder();
    expect(empty.optimise.order.value.phase).toBe("idle");
  });

  it("works, then is ready with steps that take every added node once, and keeps the heat map waiting while it works", async () => {
    const t = await proposalFor();
    const seenBusy: boolean[] = [];
    t.optimise.busy.subscribe((b) => seenBusy.push(b));
    t.optimise.showOrder();
    expect(orderPhase(t)).toBe("working");
    expect(t.optimise.busy.value).toBe(true);
    await vi.waitFor(() => expect(orderPhase(t)).toBe("ready"), { timeout: 3000 });
    expect(t.optimise.busy.value).toBe(false);
    const state = t.optimise.order.value;
    if (state.phase !== "ready") return;
    const taken = [...state.result.passive, ...state.result.ascendancy]
      .flatMap((s) => [...s.nodes])
      .sort((a, b) => a - b);
    expect(taken).toEqual([...(t.optimise.proposal.value?.added ?? [])]);
    expect(stepsOf(state.result)).toHaveLength(state.result.passive.length + state.result.ascendancy.length);
  });

  it("selects a step, shows its nodes, and selects nothing again", async () => {
    const t = await proposalFor();
    t.optimise.showOrder();
    await vi.waitFor(() => expect(orderPhase(t)).toBe("ready"), { timeout: 3000 });
    const state = t.optimise.order.value;
    if (state.phase !== "ready") return;
    t.optimise.selectedStep.value = 0;
    expect(t.optimise.selectedNodes.value).toEqual(stepsOf(state.result)[0]?.nodes);
    t.optimise.selectedStep.value = null;
    expect(t.optimise.selectedNodes.value).toBeNull();
  });

  it("is aborted by Discard, by Apply and by a foreign change of the build, and forgotten with the proposal", async () => {
    for (const end of ["discard", "apply", "foreign", "close"] as const) {
      const pool = new FakePool();
      const t = setup({ pool });
      t.optimise.start();
      await reaches(t.optimise, "proposal");
      pool.gate = new Promise(() => {});
      t.optimise.showOrder();
      expect(orderPhase(t)).toBe("working");
      if (end === "discard") t.optimise.discard();
      else if (end === "apply") t.optimise.applyProposal();
      else if (end === "foreign") t.build.value = createBuild(0, 12);
      else t.optimise.close();
      expect(orderPhase(t)).toBe("idle");
      expect(t.optimise.busy.value).toBe(false);
      expect(t.optimise.selectedStep.value).toBeNull();
    }
  });

  it("says what went wrong and offers the order again", async () => {
    const t = await proposalFor();
    (t.pool as FakePool).fail = "boom\nstack traceback:\n\t[C]";
    t.optimise.showOrder();
    await vi.waitFor(() => expect(orderPhase(t)).toBe("failed"), { timeout: 3000 });
    const state = t.optimise.order.value;
    expect(state.phase === "failed" && state.message).toBe("boom");
    (t.pool as FakePool).fail = null;
    t.optimise.showOrder();
    await vi.waitFor(() => expect(orderPhase(t)).toBe("ready"), { timeout: 3000 });
  });
});

describe("goal note", () => {
  it("names what each goal keeps", () => {
    expect(KEEP_OTHER_SIDE).toBe(0.9);
    expect(GOAL_NOTE.damage).toBe(
      "You get up to three proposals: one that loses no defence, one that keeps 90 % of it, one that keeps 75 %.",
    );
    expect(GOAL_NOTE.defence).toBe(
      "You get up to three proposals: one that loses no damage, one that keeps 90 % of it, one that keeps 75 %.",
    );
    expect(GOAL_NOTE.balanced).toBe("Raises damage and defence together.");
  });
});

describe("branches of a proposal", () => {
  const idOf = (i: number) => graph.nodes[i]?.id as number;
  const sum = (nodes: Iterable<number>) => [...nodes].reduce((a, i) => a + idOf(i), 0);

  async function proposalWith(options: Parameters<typeof setup>[0] = {}) {
    const t = setup(options);
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    await vi.waitFor(() => expect(t.optimise.composition.value?.answered).toBe(true), { timeout: 3000 });
    return t;
  }

  it("splits the proposal into branches, every one accepted, with the engine's answer for the whole", async () => {
    const t = await proposalWith();
    const p = t.optimise.proposal.value;
    const list = t.optimise.branches.value;
    expect(list.length).toBeGreaterThan(0);
    expect(
      list
        .filter((b) => b.kind === "added")
        .flatMap((b) => [...b.nodes])
        .sort(),
    ).toEqual([...(p?.added ?? [])].sort());
    expect(t.optimise.rejected.value.size).toBe(0);
    expect(t.optimise.composed.value).toBe(p?.result.state);
    const comp = t.optimise.composition.value;
    expect(comp?.computing).toBe(false);
    expect(comp?.totals.TotalDPS).toBe(p?.result.stats.TotalDPS);
    for (const b of list) expect(comp?.figures.get(`${b.kind}:${b.nodes[0]}`)?.goal).not.toBeUndefined();
  });

  it("composes without a rejected added branch, takes its numbers from the engine and drops the stale answer", async () => {
    const t = await proposalWith();
    const list = t.optimise.branches.value;
    const first = list.find((b) => b.kind === "added");
    if (!first) return;
    const key = `${first.kind}:${first.nodes[0]}`;
    t.optimise.toggleBranch(key);
    expect(t.optimise.rejected.value.has(key)).toBe(true);
    for (const i of first.nodes) expect(t.optimise.shown.value.added).not.toContain(i);
    expect(t.optimise.composition.value?.computing).toBe(true);
    expect(t.optimise.busy.value).toBe(true);
    await vi.waitFor(() => expect(t.optimise.composition.value?.computing).toBe(false), { timeout: 3000 });
    const added = t.optimise.shown.value.added;
    expect(t.optimise.composition.value?.totals.TotalDPS).toBeCloseTo(100 + sum(added) / 10);
    // switching it on again gives the proposal back
    t.optimise.toggleBranch(key);
    await vi.waitFor(() => expect(t.optimise.composition.value?.computing).toBe(false), { timeout: 3000 });
    expect(t.optimise.composed.value).toBe(t.optimise.proposal.value?.result.state);
    expect(t.optimise.busy.value).toBe(false);
  });

  it("keeps the proposal's own (fitted) numbers as the totals while no branch is switched off", async () => {
    const pool = new FakePool();
    const t = await proposalWith({ pool });
    const p = t.optimise.proposal.value;
    const first = t.optimise.branches.value.find((b) => b.kind === "added");
    expect(first).toBeDefined();
    if (!first || !p) return;
    // from now on the misc calculator answers other numbers than the proposal carries
    const plain = pool.evaluateMany.bind(pool);
    pool.evaluateMany = async (c) => {
      const r = await plain(c);
      return r.status === "ok"
        ? { status: "ok", value: r.value.map((s) => (s ? { ...s, TotalDPS: (s.TotalDPS ?? 0) + 5000 } : s)) }
        : r;
    };
    const key = `${first.kind}:${first.nodes[0]}`;
    t.optimise.toggleBranch(key);
    await vi.waitFor(() => expect(t.optimise.composition.value?.computing).toBe(false), { timeout: 3000 });
    expect(t.optimise.composition.value?.totals.TotalDPS).not.toBe(p.result.stats.TotalDPS);
    t.optimise.toggleBranch(key);
    expect(t.optimise.composition.value?.totals).toBe(p.result.stats);
    await vi.waitFor(() => expect(t.optimise.composition.value?.computing).toBe(false), { timeout: 3000 });
    expect(t.optimise.composition.value?.totals).toBe(p.result.stats);
    expect(t.optimise.composition.value?.figures.size).toBeGreaterThan(0);
  });

  it("lists the ascendancy nodes of a proposal as a branch of their own that can be switched off, and the numbers follow", async () => {
    const world = buildGraph(
      makeTree({
        classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
        nodes: [
          { id: 1, start: [0], name: "START" },
          { id: 201 },
          { id: 202, kind: "notable" },
          { id: 900, asc: "asc", ascStart: true },
          { id: 901, asc: "asc", kind: "notable" },
          { id: 902, asc: "asc" },
        ],
        edges: [
          [1, 201],
          [201, 202],
          [1, 900],
          [900, 901],
          [901, 902],
        ],
      }),
    );
    const worth: Record<number, number> = { 202: 20, 901: 90, 902: 10 };
    const pool = new FakePool();
    pool.evaluateMany = async (candidates) => ({
      status: "ok",
      value: candidates.map((c) => {
        const gain =
          c.add.reduce((a, id) => a + (worth[id] ?? 0), 0) -
          c.remove.reduce((a, id) => a + (worth[id] ?? 0), 0);
        return statsOf({ CombinedDPS: 100 + gain, TotalDPS: 100 + gain, TotalEHP: 100 });
      }),
    });
    const base = setAscendancy(world, createBuild(0, 10), 0);
    const t = await proposalWith({ graph: world, pool, build: base, free: 3, freeAscendancy: 2 });
    const idOf = (i: number) => world.nodes[i]?.id as number;
    const own = t.optimise.branches.value.find(
      (b) => b.kind === "added" && b.nodes.every((i) => (world.nodes[i]?.ascendancy ?? -1) >= 0),
    );
    expect(own).toBeDefined();
    const passive = t.optimise.branches.value.filter((b) => b !== own && b.kind === "added");
    expect(passive.length).toBeGreaterThan(0);
    const key = `${own?.kind}:${own?.nodes[0]}`;
    const withIt = t.optimise.composition.value?.totals.TotalDPS as number;
    t.optimise.toggleBranch(key);
    for (const i of own?.nodes ?? []) expect(t.optimise.shown.value.added).not.toContain(i);
    await vi.waitFor(() => expect(t.optimise.composition.value?.computing).toBe(false), { timeout: 3000 });
    const left = t.optimise.shown.value.added.reduce((a, i) => a + (worth[idOf(i)] ?? 0), 0);
    expect(t.optimise.composition.value?.totals.TotalDPS).toBe(100 + left);
    expect(t.optimise.composition.value?.totals.TotalDPS).toBeLessThan(withIt);
  });

  it("applies exactly the composed tree, and the order follows it", async () => {
    const t = await proposalWith();
    const first = t.optimise.branches.value.find((b) => b.kind === "added");
    if (!first) return;
    t.optimise.toggleBranch(`${first.kind}:${first.nodes[0]}`);
    const tree = t.optimise.composed.value;
    t.optimise.showOrder();
    await vi.waitFor(() => expect(t.optimise.order.value.phase).toBe("ready"), { timeout: 3000 });
    const order = t.optimise.order.value;
    if (order.phase === "ready") {
      const taken = stepsOf(order.result).flatMap((s) => [...s.nodes]);
      for (const i of first.nodes) expect(taken).not.toContain(i);
    }
    t.optimise.applyProposal();
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]?.allocated).toEqual(tree?.allocated);
  });

  it("keeps the order of an applied proposal until the build changes again", async () => {
    const t = await proposalWith();
    t.optimise.showOrder();
    await vi.waitFor(() => expect(t.optimise.order.value.phase).toBe("ready"), { timeout: 3000 });
    t.optimise.applyProposal();
    expect(t.optimise.phase.value).toBe("closed");
    expect(t.optimise.keptOrder.value?.result).toBeDefined();
    // a change of the build ends it
    t.build.value = createBuild(0, 11);
    expect(t.optimise.keptOrder.value).toBeNull();
  });

  it("keeps no order when none was asked for", async () => {
    const t = await proposalWith();
    t.optimise.applyProposal();
    expect(t.optimise.keptOrder.value).toBeNull();
  });

  it("forgets the switches when a new search starts", async () => {
    const t = await proposalWith();
    const first = t.optimise.branches.value[0];
    if (!first) return;
    t.optimise.toggleBranch(`${first.kind}:${first.nodes[0]}`);
    t.optimise.discard();
    t.optimise.open();
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    expect(t.optimise.rejected.value.size).toBe(0);
  });

  it("warns when rejecting a removed branch needs more points than there are, and does not apply", async () => {
    const pool = new FakePool();
    const value = (id: number) => (id === 101 || id === 102 ? 50 : id >= 301 && id <= 303 ? 1 : 0);
    pool.evaluateMany = async (candidates) => ({
      status: "ok",
      value: candidates.map((c) => {
        const gain = c.add.reduce((a, id) => a + value(id), 0) - c.remove.reduce((a, id) => a + value(id), 0);
        return statsOf({ CombinedDPS: 100 + gain, TotalDPS: 100 + gain, TotalEHP: 100 });
      }),
    });
    const start = allocateNodes(
      graph,
      createBuild(0, 10),
      [301, 302, 303].map((id) => graph.indexById.get(id) as number),
    );
    const t = await proposalWith({ pool, free: 0, build: start });
    t.optimise.movable.value = 5;
    const removed = t.optimise.branches.value.filter((b) => b.kind === "removed");
    expect(removed.length).toBeGreaterThan(0);
    expect(t.optimise.pointsLine.value?.over).toBe(0);
    for (const b of removed) t.optimise.toggleBranch(`${b.kind}:${b.nodes[0]}`);
    const line = t.optimise.pointsLine.value;
    expect(line?.over).toBeGreaterThan(0);
    t.optimise.applyProposal();
    expect(t.applied).toEqual([]);
    expect(t.optimise.phase.value).toBe("proposal");
    // letting the old branch go again brings the points back within the limit
    for (const b of removed) t.optimise.toggleBranch(`${b.kind}:${b.nodes[0]}`);
    expect(t.optimise.pointsLine.value?.over).toBe(0);
  });

  describe("the check of the proposal with setTree", () => {
    it("shows the numbers setTree gives, says so in the timings, and names the stats that differed", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const calculated = statsOf({ CombinedDPS: 101, TotalDPS: 101, TotalEHP: 80 });
      const verify = vi.fn(async (_state: BuildState) => calculated);
      const { optimise } = setup({ verify });
      optimise.open();
      optimise.start();
      await reaches(optimise, "proposal");
      expect(verify).toHaveBeenCalledTimes(1);
      expect(optimise.proposal.value?.result.stats).toEqual(calculated);
      expect(timings.value.search?.verify?.differed).toEqual(
        expect.arrayContaining(["TotalDPS", "TotalEHP"]),
      );
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("differ from setTree"));
      warn.mockRestore();
    });

    it("keeps the search's numbers and says equal when setTree agrees", async () => {
      let seen: Stats | null = null;
      const { optimise } = setup({
        verify: async () => {
          seen = optimise.run.value.kind === "done" ? optimise.run.value.result.stats : null;
          return seen;
        },
      });
      optimise.open();
      optimise.start();
      await reaches(optimise, "proposal");
      expect(timings.value.search?.verify?.differed).toEqual([]);
      expect(optimise.proposal.value?.result.stats).toEqual(seen);
    });

    it("waits for the check before the proposal shows, and drops it when the search was cancelled meanwhile", async () => {
      let release: (s: Stats | null) => void = () => {};
      const { optimise } = setup({ verify: () => new Promise<Stats | null>((r) => (release = r)) });
      optimise.open();
      optimise.start();
      await vi.waitFor(() => expect(optimise.run.value.kind).toBe("done"), { timeout: 3000 });
      expect(optimise.phase.value).toBe("running");
      optimise.cancel();
      release(statsOf({ TotalDPS: 1 }));
      await new Promise((r) => setTimeout(r, 20));
      expect(optimise.phase.value).toBe("setup");
      expect(optimise.proposal.value).toBeNull();
    });

    it("says nothing about preparing between the end of the search and the proposal", async () => {
      let release: (s: Stats | null) => void = () => {};
      const { optimise } = setup({ verify: () => new Promise<Stats | null>((r) => (release = r)) });
      optimise.open();
      optimise.start();
      await vi.waitFor(() => expect(optimise.run.value.kind).toBe("done"), { timeout: 3000 });
      // the search has ended, the check runs: the panel is on its "checking" state and the proposal is not there yet
      expect(optimise.phase.value).toBe("running");
      expect(optimise.proposal.value).toBeNull();
      release(statsOf({ CombinedDPS: 120, TotalDPS: 120, TotalEHP: 200 }));
      await reaches(optimise, "proposal");
      expect(optimise.checking.value).toBeNull();
    });

    it("does not show a proposal whose checked numbers are no better than the build", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const verify = vi.fn(async (_state: BuildState) =>
        statsOf({ CombinedDPS: 90, TotalDPS: 90, TotalEHP: 100 }),
      );
      const { optimise } = setup({ verify });
      optimise.open();
      optimise.start();
      await reaches(optimise, "proposal");
      expect(verify).toHaveBeenCalled();
      expect(optimise.proposal.value?.empty).toBe(true);
      warn.mockRestore();
    });

    it("shows the proposal with the search's numbers when the engine cannot check", async () => {
      const { optimise } = setup({ verify: async () => null });
      optimise.open();
      optimise.start();
      await reaches(optimise, "proposal");
      expect(timings.value.search?.verify).toBeNull();
    });
  });
});

describe("several proposals of one search", () => {
  /** More nodes pay more damage and cost defence, so the floors give different trees. */
  function trading(): FakePool {
    const pool = new FakePool();
    pool.evaluateMany = async (candidates) => ({
      status: "ok",
      value: candidates.map((c) => {
        const gain = c.add.reduce((a, b) => a + b, 0) / 10 - c.remove.reduce((a, b) => a + b, 0) / 10;
        return statsOf({
          CombinedDPS: 100 + gain,
          TotalDPS: 100 + gain,
          TotalEHP: 100 - 4 * (c.add.length - c.remove.length),
        });
      }),
    });
    return pool;
  }

  async function proposalOf(options: Parameters<typeof setup>[0] = {}) {
    const t = setup({ pool: trading(), ...options });
    t.optimise.start();
    await reaches(t.optimise, "proposal");
    return t;
  }

  it("shows the balanced proposal first, with a row of the proposals and their figures", async () => {
    const t = await proposalOf();
    const rows = t.optimise.candidates.value;
    expect(rows?.length).toBeGreaterThanOrEqual(2);
    expect(t.optimise.chosenKind.value).toBe(
      rows?.find((r) => r.kind === "balanced") ? "balanced" : rows?.[0]?.kind,
    );
    // the looser the floor, the more damage and the less defence
    const goals = (rows ?? []).map((r) => r.goal as number);
    const others = (rows ?? []).map((r) => r.other as number);
    expect([...goals].sort((a, b) => a - b)).toEqual(goals);
    expect([...others].sort((a, b) => b - a)).toEqual(others);
  });

  it("changes the proposal, resets the branch switches and applies the chosen tree", async () => {
    const t = await proposalOf();
    const rows = t.optimise.candidates.value ?? [];
    const other = rows.find((r) => r.kind !== t.optimise.chosenKind.value);
    if (!other) throw new Error("only one proposal");
    const before = t.optimise.proposal.value?.result.state;
    const first = t.optimise.branches.value[0];
    if (first) t.optimise.toggleBranch(`${first.kind}:${first.nodes[0]}`);
    t.optimise.chooseCandidate(other.kind);
    await vi.waitFor(() => expect(t.optimise.chosenKind.value).toBe(other.kind), { timeout: 3000 });
    const after = t.optimise.proposal.value?.result.state;
    expect(after?.allocated).not.toEqual(before?.allocated);
    expect(t.optimise.rejected.value.size).toBe(0);
    expect(t.optimise.composed.value).toBe(after);
    t.optimise.applyProposal();
    expect(t.applied[0]?.allocated).toEqual(after?.allocated);
  });

  it("checks a proposal with setTree when it is chosen, one at a time, and takes the checked numbers", async () => {
    const calls: BuildState[] = [];
    const gate: { release: () => void } = { release: () => {} };
    const verify = vi.fn(async (state: BuildState) => {
      calls.push(state);
      if (calls.length > 1) await new Promise<void>((r) => (gate.release = r));
      return statsOf({ CombinedDPS: 500, TotalDPS: 500, TotalEHP: 77 });
    });
    const t = await proposalOf({ verify });
    expect(verify).toHaveBeenCalledTimes(1);
    const rows = t.optimise.candidates.value ?? [];
    const [a, b] = rows.filter((r) => r.kind !== t.optimise.chosenKind.value);
    if (!a) throw new Error("only one proposal");
    t.optimise.chooseCandidate(a.kind);
    expect(t.optimise.choosing.value).toBe(true);
    // a second choice waits for the first check
    if (b) t.optimise.chooseCandidate(b.kind);
    expect(verify).toHaveBeenCalledTimes(2);
    gate.release();
    await vi.waitFor(() => expect(t.optimise.chosenKind.value).toBe(a.kind), { timeout: 3000 });
    expect(t.optimise.choosing.value).toBe(false);
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(500);
    expect(t.optimise.candidates.value?.find((r) => r.kind === a.kind)?.checked).toBe(true);
  });

  it("shows no row when the trees do not differ, nor for the balanced goal", async () => {
    const same = setup();
    same.optimise.start();
    await reaches(same.optimise, "proposal");
    expect(same.optimise.candidates.value).toBeNull();
    const both = await proposalOf();
    both.optimise.discard();
    both.optimise.goal.value = "balanced";
    both.optimise.open();
    both.optimise.start();
    await reaches(both.optimise, "proposal");
    expect(both.optimise.candidates.value).toBeNull();
    expect(both.optimise.chosenKind.value).toBeNull();
  });
});

describe("the result of a chosen proposal", () => {
  const found = {
    state: createBuild(0, 10),
    stats: statsOf({ TotalDPS: 100 }),
    score: 1.1,
    baselineState: createBuild(0, 10),
    baselineStats: statsOf({ TotalDPS: 100 }),
    baselineScore: 1,
    baseStats: statsOf({ TotalDPS: 100 }),
    evaluations: 5,
    seed: 1,
    taken: [],
    dropped: [],
    stopReason: "finished",
    requirements: { chosen: { str: 2, dex: 0, int: 0 }, missing: { str: 0, dex: 0, int: 0 } },
  } as unknown as SearchResult;
  const candidate = {
    kind: "bold",
    floor: 0.75,
    state: createBuild(0, 11),
    stats: statsOf({ TotalDPS: 150 }),
    score: 1.5,
  } as const;

  it("shows no requirement lines when the proposal has no report, instead of the balanced tree's", () => {
    const result = resultOfCandidate(found, candidate, candidate.stats);
    expect(result.requirements).toBeUndefined();
    expect(result.state).toBe(candidate.state);
    expect(result.score).toBe(1.5);
  });

  it("shows its own report when it has one", () => {
    const own = { chosen: { str: 0, dex: 3, int: 0 }, missing: { str: 0, dex: 0, int: 0 } };
    expect(
      resultOfCandidate(found, { ...candidate, requirements: own }, candidate.stats).requirements,
    ).toEqual(own);
  });
});
