/**
 * The order in which to take every passive point of a finished build, from the class start: for each number of points
 * exactly one partial tree, each contained in the next, each connected from the class start, strongest gain first. The
 * same build and goal give the same order (no random numbers; ties go to the lower node index).
 *
 * The engine holds the full tree and every candidate is the full tree minus nodes.
 * - Passive pass, backward: from the full tree, repeatedly take back the leaf (a node nothing hangs on) whose removal
 *   loses least of the goal's figure; the reversed list is the order. The ascendancy nodes stay in the tree during this
 *   pass, so the passive order is valued with the full ascendancy. A step is one node. On the real builds of the
 *   measurement (`leveling-order-measure.test.ts`) this gave the better mean figure over the points than the forward
 *   order (`orderPoints` from the class start, which the test keeps for comparison), at the cost of more evaluations.
 * - Ascendancy pass, forward (`orderPoints`): the ascendancy nodes among themselves, on top of the full passive tree.
 *   Eight points at most, and here the forward order gave the better figure.
 * - Gear, gems and configuration stay as the build has them; later steps of the leveling guide change those per level.
 * - The goal has no hard constraints here (a small tree cannot meet the attribute requirements of the gear); the figure
 *   of the goal is a ratio to the full tree, so a prefix scores below 1.
 * - Nodes the app's state does not hold (weapon-set nodes, detached nodes) stay as the build holds them: they are not
 *   ordered and the result names them in `notOrdered`.
 */
import type { Stats } from "../engine/protocol";
import { type BuildState, deallocationPreview } from "../tree/build";
import { canStep, type TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { nodeCost } from "../tree/rules";
import { jewelAnchors, looseAllocators } from "./anchors";
import { createGoal, type GoalOptions } from "./goal";
import { candidateOf } from "./moves";
import { type OrderResult, type OrderStep, orderPoints } from "./order";
import type { Candidate, Evaluator } from "./types";

export interface WholeOrderInput {
  graph: TreeGraph;
  /** The full tree of the build, as the engine holds it. */
  state: BuildState;
  goal: GoalOptions;
  /** Evaluates candidates as differences to `state` (the engine holds the full build). */
  evaluator: Evaluator;
  /** PoB2 ids of nodes the build holds that the state does not (weapon-set nodes, detached nodes); passed through. */
  notOrdered?: readonly number[];
  /**
   * The nodes of `notOrdered` that the tree knows, as graph indices, in groups (one per weapon set; detached nodes need none). The engine refuses to remove a node while another
   * node hangs on it ("remove is incomplete"), and a weapon-set node hangs on the nodes of the tree. A held node that the
   * class start no longer reaches through the prefix is therefore removed along with it, for as long as the prefix lacks
   * what it hangs on; one that the full tree itself does not connect stays.
   */
  held?: readonly (readonly number[])[];
  /** Which way the passive points are ordered; the guide's pass (`GUIDE_PASS`) when absent. */
  pass?: PassivePass;
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

export interface WholeOrderResult extends OrderResult {
  /** The nodes that stay as the build holds them, as given. */
  notOrdered: readonly number[];
}

/** Which way the passive points are ordered; see the file comment. */
export type PassivePass = "backward" | "forward";

/** The pass `orderWholeTree` uses when the input names none: the one the leveling guide uses. */
export const GUIDE_PASS: PassivePass = "backward";

interface Counters {
  evaluations: number;
  refused: number;
  unvalued: number;
}

interface PassContext {
  graph: TreeGraph;
  state: BuildState;
  evaluator: Evaluator;
  goal: ReturnType<typeof createGoal>;
  baseline: Stats;
  signal: AbortSignal | undefined;
  isAscendancy(i: number): boolean;
  withoutNodes(from: BuildState, nodes: ReadonlySet<number>): BuildState;
  counters: Counters;
  passiveTotal: number;
  onProgress: WholeOrderInput["onProgress"];
}

interface PassiveResult {
  steps: OrderStep[];
  /** The stats of the tree before the first step; null when there was nothing to order. */
  startStats: Stats | null;
  /** The stats of the tree the pass ended with (what the ascendancy pass starts from when it does not run). */
  stats: Stats;
  halted: boolean;
}

export async function orderWholeTree(input: WholeOrderInput): Promise<WholeOrderResult> {
  const { graph, state, signal } = input;
  const evaluator = input.held?.some((g) => g.length > 0)
    ? withHeldNodes(input.evaluator, graph, state, input.held)
    : input.evaluator;
  const isAscendancy = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;
  const passiveTotal = [...state.allocated].filter((i) => !isAscendancy(i)).length;
  const notOrdered = [...(input.notOrdered ?? [])];
  const counters: Counters = { evaluations: 0, refused: 0, unvalued: 0 };

  // the full tree is the reference of the goal
  const baseline = (await evaluator.evaluate([{ add: [], remove: [] }]))[0] ?? null;
  counters.evaluations++;
  if (!baseline) throw new Error("The engine could not evaluate the current build.");
  const goal = createGoal({ ...input.goal, constraints: false }, baseline);

  const withoutNodes = (from: BuildState, nodes: ReadonlySet<number>): BuildState => {
    const allocated = new Set([...from.allocated].filter((i) => !nodes.has(i)));
    return {
      ...from,
      allocated,
      attributes: new Map([...from.attributes].filter(([i]) => allocated.has(i))),
    };
  };

  const context: PassContext = {
    graph,
    state,
    evaluator,
    goal,
    baseline,
    signal,
    isAscendancy,
    withoutNodes,
    counters,
    passiveTotal,
    onProgress: input.onProgress,
  };
  const passive = await ((input.pass ?? GUIDE_PASS) === "forward"
    ? passiveForward(context)
    : passiveBackward(context));
  const { steps, stats, halted } = passive;

  // Ascendancy pass, forward, on the full passive tree.
  const ascendancyNodes = new Set([...state.allocated].filter(isAscendancy));
  const passiveOnly = withoutNodes(state, ascendancyNodes);
  const ascendancy = halted
    ? null
    : await orderPoints({
        graph,
        from: passiveOnly,
        to: state,
        engine: state,
        goal: { ...input.goal, constraints: false },
        evaluator,
        ...(signal && { signal }),
      });
  if (ascendancy) {
    counters.evaluations += ascendancy.evaluations;
    counters.refused += ascendancy.refused;
    counters.unvalued += ascendancy.shortestPathSteps;
  }
  const left = ascendancyNodes.size > 0 && !ascendancy;
  return {
    passive: steps,
    ascendancy:
      ascendancy?.ascendancy ??
      (left
        ? [
            {
              nodes: [...ascendancyNodes],
              stats,
              pointsSpent: [...ascendancyNodes].reduce((n, i) => n + nodeCost(graph, i), 0),
            },
          ]
        : []),
    startStats: passive.startStats,
    evaluations: counters.evaluations,
    refused: counters.refused,
    shortestPathSteps: counters.unvalued,
    stopReason: halted || ascendancy?.stopReason === "aborted" ? "aborted" : "finished",
    notOrdered,
  };
}

/** Passive pass, backward: `removed[k]` is the k-th group taken back and the stats of the tree after it. */
async function passiveBackward(ctx: PassContext): Promise<PassiveResult> {
  const { graph, state, signal, evaluator, goal, baseline, isAscendancy, withoutNodes, counters } = ctx;
  let tree = state;
  let stats: Stats = baseline;
  const removed: { nodes: number[]; after: Stats }[] = [];
  let halted = signal?.aborted === true;
  while (!halted) {
    const left = [...tree.allocated].filter((i) => !isAscendancy(i)).sort((a, b) => a - b);
    if (left.length === 0) break;
    // a leaf is a node nothing hangs on; when the unlock rules leave none, the smallest group that goes with a node
    const groups = new Map<number, Set<number>>();
    for (const i of left) groups.set(i, deallocationPreview(graph, tree, i));
    const smallest = Math.min(...[...groups.values()].map((g) => g.size));
    const options = left.filter((i) => (groups.get(i) as Set<number>).size === smallest);
    const candidates = options.map((i) =>
      candidateOf(state, withoutNodes(tree, groups.get(i) as Set<number>)),
    );
    const answers = await evaluator.evaluate(candidates, signal);
    if (signal?.aborted) {
      halted = true;
      break;
    }
    counters.evaluations += options.length;
    let best = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    answers.forEach((answer, k) => {
      const score = answer ? goal.score(answer) : null;
      if (!answer) counters.refused++;
      if (score !== null && score > bestScore) {
        bestScore = score;
        best = k;
      }
    });
    if (best < 0) {
      // nothing could be valued: the lowest index goes
      best = 0;
      counters.unvalued++;
    }
    const group = groups.get(options[best] as number) as Set<number>;
    const after = answers[best] ?? stats;
    removed.push({ nodes: orderGroup(graph, tree, group), after });
    tree = withoutNodes(tree, group);
    stats = after;
    ctx.onProgress?.(
      ctx.passiveTotal - [...tree.allocated].filter((i) => !isAscendancy(i)).length,
      ctx.passiveTotal,
    );
  }

  // forward steps: first the core that was left when the run stopped (all of it, if aborted), then the removals reversed
  const steps: OrderStep[] = [];
  let spent = 0;
  const push = (nodes: number[], after: Stats): void => {
    spent += nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);
    steps.push({ nodes, stats: after, pointsSpent: spent });
  };
  const core = [...tree.allocated].filter((i) => !isAscendancy(i));
  if (core.length > 0) push(orderGroup(graph, withoutNodes(tree, new Set(core)), new Set(core)), stats);
  for (let k = removed.length - 1; k >= 0; k--) {
    // the tree after step j is the tree before removal k: the stats the removal before it recorded
    const before = k > 0 ? (removed[k - 1] as { after: Stats }).after : baseline;
    push((removed[k] as { nodes: number[] }).nodes, before);
  }
  return {
    steps,
    startStats: removed.length > 0 ? (removed[removed.length - 1] as { after: Stats }).after : null,
    stats,
    halted,
  };
}

/**
 * Passive pass, forward in chunks. The prefix starts empty (the class start and the ascendancy nodes only). Every round,
 * each node of the finished passive tree that is not in the prefix and is either not small (`kind` other than "small", the
 * guide's notion) or next to the prefix is a candidate, with its chunk: the candidate and the nodes on the shortest way
 * to it from the prefix inside the finished tree (breadth first, neighbours in rising index). The chunk with the best
 * gain of the goal's score per point joins the prefix, in walking order; ties go to the chunk with fewer points, then to
 * the lower index of the candidate. A candidate the evaluator cannot value counts as value 0. A chunk is calculated as a
 * whole: the stats of its last node are the engine's, the nodes before it carry the stats of the tree before the chunk
 * and `valued: false`.
 */
async function passiveForward(ctx: PassContext): Promise<PassiveResult> {
  const { graph, state, signal, evaluator, goal, isAscendancy, counters } = ctx;
  const ascendancy = [...state.allocated].filter(isAscendancy);
  const finished = new Set([...state.allocated].filter((i) => !isAscendancy(i)));
  const roots = rootNodes(graph, state.classIndex, state.ascendancyIndex);
  const stateOf = (prefix: ReadonlySet<number>): BuildState => {
    const allocated = new Set<number>([...ascendancy, ...prefix]);
    return {
      ...state,
      allocated,
      attributes: new Map([...state.attributes].filter(([i]) => allocated.has(i))),
    };
  };
  const neighbourCache = new Map<number, number[]>();
  const neighbours = (u: number): number[] => {
    let out = neighbourCache.get(u);
    if (!out) {
      out = [];
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) out.push(graph.adjTo[e] as number);
      out.sort((a, b) => a - b);
      neighbourCache.set(u, out);
    }
    return out;
  };
  const cost = (nodes: readonly number[]): number => nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);

  /** The chunk of every node the walk from the prefix reaches inside the finished tree: the way to it, in walking order. */
  const chunks = (prefix: ReadonlySet<number>): Map<number, number[]> => {
    const seeds = new Set([...prefix, ...roots]);
    const queue = [...seeds].sort((a, b) => a - b);
    const prev = new Map<number, number>();
    const found: number[] = [];
    const seen = new Set(queue);
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      for (const v of neighbours(u)) {
        if (seen.has(v) || !finished.has(v) || !canStep(graph, u, v)) continue;
        seen.add(v);
        prev.set(v, u);
        found.push(v);
        queue.push(v);
      }
    }
    const out = new Map<number, number[]>();
    for (const target of found) {
      const way: number[] = [];
      for (let v: number | undefined = target; v !== undefined && !seeds.has(v); v = prev.get(v)) way.push(v);
      out.set(target, way.reverse());
    }
    return out;
  };
  /** A chunk can be clicked when every node of it finds what it unlocks through already. */
  const clickable = (prefix: ReadonlySet<number>, way: readonly number[]): boolean => {
    const have = new Set([...prefix, ...ascendancy]);
    return way.every((v) => {
      const ok = (graph.nodes[v]?.unlock ?? []).every((u) => have.has(u));
      have.add(v);
      return ok;
    });
  };

  // The start: the class start with the ascendancy. Asked without the signal, as the closing step of an abort needs it.
  const prefix = new Set<number>();
  const first = (await evaluator.evaluate([candidateOf(state, stateOf(prefix))]))[0] ?? null;
  counters.evaluations++;
  let stats: Stats = first ?? ctx.baseline;
  let level = goal.score(stats) ?? 0;
  const steps: OrderStep[] = [];
  let spent = 0;
  let halted = signal?.aborted === true;

  while (!halted && prefix.size < finished.size) {
    const reach = chunks(prefix);
    const options = [...reach.keys()]
      .filter((t) => graph.nodes[t]?.kind !== "small" || (reach.get(t) as number[]).length === 1)
      .filter((t) => clickable(prefix, reach.get(t) as number[]))
      .sort((a, b) => a - b);
    let targets = options;
    if (targets.length === 0) {
      // nothing can be clicked by the rules: the nearest node, as the closing step does
      const nearest = [...reach.keys()].sort(
        (a, b) => (reach.get(a) as number[]).length - (reach.get(b) as number[]).length || a - b,
      )[0];
      if (nearest === undefined) break;
      targets = [nearest];
    }
    const answers = await evaluator.evaluate(
      targets.map((t) => candidateOf(state, stateOf(new Set([...prefix, ...(reach.get(t) as number[])])))),
      signal,
    );
    if (signal?.aborted) {
      halted = true;
      break;
    }
    counters.evaluations += targets.length;
    let best = -1;
    let bestValue = Number.NEGATIVE_INFINITY;
    let bestCost = 0;
    let valued = 0;
    targets.forEach((t, k) => {
      const way = reach.get(t) as number[];
      const length = Math.max(1, cost(way));
      const answer = answers[k] ?? null;
      const score = answer ? goal.score(answer) : null;
      if (!answer) counters.refused++;
      if (score !== null) valued++;
      const value = score === null ? 0 : (score - level) / length;
      if (best < 0 || value > bestValue || (value === bestValue && length < bestCost)) {
        best = k;
        bestValue = value;
        bestCost = length;
      }
    });
    if (valued === 0) counters.unvalued++;
    const way = reach.get(targets[best] as number) as number[];
    const answer = answers[best] ?? null;
    const after = answer ?? stats;
    const score = answer ? goal.score(answer) : null;
    way.forEach((node, k) => {
      spent += nodeCost(graph, node);
      const last = k === way.length - 1;
      steps.push({
        nodes: [node],
        stats: last ? after : stats,
        pointsSpent: spent,
        ...(!last && { valued: false }),
      });
      prefix.add(node);
    });
    if (score !== null) level = score;
    stats = after;
    ctx.onProgress?.(prefix.size, finished.size);
  }

  // Aborted, or nodes no walk reaches: the rest in one closing step, connected where it can be.
  if (prefix.size < finished.size) {
    const rest: number[] = [];
    while (prefix.size + rest.length < finished.size) {
      const now = new Set([...prefix, ...rest]);
      const reach = chunks(now);
      if (reach.size === 0) {
        rest.push(...[...finished].filter((i) => !now.has(i)).sort((a, b) => a - b));
        break;
      }
      const nearest = [...reach.keys()].sort(
        (a, b) => (reach.get(a) as number[]).length - (reach.get(b) as number[]).length || a - b,
      )[0] as number;
      rest.push(...(reach.get(nearest) as number[]));
    }
    spent += cost(rest);
    steps.push({ nodes: rest, stats, pointsSpent: spent });
  }
  return { steps, startStats: first, stats, halted };
}

/** The nodes of `group` in an order that is connected: each next to the class start, to `tree`'s nodes or to one before it. */
function orderGroup(graph: TreeGraph, tree: BuildState, group: ReadonlySet<number>): number[] {
  const rest = new Set(tree.allocated);
  for (const i of group) rest.delete(i);
  const placed = new Set<number>(rootNodes(graph, tree.classIndex, tree.ascendancyIndex));
  for (const i of rest) placed.add(i);
  const out: number[] = [];
  const pending = [...group].sort((a, b) => a - b);
  while (pending.length > 0) {
    const k = pending.findIndex((i) => {
      const end = graph.adjStart[i + 1] as number;
      for (let e = graph.adjStart[i] as number; e < end; e++)
        if (placed.has(graph.adjTo[e] as number)) return true;
      return false;
    });
    const [i] = pending.splice(Math.max(k, 0), 1) as [number];
    out.push(i);
    placed.add(i);
  }
  return out;
}

/**
 * Adds to every candidate the held nodes (see `WholeOrderInput.held`) that the prefix leaves without a connection to the
 * class start, so that the `remove` list is complete. The candidates are differences to `state`.
 */
export function withHeldNodes(
  inner: Evaluator,
  graph: TreeGraph,
  state: BuildState,
  held: readonly (readonly number[])[],
): Evaluator {
  const dropped = heldToDrop(graph, state, held);
  return {
    async evaluate(candidates, signal) {
      return inner.evaluate(
        candidates.map((c) => {
          const drop = dropped(applyCandidate(state, c).allocated);
          return drop.length === 0 ? c : { ...c, remove: [...c.remove, ...drop].sort((a, b) => a - b) };
        }),
        signal,
      );
    },
  };
}

/**
 * The held nodes (graph indices, sorted) that a prefix of `state`'s tree leaves without what they hang on. `held` is a
 * list of groups, the nodes of one weapon set or the detached nodes. A node of a group that the class start reaches in the
 * full tree through the tree and its own group hangs on the nodes it is walked through (a node of the other weapon set
 * does not carry it, as in PoB2). A node it does not reach is loose: the build holds it because a node lets nodes be
 * allocated without a connection (an allocator and the keystones around it, `looseAllocators`; the sockets of jewels and the nodes
 * on the way to them, `jewelAnchors`); it lives while all of those are in the prefix. Without any such node it is left alone.
 */
export function heldToDrop(
  graph: TreeGraph,
  state: BuildState,
  held: readonly (readonly number[])[],
): (prefix: ReadonlySet<number>) => number[] {
  const roots = rootNodes(graph, state.classIndex, state.ascendancyIndex);
  const reached = (nodes: ReadonlySet<number>): Set<number> => {
    const seen = new Set<number>(roots);
    const queue = [...roots];
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) {
        const v = graph.adjTo[e] as number;
        if (seen.has(v) || !nodes.has(v)) continue;
        seen.add(v);
        queue.push(v);
      }
    }
    return seen;
  };
  const outside = new Set(held.flat());
  const needs = [
    ...new Set([
      ...looseAllocators(graph, state.allocated),
      ...jewelAnchors(
        graph,
        state.allocated,
        outside,
        roots,
        held.map((g) => new Set(g)),
      ),
    ]),
  ].sort((a, b) => a - b);
  const walkedAtFirst = new Set<number>();
  for (const group of held)
    for (const i of reached(new Set([...state.allocated, ...group])))
      if (group.includes(i)) walkedAtFirst.add(i);
  const loose = needs.length === 0 ? [] : held.flat().filter((i) => !walkedAtFirst.has(i));
  return (prefix) => {
    const dropped = new Set<number>();
    for (const group of held) {
      const walked = reached(new Set([...prefix, ...group]));
      for (const i of group) if (walkedAtFirst.has(i) && !walked.has(i)) dropped.add(i);
    }
    if (!needs.every((i) => prefix.has(i))) for (const i of loose) dropped.add(i);
    return [...dropped].sort((a, b) => a - b);
  };
}

/** The tree a candidate makes of the base it is a difference to. */
export function applyCandidate(base: BuildState, c: Candidate): BuildState {
  const allocated = new Set(base.allocated);
  for (const i of c.remove) allocated.delete(i);
  for (const i of c.add) allocated.add(i);
  const attributes = new Map([...base.attributes].filter(([i]) => allocated.has(i)));
  for (const [i, choice] of Object.entries(c.attributes ?? {})) attributes.set(Number(i), choice);
  return { ...base, allocated, attributes };
}

/**
 * The fast evaluator, and for the candidates it refuses (null: a node that grants a skill, a removal it cannot
 * calculate) a calculation of the whole tree, which `verify` does (the pool's `verifyTree` on a helper, `setTree`).
 * Valid trees only: the order sends nothing else. Slow by comparison, so `fallbacks` says how often it was needed.
 */
export class FallbackEvaluator implements Evaluator {
  /** Candidates the fast evaluator refused. */
  refused = 0;
  /** Of those, the ones `verify` answered. */
  fallbacks = 0;

  constructor(
    private readonly primary: Evaluator,
    private readonly base: BuildState,
    private readonly verify: (state: BuildState, candidate: Candidate) => Promise<Stats | null>,
  ) {}

  async evaluate(candidates: readonly Candidate[], signal?: AbortSignal): Promise<readonly (Stats | null)[]> {
    const answers = [...(await this.primary.evaluate(candidates, signal))];
    for (let k = 0; k < candidates.length; k++) {
      if (answers[k] !== null && answers[k] !== undefined) continue;
      if (signal?.aborted) break;
      this.refused++;
      const candidate = candidates[k] as Candidate;
      const stats = await this.verify(applyCandidate(this.base, candidate), candidate);
      answers[k] = stats;
      if (stats) this.fallbacks++;
    }
    return answers;
  }
}
