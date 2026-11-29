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
    evaluator: input.evaluator,
    ...(input.signal && { signal: input.signal }),
    ...(input.onProgress && { onProgress: input.onProgress }),
  });
  return { ...result, notOrdered: [...(input.notOrdered ?? [])] };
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
    private readonly verify: (state: BuildState) => Promise<Stats | null>,
  ) {}

  async evaluate(candidates: readonly Candidate[], signal?: AbortSignal): Promise<readonly (Stats | null)[]> {
    const answers = [...(await this.primary.evaluate(candidates, signal))];
    for (let k = 0; k < candidates.length; k++) {
      if (answers[k] !== null && answers[k] !== undefined) continue;
      if (signal?.aborted) break;
      this.refused++;
      const stats = await this.verify(applyCandidate(this.base, candidates[k] as Candidate));
      answers[k] = stats;
      if (stats) this.fallbacks++;
    }
    return answers;
  }
}
