import { EngineError } from "../engine/client";
import type { NodePowerResult, Outcome } from "../engine/pool";
import type { Attribute, NodeChange, PowerStat, Stats } from "../engine/protocol";
import type { TreeGraph } from "../tree/model";
import type { Candidate, Evaluator } from "./types";

/** The part of EnginePool the evaluator uses; tests pass a fake. */
export interface EvaluationPool {
  evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>>;
  nodePower(stat: PowerStat, nodeIds?: readonly number[]): Promise<Outcome<NodePowerResult>>;
}

/**
 * The search's evaluator on the engine pool. Candidates are differences to the tree of the loaded build, in graph
 * indices; they go to the engine as PoB2 node ids (`graph.nodes[i].id`). The pool cuts a batch over its workers.
 *
 * The `remove` list of a candidate must be complete (the search includes the nodes that hang on the removed ones).
 * The engine answers `null` for candidates it refuses (an added attribute node without a choice, removal of nodes that
 * allow unconnected allocation, incomplete removals, errors); the search does not use them.
 */
export class PoolEvaluator implements Evaluator {
  /**
   * `defaultAttribute` is the choice of an added attribute node (`GraphNode.attribute`) that a candidate gives none for;
   * without it such a candidate is refused by the engine (null).
   */
  constructor(
    private readonly pool: EvaluationPool,
    private readonly graph: Pick<TreeGraph, "nodes">,
    private readonly defaultAttribute?: Attribute,
  ) {}

  private change(c: Candidate): NodeChange {
    const attributes: Record<string, Attribute> = {};
    for (const i of c.add) {
      if (!this.graph.nodes[i]?.attribute) continue;
      const choice = c.attributes?.[i] ?? this.defaultAttribute;
      if (choice) attributes[String(this.idOf(i))] = choice;
    }
    return {
      add: c.add.map((i) => this.idOf(i)),
      remove: c.remove.map((i) => this.idOf(i)),
      ...(Object.keys(attributes).length > 0 && { attributes }),
    };
  }

  private idOf(index: number): number {
    const node = this.graph.nodes[index];
    if (!node) throw new RangeError(`No node with graph index ${index}`);
    return node.id;
  }

  /**
   * Evaluates the candidates, answers in their order. When the signal aborts, the call returns at once with `null`
   * for every candidate (the calculations already sent run to their end on the workers; their answers are dropped).
   * Throws when the loaded build changed while the batch ran: its answers would belong to another build.
   */
  async evaluate(candidates: readonly Candidate[], signal?: AbortSignal): Promise<readonly (Stats | null)[]> {
    const none = (): (Stats | null)[] => candidates.map(() => null);
    if (signal?.aborted || candidates.length === 0) return none();
    const changes: NodeChange[] = candidates.map((c) => this.change(c));
    const outcome = await raceAbort(this.pool.evaluateMany(changes), signal);
    if (outcome === ABORTED) return none();
    if (outcome.status === "superseded")
      throw new EngineError("The build changed while candidates were evaluated");
    return outcome.value;
  }

  /**
   * The change of `stat` when each node is added alone (api.lua `nodePower`), keyed by graph index. Nodes the engine
   * gives no power (no mods, allocated, granted, attribute nodes) are absent; a number PoB2 did not give is absent too.
   * `base` is the stats of the loaded build; `attributes` the power of one attribute node per choice.
   */
  async nodePower(
    stat: PowerStat,
    indices: readonly number[],
    signal?: AbortSignal,
  ): Promise<{
    base: Stats;
    power: Map<number, number>;
    /** Power of one attribute node per choice (any attribute node is like any other); null when none is free. */
    attributes: Record<Attribute, number | null> | null;
  } | null> {
    if (signal?.aborted) return null;
    const ids = indices.map((i) => this.idOf(i));
    const indexOfId = new Map(ids.map((id, k) => [id, indices[k] as number]));
    const outcome = await raceAbort(this.pool.nodePower(stat, ids), signal);
    if (outcome === ABORTED) return null;
    if (outcome.status === "superseded")
      throw new EngineError("The build changed while node power was calculated");
    const power = new Map<number, number>();
    for (const [id, value] of Object.entries(outcome.value.power)) {
      const index = indexOfId.get(Number(id));
      if (index !== undefined && value !== null) power.set(index, value);
    }
    return { base: outcome.value.base, power, attributes: outcome.value.attributes };
  }
}

const ABORTED = Symbol("aborted");

/** The promise's result, or ABORTED as soon as the signal aborts (the promise itself is left to finish). */
function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | typeof ABORTED> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
