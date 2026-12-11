/**
 * The search: a greedy baseline by gain per point, then local search with swap moves, then restarts. All numbers come
 * from the evaluator (PoB2); validity of a tree comes from `../tree`. Same seed and same evaluator give the same result.
 */
import type { Stats } from "../engine/protocol";
import type { Attribute, BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { nodeCost } from "../tree/rules";
import type { ResultCandidate } from "./archive";
import { createGoal, type Goal, type GoalOptions } from "./goal";
import {
  applyTake,
  ascendancySmalls,
  candidateKey,
  candidateOf,
  compoundMove,
  dropMoves,
  freePoints,
  groupBranches,
  isValid,
  leafNodeDrops,
  type Move,
  passiveSmalls,
  perturb,
  type SearchSpace,
  stateKey,
  swapMoves,
  type TakeCandidate,
  takeCandidates,
  without,
} from "./moves";
import type { RequirementsReport } from "./requirements";
import { createRng, shuffled } from "./rng";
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
  /** The clock does not end the search or its greedy phase; only `maxEvaluations` and the signal do. Default false. */
  ignoreClock?: boolean;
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
  /** Estimated gain of taking a key node (later from PoB2's node power); absent means unknown. */
  prior?: ReadonlyMap<number, number>;
  /** Longest path in points a take may cost. Default 10. */
  maxTakeCost?: number;
  /** The choice of every attribute node a move adds; default the class default. */
  attribute?: Attribute;
  /**
   * Hard cap of evaluations per round, in local search and in the first greedy round and each one after a round
   * without a gain. Default 48.
   */
  batchSize?: number;
  /** Cap of a greedy round that follows a pick (the estimates are fresh then). Default 12. */
  greedyBatchSize?: number;
  /** Share of `maxEvaluations` (when given) and of `timeLimitMs` the greedy phase may use. Default 0.5. */
  greedyShare?: number;
  /** Candidates per call of the evaluator; limits are checked between chunks. Default 16. */
  chunkSize?: number;
  /** Restarts without improvement before the search ends. Default 6. */
  patience?: number;
  /** Fraction of the added points a restart gives up. Default 0.5. */
  restartFraction?: number;
  /** Stop after this many evaluations. */
  maxEvaluations?: number;
  /**
   * A tree to start from instead of the base build (the base plus the nodes of the requirement phase), with its stats.
   * The goal's hard constraints take it as their reference; the score still compares with the base build.
   */
  start?: { state: BuildState; stats: Stats };
  /** The stats of the base build when the caller has them already; the base is then not evaluated again. */
  baseStats?: Stats;
  /** The build the player has, when `base` is another tree (see `SearchSpace.origin`). Default `base`. */
  origin?: BuildState;
  /**
   * Trees the clean-up at the end may try, on top of `maxEvaluations`: it drops single leaf nodes whose goal score does not
   * fall without them and spends the points that frees on the best take that gains, until nothing changes. Default 0 (none).
   * It does not run after a stop by the signal or the clock.
   */
  cleanupEvaluations?: number;
  /**
   * Trees the filling after the clean-up may try, on top of `maxEvaluations`: while points of a pool are free, they go to the
   * take that raises the other figure (goal damage: total effective hit points; goal defence: the damage figure) most per
   * point, as long as the goal's own score does not fall. The goal balanced has no other figure: its points go to a take that
   * raises its score, else to one that lowers neither figure. Default 0 (none).
   */
  fillEvaluations?: number;
  /**
   * False: the filling does not take a node that changes neither figure (the third tier), so free points stay free for a later
   * search. A run in rounds sets it for every round and spends what is left in one last pass. Default true.
   */
  neutralFill?: boolean;
  /**
   * True: when no other take can use the free points, the plain passive small nodes join the takes (a single point no notable
   * can reach is spent). Only the last pass of a run in rounds sets it: a search that has not met the attribute requirements yet
   * must not have its free points taken by nodes that do nothing. Default false.
   */
  fillSmalls?: boolean;
}

/** What the filling of free points did (see `SearchOptions.fillEvaluations`). */
export interface FillReport {
  /** Trees it tried. */
  evaluations: number;
  /** Points of the nodes it took, which no gain of the goal's figure paid for. */
  spent: number;
  /** Points of small nodes it took on their own because they do raise the goal's figure (a take aims at a notable and never sees them). */
  gained: number;
  /** The figure they were spent for; null for the goal balanced, which spends them only where neither figure falls. */
  figure: "defence" | "damage" | null;
}

/** What the clean-up at the end of a search did. */
export interface CleanupReport {
  /** Trees it tried. */
  evaluations: number;
  /** Points of nodes it took out because the goal's score did not fall without them. */
  dropped: number;
  /** Points of those it gave to a take that gains. */
  respent: number;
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
  /** Set by the run when the safety net of its budget ended it. */
  stoppedEarly?: boolean;
  /** Set by the run when it ran the requirement phase. */
  requirements?: RequirementsReport;
  /** Set by the run when it handed out several proposals: the distinct trees, each named by the strictest class it wins. */
  candidates?: ResultCandidate[];
  /** Set when a clean-up ran (see `SearchOptions.cleanupEvaluations`). */
  cleanup?: CleanupReport;
  /** Set when free points were filled (see `SearchOptions.fillEvaluations`). */
  fill?: FillReport;
}

interface Scored {
  state: BuildState;
  stats: Stats;
  /** Null: constraint violated. */
  score: number | null;
}

const NEGLIGIBLE = 1e-12;
/** The take the filling chooses in a step, with what it gives. */
type FillPick = { s: Scored; rate: number; key: number; tier: number; cost: number };
/** Trees the filling calculates at once. */
const FILL_BATCH = 16;
/** Restart tries in a row that were not searched (no move, refused start) after which the search ends. */
const MAX_FAILED_STARTS = 40;

export async function optimise(
  graph: TreeGraph,
  base: BuildState,
  options: SearchOptions,
): Promise<SearchResult> {
  const space: SearchSpace = {
    graph,
    base,
    ...(options.origin ? { origin: options.origin } : {}),
    fixed: options.fixed ?? new Set(),
    locked: options.locked ?? new Set(),
    redistributable: options.redistributable ?? 0,
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.keyNodes ? { keyNodes: options.keyNodes } : {}),
    ...(options.maxTakeCost !== undefined ? { maxTakeCost: options.maxTakeCost } : {}),
    ...(options.attribute ? { attribute: options.attribute } : {}),
  };
  const rng = createRng(options.seed);
  const started = options.clock();
  const timeLimit = options.timeLimitMs ?? 60_000;
  const batchSize = Math.max(1, options.batchSize ?? 48);
  const greedyBatchSize = Math.max(1, options.greedyBatchSize ?? 12);
  const greedyShare = options.greedyShare ?? 0.5;
  const chunkSize = Math.max(1, options.chunkSize ?? 16);
  const patience = options.patience ?? 6;
  const restartFraction = options.restartFraction ?? 0.5;
  let evaluations = 0;
  let phase: Progress["phase"] = "baseline";
  let goal: Goal | null = null;
  /** The figures the goal's score is a ratio to (the first tree evaluated). */
  let goalBase: Stats | null = null;
  let best: Scored | null = null;
  let halted: StopReason | null = null;
  const cache = new Map<string, Scored>();
  /** States the evaluator refused (answered null although it was asked), by key. */
  const refusedKeys = new Set<string>();
  /** Nodes whose single take the evaluator refused: a restart does not take them again. */
  const refusedTakes = new Set<number>();
  /** Last observed gain per point of taking a key node, from any state. */
  const rates = new Map<number, number>();

  const stopReason = (): StopReason | null => {
    if (halted) return halted;
    if (options.signal?.aborted) halted = "aborted";
    else if (!options.ignoreClock && options.clock() - started >= timeLimit) halted = "timeout";
    else if (options.maxEvaluations !== undefined && evaluations >= options.maxEvaluations) halted = "budget";
    return halted;
  };

  const keyOf = (state: BuildState): string => candidateKey(candidateOf(base, state));

  /**
   * Evaluates the states that are not cached, in chunks; limits are checked between chunks and results of finished
   * chunks count. The answer is aligned with `states`: null for states the engine could not evaluate or that were
   * not reached before a limit.
   */
  const score = async (states: readonly BuildState[], force = false): Promise<(Scored | null)[]> => {
    const fresh: { state: BuildState; key: string }[] = [];
    const queued = new Set<string>();
    for (const state of states) {
      const key = keyOf(state);
      if (!cache.has(key) && !queued.has(key)) {
        queued.add(key);
        fresh.push({ state, key });
      }
    }
    for (let at = 0; at < fresh.length; ) {
      if (!force && stopReason() !== null) break;
      let size = chunkSize;
      if (!force && options.maxEvaluations !== undefined)
        size = Math.min(size, options.maxEvaluations - evaluations);
      const chunk = fresh.slice(at, at + size);
      at += chunk.length;
      const answers = await options.evaluator.evaluate(
        chunk.map((f) => candidateOf(base, f.state)),
        options.signal,
      );
      evaluations += chunk.length;
      chunk.forEach((f, k) => {
        const stats = answers[k] ?? null;
        if (stats === null) {
          if (!options.signal?.aborted) refusedKeys.add(f.key);
          return;
        }
        const g = goal ?? createGoal(options.goal, stats, options.start?.stats);
        if (!goal) goalBase = stats;
        goal = g;
        const scored = { state: f.state, stats, score: g.score(stats) };
        cache.set(f.key, scored);
        if (scored.score !== null && (best === null || (best.score ?? -Infinity) < scored.score))
          best = scored;
      });
      const leader = best as Scored | null;
      options.onProgress?.({
        evaluations,
        bestScore: leader?.score ?? null,
        bestStats: leader?.stats ?? null,
        baseStats: goalBase,
        phase,
      });
    }
    return states.map((state) => cache.get(keyOf(state)) ?? null);
  };

  // The base build first: its numbers are the reference of the goal.
  if (options.baseStats) {
    const known = createGoal(options.goal, options.baseStats, options.start?.stats);
    goal = known;
    cache.set(keyOf(base), { state: base, stats: options.baseStats, score: known.score(options.baseStats) });
  }
  const [baseScored] = await score([base], true);
  if (!baseScored) throw new Error("The engine could not evaluate the base build.");
  const baseStats = baseScored.stats;
  const baseScore = baseScored.score ?? -Infinity;
  // The base is the floor; a base that violates a constraint still counts as a start.
  best = { ...baseScored, score: baseScore };
  if (options.start && stateKey(options.start.state) !== stateKey(base)) {
    const startScore = createGoal(options.goal, baseStats, options.start.stats).score(options.start.stats);
    if (startScore !== null) {
      best = { state: options.start.state, stats: options.start.stats, score: startScore };
      cache.set(keyOf(options.start.state), best);
    }
  }

  /**
   * Take candidates, best first: those with a known estimate of gain per point (the last observed one, otherwise
   * `prior` over the path cost) by estimate; then the unknown ones, nearest first; at the end the ones that were seen
   * to gain nothing. Ties by node index, so the order is deterministic.
   */
  const ordered = (candidates: readonly TakeCandidate[]): TakeCandidate[] => {
    const known: { c: TakeCandidate; est: number }[] = [];
    const unknown: TakeCandidate[] = [];
    const useless: { c: TakeCandidate; est: number }[] = [];
    for (const c of candidates) {
      const seen = rates.get(c.key);
      const est = seen ?? (options.prior?.get(c.key) ?? Number.NaN) / Math.max(1, c.cost);
      if (Number.isNaN(est)) unknown.push(c);
      else (est > 0 ? known : useless).push({ c, est });
    }
    const byEstimate = (a: { c: TakeCandidate; est: number }, b: { c: TakeCandidate; est: number }) =>
      b.est - a.est || a.c.key - b.c.key;
    unknown.sort((a, b) => a.cost - b.cost || a.key - b.key);
    return [
      ...known.sort(byEstimate).map((x) => x.c),
      ...unknown,
      ...useless.sort(byEstimate).map((x) => x.c),
    ];
  };

  interface Entry {
    move: Move;
    take?: TakeCandidate;
  }

  /** Builds moves from ordered candidates until `quota` of them need an evaluation; cached ones come free. */
  const buildTakes = (
    from: BuildState,
    candidates: readonly TakeCandidate[],
    quota: number,
    seen: Set<string>,
  ) => {
    const entries: Entry[] = [];
    const used: TakeCandidate[] = [];
    let fresh = 0;
    for (const take of candidates) {
      if (fresh >= quota) break;
      used.push(take);
      const move = applyTake(space, from, take);
      if (!move) continue;
      const key = stateKey(move.state);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!cache.has(keyOf(move.state))) fresh++;
      entries.push({ move, take });
    }
    return { entries, used };
  };

  const recordRates = (from: Scored, entries: readonly Entry[], answers: readonly (Scored | null)[]) => {
    entries.forEach((entry, k) => {
      const answer = answers[k];
      if (entry.take && !answer && refusedKeys.has(keyOf(entry.move.state))) refusedTakes.add(entry.take.key);
      if (!entry.take || !answer) return;
      rates.set(
        entry.take.key,
        answer.score === null
          ? -1
          : (answer.score - (from.score ?? -Infinity)) / Math.max(1, entry.take.cost),
      );
    });
  };

  // 1. Greedy by gain per point. Each round evaluates take candidates of the current state, best estimate first: up to
  // `batchSize` in the first round and after a round without a gain, up to `greedyBatchSize` after a pick. The loop ends
  // when two rounds in a row from the same state gain nothing, when no candidate within `maxTakeCost` is left that this
  // state has not tried, or when the phase has used `greedyShare` of the evaluation or time limit; a gain restarts
  // the count from the new state.
  const greedyEvaluations =
    options.maxEvaluations === undefined ? Number.POSITIVE_INFINITY : options.maxEvaluations * greedyShare;
  const greedyUntil = started + timeLimit * greedyShare;
  const greedyDone = (): boolean =>
    evaluations >= greedyEvaluations || (!options.ignoreClock && options.clock() >= greedyUntil);
  let current: Scored = best;
  let tried = new Set<number>();
  let idleRounds = 0;
  let size = batchSize;
  while (stopReason() === null && idleRounds < 2 && !greedyDone()) {
    const left = ordered(takeCandidates(space, current.state)).filter((c) => !tried.has(c.key));
    if (left.length === 0) break;
    const quota = Math.max(1, Math.min(size, Math.ceil(greedyEvaluations - evaluations)));
    const { entries, used } = buildTakes(current.state, left, quota, new Set());
    for (const take of used) tried.add(take.key);
    const answers = await score(entries.map((e) => e.move.state));
    recordRates(current, entries, answers);
    let pick: Scored | null = null;
    let pickRate = 0;
    entries.forEach((entry, k) => {
      const s = answers[k];
      if (!s || s.score === null || !entry.take) return;
      const gain = s.score - (current.score ?? -Infinity);
      const rate = entry.take.cost === 0 ? gain * 1e9 : gain / entry.take.cost;
      if (gain > NEGLIGIBLE && (pick === null || rate > pickRate)) {
        pick = s;
        pickRate = rate;
      }
    });
    if (pick === null) {
      idleRounds++;
      size = batchSize;
    } else {
      current = pick;
      tried = new Set();
      idleRounds = 0;
      size = greedyBatchSize;
    }
  }
  const greedy: Scored = current;

  // 2. Local search with swap moves, 3. restarts. A round has at most `batchSize` evaluations: a third takes, a sixth
  // drops, a third swaps, the rest random compound moves. Moves whose result is cached cost nothing and come on top.
  const improve = async (start: Scored): Promise<Scored> => {
    let at = start;
    while (stopReason() === null) {
      const seen = new Set<string>();
      const entries: Entry[] = [];
      const takes = buildTakes(
        at.state,
        ordered(takeCandidates(space, at.state)),
        Math.ceil(batchSize / 3),
        seen,
      );
      entries.push(...takes.entries);
      let fresh = takes.entries.filter((e) => !cache.has(keyOf(e.move.state))).length;
      const add = (moves: readonly Move[], quota: number): void => {
        let own = 0;
        for (const move of moves) {
          const key = stateKey(move.state);
          if (seen.has(key)) continue;
          const cached = cache.has(keyOf(move.state));
          if (!cached && (own >= quota || fresh >= batchSize)) continue;
          seen.add(key);
          entries.push({ move });
          if (!cached) {
            own++;
            fresh++;
          }
        }
      };
      add(shuffled(rng, dropMoves(space, at.state)), Math.floor(batchSize / 6));
      add(swapMoves(space, at.state, rng, Math.ceil(batchSize / 3)), Math.ceil(batchSize / 3));
      for (let tries = 0; fresh < batchSize && tries < batchSize; tries++) {
        const move = compoundMove(space, at.state, rng);
        if (move) add([move], batchSize);
      }
      if (entries.length === 0) break;
      const answers = await score(entries.map((e) => e.move.state));
      recordRates(at, takes.entries, answers.slice(0, takes.entries.length));
      let better: Scored | null = null;
      for (const s of answers) {
        if (
          s !== null &&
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
  // A restart that cannot be made, or whose start the evaluator refuses or the goal's constraint rejects, was not searched:
  // it does not count against `patience`. A run that still has time keeps trying; `MAX_FAILED_STARTS` in a row end it.
  let idle = 0;
  let failedStarts = 0;
  while (idle < patience && failedStarts < MAX_FAILED_STARTS && stopReason() === null) {
    phase = "restart";
    const from = (best as Scored).state;
    // A node the best tree holds was taken on another path after all: locking it would make every restart invalid.
    const avoid = [...refusedTakes].filter((i) => !from.allocated.has(i));
    const restartSpace =
      avoid.length === 0 ? space : { ...space, locked: new Set([...space.locked, ...avoid]) };
    const move = perturb(restartSpace, from, rng, restartFraction);
    if (move === null) {
      failedStarts++;
      continue;
    }
    const [start] = await score([move.state]);
    if (!start || start.score === null) {
      failedStarts++;
      continue;
    }
    failedStarts = 0;
    idle++;
    phase = "local";
    const end = await improve(start);
    if (end.score !== null && end.score > (top.score ?? -Infinity) + NEGLIGIBLE) {
      top = end;
      idle = 0;
    }
  }
  // 4. Clean-up. A take is a bundle (path and notable); when its tip stops paying later, no move takes the tip out alone, and
  // an equal score is not accepted as a gain. So: try every leaf node without itself, drop those whose score does not fall,
  // spend the points that frees on the best take (which must gain, as everywhere), and go on until nothing changes or the
  // clean-up's own trees are used. The order is by node id, so the result is the same every time.
  // The reason is read before the clean-up: its own trees must not turn "finished" into "budget".
  const reason: StopReason = stopReason() ?? "finished";
  let cleanup: CleanupReport | undefined;
  const cleanupLimit = options.cleanupEvaluations ?? 0;
  if (cleanupLimit > 0 && reason !== "aborted" && reason !== "timeout") {
    const report: CleanupReport = { evaluations: 0, dropped: 0, respent: 0 };
    const left = (): number => cleanupLimit - report.evaluations;
    const quiet = (): boolean => options.signal?.aborted === true || left() <= 0;
    /** `score` for the clean-up: its own count, not the search's budget; nothing new once the signal aborts. */
    const cleanScore = async (states: readonly BuildState[]): Promise<(Scored | null)[]> => {
      if (options.signal?.aborted) return states.map((s) => cache.get(keyOf(s)) ?? null);
      const allowed: BuildState[] = [];
      const queued = new Set<string>();
      let room = left();
      for (const state of states) {
        const key = keyOf(state);
        if (cache.has(key)) allowed.push(state);
        else if (!queued.has(key) && room > 0) {
          queued.add(key);
          room--;
          allowed.push(state);
        }
      }
      const before = evaluations;
      await score(allowed, true);
      report.evaluations += evaluations - before;
      return states.map((state) => cache.get(keyOf(state)) ?? null);
    };
    const holds = (s: Scored | null, at: Scored): s is Scored =>
      s !== null && s.score !== null && s.score >= (at.score ?? -Infinity) - NEGLIGIBLE;

    /** Takes out the leaf nodes the tree does without; the same state when there are none. */
    const dropWorthless = async (at: Scored): Promise<Scored> => {
      const drops = leafNodeDrops(space, at.state);
      if (drops.length === 0) return at;
      const answers = await cleanScore(drops.map((d) => d.state));
      const free = drops.filter((_, k) => holds(answers[k] ?? null, at));
      if (free.length === 0) return at;
      const together = without(at.state, new Set(free.map((d) => d.node)));
      if (isValid(space, together)) {
        const [all] = await cleanScore([together]);
        if (holds(all ?? null, at)) return all as Scored;
      }
      // dropped together they cost something: one after the other, each checked against the tree so far
      let now = at;
      for (const d of free) {
        if (quiet()) break;
        const one = without(now.state, new Set([d.node]));
        if (!isValid(space, one)) continue;
        const [answer] = await cleanScore([one]);
        if (holds(answer ?? null, now)) now = answer as Scored;
      }
      return now;
    };

    /** Gives the free points to the best take that gains: one round of the best-estimated takes, at most `batchSize` trees. */
    const spendFreed = async (at: Scored): Promise<Scored> => {
      let now = at;
      while (!quiet()) {
        const candidates = ordered(takeCandidates(space, now.state));
        if (candidates.length === 0) break;
        const { entries } = buildTakes(now.state, candidates, Math.min(batchSize, left()), new Set());
        if (entries.length === 0) break;
        const answers = await cleanScore(entries.map((e) => e.move.state));
        recordRates(now, entries, answers);
        let pick: Scored | null = null;
        let pickRate = 0;
        entries.forEach((entry, k) => {
          const s = answers[k];
          if (!s || s.score === null || !entry.take) return;
          const gain = s.score - (now.score ?? -Infinity);
          const rate = entry.take.cost === 0 ? gain * 1e9 : gain / entry.take.cost;
          if (gain > NEGLIGIBLE && (pick === null || rate > pickRate)) {
            pick = s;
            pickRate = rate;
          }
        });
        if (pick === null) break;
        now = pick;
      }
      return now;
    };

    const cost = (state: BuildState, other: BuildState): number => {
      let sum = 0;
      for (const i of state.allocated) if (!other.allocated.has(i)) sum += nodeCost(graph, i);
      return sum;
    };
    let at = best as Scored;
    while (!quiet()) {
      const dropped = await dropWorthless(at);
      if (dropped === at) break;
      report.dropped += cost(at.state, dropped.state);
      const spent = await spendFreed(dropped);
      report.respent += cost(spent.state, dropped.state);
      at = spent;
    }
    if (at !== best) best = at;
    cleanup = report;
  }

  // 5. Filling. Points that no take with a gain of the goal's figure can use stay free, and a player sees that as a defect. They
  // go to the take that raises the other figure most per point, as long as the goal's own score does not fall; ties by node id.
  // When no take raises either figure, they go to the cheapest take that lowers neither (see the tiers below).
  // The goal balanced has no other figure (its score holds both): no second tier, and a take of the third lowers neither figure.
  // A take that gained nothing before is not tried again in this phase.
  let fill: FillReport | undefined;
  const fillLimit = options.fillEvaluations ?? 0;
  if (fillLimit > 0 && reason !== "aborted" && reason !== "timeout") {
    const balanced = options.goal.kind === "balanced";
    const damageKey = options.goal.damageKey ?? "TotalDPS";
    const figure = balanced ? null : options.goal.kind === "damage" ? "defence" : "damage";
    const key = options.goal.kind === "damage" ? "TotalEHP" : damageKey;
    /** The relative change of one figure from `was` to `now`; 0 when either is missing. */
    const change = (was: number | null, now: number | null): number =>
      now === null || was === null ? 0 : was > 0 ? now / was - 1 : now - was;
    const report: FillReport = { evaluations: 0, spent: 0, gained: 0, figure };
    let smalls = ascendancySmalls(space);
    let passiveSmallsOn = false;
    /** Last resort: the passive small nodes join the takes, once, when the takes so far cannot use the points that are free. */
    const widen = (free: { passive: number }): boolean => {
      if (!options.fillSmalls || passiveSmallsOn || free.passive <= 0) return false;
      passiveSmallsOn = true;
      smalls = [...smalls, ...passiveSmalls(space)];
      return true;
    };
    const room = (): number => fillLimit - report.evaluations;
    let at = best as Scored;
    const useless = new Set<number>();
    /** The tier and rate of each take when it was last calculated (in an earlier step, against another tree). */
    const last = new Map<number, { tier: number; rate: number }>();
    while (room() > 0 && !options.signal?.aborted) {
      const free = freePoints(space, at.state);
      if (free.passive <= 0 && free.ascendancy <= 0) break;
      const candidates = takeCandidates(space, at.state, smalls)
        .filter((c) => !useless.has(c.key))
        .sort((a, b) => a.cost - b.cost || a.key - b.key);
      const moves: { move: Move; take: TakeCandidate }[] = [];
      for (const take of candidates) {
        const move = applyTake(space, at.state, take);
        if (move) moves.push({ move, take });
      }
      if (moves.length === 0) {
        if (widen(free)) continue;
        break;
      }
      const was = at.stats[key];
      // a take that raises the goal's own figure comes first (a small node alone), then the one that raises the other figure most
      // Three tiers: a take that raises the goal's own figure, then one that raises the other figure, then one that lowers
      // neither (its rate is 0, so the cheapest comes first, ties by node id): a point left free is worth more than a node
      // that does nothing, and a player sees a free point as a defect.
      let pick = null as FillPick | null;
      const judge = (m: { move: Move; take: TakeCandidate }): void => {
        const s = cache.get(keyOf(m.move.state));
        const now = s?.stats[key] ?? null;
        if (!s || s.score === null || s.score < (at.score ?? -Infinity) - NEGLIGIBLE) {
          useless.add(m.take.key);
          return;
        }
        const primaryGain = s.score - (at.score ?? -Infinity);
        const otherGain = balanced ? 0 : change(was, now);
        // balanced: neither figure may fall (the score is their product, so one could fall while the score holds)
        const neither = balanced
          ? change(at.stats[damageKey], s.stats[damageKey]) >= -NEGLIGIBLE &&
            change(at.stats.TotalEHP, s.stats.TotalEHP) >= -NEGLIGIBLE
          : otherGain >= -NEGLIGIBLE;
        const tier =
          primaryGain > NEGLIGIBLE
            ? 3
            : otherGain > NEGLIGIBLE
              ? 2
              : options.neutralFill !== false && neither
                ? 1
                : 0;
        if (tier === 0) {
          useless.add(m.take.key);
          return;
        }
        const rate = tier === 1 ? 0 : (tier === 3 ? primaryGain : otherGain) / Math.max(1, m.take.cost);
        last.set(m.take.key, { tier, rate });
        const better =
          pick === null ||
          tier > pick.tier ||
          (tier === pick.tier &&
            (tier === 1
              ? m.take.cost < pick.cost || (m.take.cost === pick.cost && m.take.key < pick.key)
              : rate > pick.rate + NEGLIGIBLE ||
                (Math.abs(rate - pick.rate) <= NEGLIGIBLE && m.take.key < pick.key)));
        if (better) pick = { s, rate, key: m.take.key, tier, cost: m.take.cost };
      };
      // Lazy: a take calculated in an earlier step is tried again in the order of what it gave then, and the step stops at the
      // first one whose earlier figures cannot beat the pick (a take rarely gives more after another one was taken). Takes not
      // calculated yet come first, cheapest first.
      const lastOf = (m: { take: TakeCandidate }) => last.get(m.take.key);
      const order = [...moves].sort((a, b) => {
        const x = lastOf(a);
        const y = lastOf(b);
        if (!x || !y) return x === y ? a.take.cost - b.take.cost || a.take.key - b.take.key : x ? 1 : -1;
        if (x.tier !== y.tier) return y.tier - x.tier;
        if (x.tier !== 1 && Math.abs(x.rate - y.rate) > NEGLIGIBLE) return y.rate - x.rate;
        return a.take.cost - b.take.cost || a.take.key - b.take.key;
      });
      const cannotBeat = (m: { take: TakeCandidate }): boolean => {
        const x = lastOf(m);
        if (!pick || !x) return false;
        if (x.tier !== pick.tier) return x.tier < pick.tier;
        if (x.tier === 1)
          return m.take.cost > pick.cost || (m.take.cost === pick.cost && m.take.key > pick.key);
        return (
          x.rate < pick.rate - NEGLIGIBLE ||
          (Math.abs(x.rate - pick.rate) <= NEGLIGIBLE && m.take.key > pick.key)
        );
      };
      let next = 0;
      while (next < order.length && !options.signal?.aborted) {
        if (cannotBeat(order[next] as (typeof order)[number])) break;
        // a batch of a fixed size, so that the order of the calculations does not depend on the number of helper engines;
        // only the trees that are not known cost a tree of the filling's own
        const batch: typeof order = [];
        let fresh = 0;
        while (next < order.length && batch.length < FILL_BATCH) {
          const m = order[next] as (typeof order)[number];
          const known = cache.has(keyOf(m.move.state));
          if (!known && fresh >= room()) break;
          if (!known) fresh++;
          batch.push(m);
          next++;
        }
        if (batch.length === 0) break;
        const before = evaluations;
        await score(
          batch.map((m) => m.move.state),
          true,
        );
        report.evaluations += evaluations - before;
        for (const m of batch) judge(m);
      }
      if (pick === null) {
        if (widen(free)) continue;
        break;
      }
      for (const i of pick.s.state.allocated)
        if (!at.state.allocated.has(i)) report[pick.tier === 3 ? "gained" : "spent"] += nodeCost(graph, i);
      at = pick.s;
    }
    if (at !== best) best = at;
    fill = report;
  }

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
    ...(cleanup && { cleanup }),
    ...(fill && { fill }),
  };
}
