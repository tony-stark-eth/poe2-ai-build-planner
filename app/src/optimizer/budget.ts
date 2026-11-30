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

/** The numbers come from the measurement in `budget-measure.test.ts` (see the report of the work that made it). */
export const OPTIMISE_BUDGET: RunBudget = {
  evaluations: 2000,
  priorNodes: 400,
  fallbackEvaluations: 500,
  secondEvaluations: 500,
  safetyMs: 600_000,
};
