// What one run of Optimise may spend, counted in things the run does and not in seconds, so that the same build gets the
// same proposal on a fast desktop and on a slow phone. The clock is only a safety net (`safetyMs`, which counts silence, not the length of the run).

/** Limits of one run. Every count is exact: a run asks for these many nodes and tries these many trees, no more. */
export interface RunBudget {
  /** Trees the main search may try. */
  evaluations: number;
  /** Nodes (nearest first) that are asked for their value before the search; all when there are fewer. */
  priorNodes: number;
  /** Trees the search from the attribute-first start may try (only when the attribute requirements need it). */
  fallbackEvaluations: number;
  /** Trees the second search for the bold proposal may try (only when several proposals are asked for). */
  secondEvaluations: number;
  /** Trees the clean-up at the end of the main search may try (it takes out leaf nodes that add nothing and spends their points). */
  cleanupEvaluations?: number;
  /** Trees the filling of free points after the clean-up may try (see `SearchOptions.fillEvaluations`). */
  fillEvaluations?: number;
  /** False: the filling leaves free points that no node with an effect can use (see `SearchOptions.neutralFill`). Default true. */
  fillNeutral?: boolean;
  /** True: plain passive small nodes may take the points no other take can use (see `SearchOptions.fillSmalls`). Default false. */
  fillSmalls?: boolean;
  /**
   * After this many milliseconds without a sign of progress (an engine call of the run that came back, a whole-tree
   * calculation, a change of part; time while the page is hidden does not count) the run ends like a tap on "Finish" and
   * says so. A run that is still working is never ended by it, however long it takes in all.
   */
  safetyMs: number;
}

/**
 * The numbers come from `budget-measure.test.ts` (three made builds with empty trees) and `budget-filled-measure.test.ts`
 * (the three reference builds, ten points movable) on the real engine, goal damage. 2000 trees is the smallest count (at
 * least 1000) whose damage is within 1 % of a run with 4000 on all six builds: 1000 was 3.7 % short on the Druid and 500 was
 * 6 % short on the Sorceress. 150 nodes is the smallest prior within 1 % of asking for all near nodes (identical results on
 * all six; filled builds have 565 to 938 near nodes, and 150 saves 3 to 8 seconds of prior). The fallback and the second
 * search get a quarter of the main count. The clean-up gets 300 trees: one pass over the leaf nodes of a full tree is about 120.
 * The filling gets 800 trees: its first step tries every take once (about 430 on a level-100 Witch with 30 points free), the
 * later steps only the takes that can still beat the best (600 trees in all there; 200 left 19 passive and 6 ascendancy points free).
 * Each round of Optimise (see `ui/optimise.ts`) has this budget again.
 */
export const OPTIMISE_BUDGET: RunBudget = {
  evaluations: 2000,
  priorNodes: 150,
  fallbackEvaluations: 500,
  secondEvaluations: 500,
  cleanupEvaluations: 300,
  fillEvaluations: 800,
  safetyMs: 600_000,
};
