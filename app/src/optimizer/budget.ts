// What one run of Optimise may spend, counted in things the run does and not in seconds, so that the same build gets the
// same proposal on a fast desktop and on a slow phone. The clock is only a safety net (`safetyMs`).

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
  /** After this many milliseconds the run ends like a tap on "Finish" and says so. */
  safetyMs: number;
}

/**
 * The numbers come from `budget-measure.test.ts` on the real engine (Witch 60 Raging Spirits, Sorceress 100 Arc, Warrior 90
 * mace skill, empty trees, goal damage): 1000 trees is the smallest count (at least 1000) whose damage is within 1 % of a run
 * with 4000 on all three builds (500 was 6 % short on the Sorceress); 150 nodes is the smallest prior within 1 % of asking
 * for all near nodes (the three builds have 116 to 119 near nodes, so 150 is in effect all of them). The fallback and the
 * second search get a quarter of the main count.
 */
export const OPTIMISE_BUDGET: RunBudget = {
  evaluations: 1000,
  priorNodes: 150,
  fallbackEvaluations: 250,
  secondEvaluations: 250,
  safetyMs: 600_000,
};
