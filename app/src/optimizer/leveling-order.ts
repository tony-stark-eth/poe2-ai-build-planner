/**
 * The order in which to take every passive point of a finished build, from the class start: for each number of points
 * exactly one partial tree, each contained in the next, each connected from the class start, strongest gain first. The
 * same build and goal give the same order (no random numbers; ties go to the lower node index).
 *
 * It is `orderPoints` with the engine holding the full tree: the tree to start from is the class start alone and every
 * candidate is the full tree minus nodes. The algorithm is not copied; see `order.ts`.
 *
 * What is valued how:
 * - Passive pass: partial trees grow from the class start, and the ascendancy nodes stay in the tree during it, so the
 *   passive order is valued with the full ascendancy.
 * - Ascendancy pass: the ascendancy nodes among themselves, on top of the full passive tree.
 * - Gear, gems and configuration stay as the build has them; later steps of the leveling guide change those per level.
 * - The goal has no hard constraints here (a small tree cannot meet the attribute requirements of the gear); the figure
 *   of the goal is a ratio to the full tree, so a prefix scores below 1.
 * - Nodes the app's state does not hold (weapon-set nodes, detached nodes) stay as the build holds them: they are not
 *   ordered and the result names them in `notOrdered`.
 */
import type { Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import type { GoalOptions } from "./goal";
import { type OrderResult, orderPoints } from "./order";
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
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

export interface WholeOrderResult extends OrderResult {
  /** The nodes that stay as the build holds them, as given. */
  notOrdered: readonly number[];
}

export async function orderWholeTree(input: WholeOrderInput): Promise<WholeOrderResult> {
  const { state } = input;
  const start: BuildState = { ...state, allocated: new Set(), attributes: new Map() };
  const result = await orderPoints({
    graph: input.graph,
    from: start,
    to: state,
    engine: state,
    passiveWithAscendancy: true,
    goal: { ...input.goal, constraints: false },
    evaluator: input.held?.some((g) => g.length > 0)
      ? withHeldNodes(input.evaluator, input.graph, state, input.held)
      : input.evaluator,
    ...(input.signal && { signal: input.signal }),
    ...(input.onProgress && { onProgress: input.onProgress }),
  });
  return { ...result, notOrdered: [...(input.notOrdered ?? [])] };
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
 * The held nodes (graph indices, sorted) that a prefix of `state`'s tree leaves without a connection to the class start.
 * `held` is a list of groups: the nodes of one weapon set are connected through the tree and through each other only (a
 * node of the other set does not carry them, as in PoB2); a node in several groups lives when any group reaches it.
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
  /** Per group: the nodes of the group the class start reaches with `allocated`. */
  const alive = (allocated: ReadonlySet<number>): Set<number> => {
    const out = new Set<number>();
    for (const group of held)
      for (const i of reached(new Set([...allocated, ...group]))) if (group.includes(i)) out.add(i);
    return out;
  };
  const hanging = [...alive(state.allocated)].sort((a, b) => a - b);
  return (prefix) => {
    const now = alive(prefix);
    return hanging.filter((h) => !now.has(h));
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
