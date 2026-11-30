import type { Attribute, Stats } from "../engine/protocol";

/**
 * A tree to evaluate, as a difference to the base build the search started from. Node numbers are graph indices
 * (`TreeGraph.nodes`), sorted ascending.
 */
export interface Candidate {
  readonly add: readonly number[];
  readonly remove: readonly number[];
  /** The choice of an attribute node in `add`, by graph index. An attribute node without one gets the evaluator's default. */
  readonly attributes?: Readonly<Record<number, Attribute>>;
}

/**
 * The calculation engine as the search sees it. One call evaluates a whole round; the answers come in the order of the
 * candidates. `null` means the engine could not evaluate the candidate (it is then not used). The evaluator never
 * decides whether a tree is valid; the search only sends valid trees.
 */
export interface Evaluator {
  evaluate(candidates: readonly Candidate[], signal?: AbortSignal): Promise<readonly (Stats | null)[]>;
}

/** Random numbers in [0, 1). Always seeded; the search never calls `Math.random`. */
export type Rng = () => number;

/** A group of nodes that is taken or dropped together. `key` is the notable (or the far end) that names it. */
export interface Branch {
  readonly key: number;
  /** Graph indices, sorted ascending. */
  readonly nodes: readonly number[];
}

export type StopReason = "finished" | "aborted" | "timeout" | "budget";

export interface Progress {
  evaluations: number;
  /** Goal score of the best valid tree so far; null while none satisfies the constraints. */
  bestScore: number | null;
  /** The figures of that tree and of the build the score is a ratio to; null while there is no best tree. */
  bestStats?: Stats | null;
  baseStats?: Stats | null;
  phase: "baseline" | "local" | "restart";
}

/** What the preparation of a run found out about the nodes: their values, the attribute choice and the damage figure. */
export interface NodeValues {
  prior: ReadonlyMap<number, number>;
  attribute: Attribute;
  damageKey: "CombinedDPS" | "TotalDPS";
}
