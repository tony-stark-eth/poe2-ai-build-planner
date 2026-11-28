/**
 * The search: a greedy baseline by gain per point, then local search with swap moves, then restarts. All numbers come
 * from the evaluator (PoB2); validity of a tree comes from `../tree`. Same seed and same evaluator give the same result.
 */
import type { Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { nodeCost } from "../tree/rules";
import { createGoal, type Goal, type GoalOptions } from "./goal";
import {
  candidateKey,
  candidateOf,
  compoundMove,
  dropMoves,
  groupBranches,
  isValid,
  type Move,
  perturb,
  type SearchSpace,
  stateKey,
  swapMoves,
  takeMoves,
} from "./moves";
import { createRng } from "./rng";
import type { Branch, Evaluator, Progress, StopReason } from "./types";

export interface SearchOptions {
  evaluator: Evaluator;
  goal: GoalOptions;
  /** Seed of the random generator; it is part of the result. */
  seed: number;
  /** Milliseconds; any monotonic clock. Injected so tests need no real time. */
  clock: () => number;
  /** Default 60 000. */
  timeLimitMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
  /** Allocated nodes that stay. */
  fixed?: ReadonlySet<number>;
  /** Nodes never taken. */
  locked?: ReadonlySet<number>;
  limits?: SearchSpace["limits"];
  /** Points of the base build that may be moved; default 0 (only free points are spent). */
  redistributable?: number;
  keyNodes?: readonly number[];
  /** Candidates per round of local search. Default 48. */
  batchSize?: number;
  /** Restarts without improvement before the search ends. Default 6. */
  patience?: number;
  /** Fraction of the added points a restart gives up. Default 0.5. */
  restartFraction?: number;
  /** Stop after this many evaluations. */
  maxEvaluations?: number;
}

export interface SearchResult {
  state: BuildState;
  stats: Stats;
  /** Goal score of `stats` (relative to the base build, see goal.ts). */
  score: number;
  /** The greedy result: the bar the search has to beat. */
  baselineState: BuildState;
  baselineStats: Stats;
  baselineScore: number;
  baseStats: Stats;
  evaluations: number;
  seed: number;
  taken: Branch[];
  dropped: Branch[];
  stopReason: StopReason;
}

interface Scored {
  state: BuildState;
  stats: Stats;
  /** Null: constraint violated. */
  score: number | null;
}

const NEGLIGIBLE = 1e-12;

export async function optimise(
  graph: TreeGraph,
  base: BuildState,
  options: SearchOptions,
): Promise<SearchResult> {
  const space: SearchSpace = {
    graph,
    base,
    fixed: options.fixed ?? new Set(),
    locked: options.locked ?? new Set(),
    redistributable: options.redistributable ?? 0,
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.keyNodes ? { keyNodes: options.keyNodes } : {}),
  };
  const rng = createRng(options.seed);
  const started = options.clock();
  const timeLimit = options.timeLimitMs ?? 60_000;
  const batchSize = options.batchSize ?? 48;
  const patience = options.patience ?? 6;
  const restartFraction = options.restartFraction ?? 0.5;
  let evaluations = 0;
  let phase: Progress["phase"] = "baseline";
  let goal: Goal | null = null;
  let best: Scored | null = null;
  const cache = new Map<string, Scored>();

  const stopReason = (): StopReason | null => {
    if (options.signal?.aborted) return "aborted";
    if (options.clock() - started >= timeLimit) return "timeout";
    if (options.maxEvaluations !== undefined && evaluations >= options.maxEvaluations) return "budget";
    return null;
  };

  /** Evaluates the states in one batch; the cache answers states seen before. Results are in the order given. */
  const score = async (states: readonly BuildState[]): Promise<Scored[]> => {
    const fresh: { state: BuildState; key: string }[] = [];
    const queued = new Set<string>();
    for (const state of states) {
      const key = candidateKey(candidateOf(base, state));
      if (!cache.has(key) && !queued.has(key)) {
        queued.add(key);
        fresh.push({ state, key });
      }
    }
    if (fresh.length > 0) {
      const answers = await options.evaluator.evaluate(fresh.map((f) => candidateOf(base, f.state)));
      evaluations += fresh.length;
      fresh.forEach((f, k) => {
        const stats = answers[k] ?? null;
        if (stats === null) return;
        const g = goal ?? createGoal(options.goal, stats);
        goal = g;
        const scored = { state: f.state, stats, score: g.score(stats) };
        cache.set(f.key, scored);
        if (scored.score !== null && (best === null || (best.score ?? -Infinity) < scored.score))
          best = scored;
      });
    }
    const out: Scored[] = [];
    for (const state of states) {
      const hit = cache.get(candidateKey(candidateOf(base, state)));
      if (hit) out.push(hit);
    }
    options.onProgress?.({ evaluations, bestScore: (best as Scored | null)?.score ?? null, phase });
    return out;
  };

  // The base build first: its numbers are the reference of the goal.
  const [baseScored] = await score([base]);
  if (!baseScored) throw new Error("The engine could not evaluate the base build.");
  const baseStats = baseScored.stats;
  const baseScore = baseScored.score ?? -Infinity;
  // The base is the floor; a base that violates a constraint still counts as a start.
  best = { ...baseScored, score: baseScored.score ?? -Infinity };

  // 1. Greedy by gain per point.
  let current: Scored = best;
  while (stopReason() === null) {
    const moves = takeMoves(space, current.state);
    if (moves.length === 0) break;
    const scored = await score(moves.map((m) => m.state));
    let pick: Scored | null = null;
    let pickRate = 0;
    for (const s of scored) {
      if (s.score === null) continue;
      const gain = s.score - (current.score ?? -Infinity);
      const cost = [...s.state.allocated]
        .filter((i) => !current.state.allocated.has(i))
        .reduce((sum, i) => sum + nodeCost(graph, i), 0);
      const rate = cost === 0 ? gain * 1e9 : gain / cost;
      if (gain > NEGLIGIBLE && (pick === null || rate > pickRate)) {
        pick = s;
        pickRate = rate;
      }
    }
    if (pick === null) break;
    current = pick;
  }
  const greedy: Scored = current;

  // 2. Local search with swap moves, 3. restarts.
  const improve = async (start: Scored): Promise<Scored> => {
    let at = start;
    while (stopReason() === null) {
      const moves: Move[] = [
        ...takeMoves(space, at.state),
        ...dropMoves(space, at.state),
        ...swapMoves(space, at.state, rng, batchSize),
      ];
      const seen = new Set<string>(moves.map((m) => stateKey(m.state)));
      for (let tries = 0; moves.length < batchSize * 2 && tries < batchSize; tries++) {
        const move = compoundMove(space, at.state, rng);
        if (move && !seen.has(stateKey(move.state)) && isValid(space, move.state)) {
          seen.add(stateKey(move.state));
          moves.push(move);
        }
      }
      if (moves.length === 0) break;
      const scored = await score(moves.map((m) => m.state));
      let better: Scored | null = null;
      for (const s of scored) {
        if (
          s.score !== null &&
          s.score > (at.score ?? -Infinity) + NEGLIGIBLE &&
          (better === null || s.score > (better.score ?? -Infinity))
        ) {
          better = s;
        }
      }
      if (better === null) break;
      at = better;
    }
    return at;
  };

  phase = "local";
  let top = await improve(greedy);
  let idle = 0;
  while (idle < patience && stopReason() === null) {
    phase = "restart";
    const move = perturb(space, (best as Scored).state, rng, restartFraction);
    idle++;
    if (move === null || !isValid(space, move.state)) continue;
    const [start] = await score([move.state]);
    if (!start || start.score === null) continue;
    phase = "local";
    const end = await improve(start);
    if (end.score !== null && end.score > (top.score ?? -Infinity) + NEGLIGIBLE) {
      top = end;
      idle = 0;
    }
  }
  const reason: StopReason = stopReason() ?? "finished";

  const result = best as Scored;
  const diff = candidateOf(base, result.state);
  return {
    state: result.state,
    stats: result.stats,
    score: result.score ?? baseScore,
    baselineState: greedy.state,
    baselineStats: greedy.stats,
    baselineScore: greedy.score ?? baseScore,
    baseStats,
    evaluations,
    seed: options.seed,
    taken: groupBranches(graph, diff.add),
    dropped: groupBranches(graph, diff.remove),
    stopReason: reason,
  };
}
