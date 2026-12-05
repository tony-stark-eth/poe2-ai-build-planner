// The run of the fixed rule "best build for a class": ranking, candidates, pre-selection, final round, choice. It drives the
// engine through `BestDeps` (the same functions the tools `create_build`, `optimise` and `apply_proposal` call, wired in
// `engine/best-wiring.ts`), one candidate after the other in one working build. Every finished step is kept, so a cancelled
// run goes on from there. Pure of the clock and the device: the clock comes in through `deps.now`.
import type { KeyValueStore } from "../data/kv";
import type { GearTier, SkillInfo } from "../engine/protocol";
import type { RankRequest, RankRow } from "../engine/rank-session";
import type { StandInRows } from "../engine/stand-in-cache";
import { chooseStandIn } from "../guide/stand-in";
import type { RunBudget } from "../optimizer/budget";
import type { SkillFactsFile } from "../rules/skill-facts";
import {
  BEST_BUILD_LEVEL,
  BEST_CONSTANTS,
  BEST_RULE_VERSION,
  type Candidates,
  CLOCK_STOP_SENTENCE,
  choose,
  ehpThreshold,
  type FinalRow,
  finalists,
  leader,
  PRESELECT_BUDGET,
  PRESELECT_COUNT,
  type PreRow,
  pickCandidates,
  RULE_BUDGET,
  type SetAside,
  UNIQUES_MAX,
} from "./rule";
import { type UniqueDeps, uniquesRowKey, type WithUniques, wearUniques } from "./uniques";

/** A build as the library stores it: the tree and the engine part. */
export interface Snapshot {
  tree: unknown;
  engine: unknown;
}

/** The numbers of the build on screen the rule records. */
export interface BuildNumbers {
  figure: number;
  damageKind: string | null;
  ehp: number | null;
  /** The damage figure the header shows (the same as `figure`). */
  totalDps: number | null;
  /** True when the search that gave these numbers ended by its safety clock (only set then). */
  stoppedEarly?: boolean;
  /** Seconds of each round of the search that gave these numbers (information for the trail; the clock counts per round). */
  roundSeconds?: number[];
  /** Where the seconds of each round went: per part seconds, engine calls, trees in them and whole-tree calculations (information only). */
  roundParts?: Record<string, { seconds: number; calls: number; trees: number; wholeTree: number }>[];
}

/** `transient`: the failure may pass (the engine, an outside stop); the run keeps no row for it and fails, so a later start tries again. */
export type BestOutcome<T> = { ok: true; value: T } | { ok: false; error: string; transient?: true };

export interface BestDeps {
  /** The main attributes of the class (the largest base attributes), by name "str", "dex" or "int". */
  mains(className: string): ReadonlySet<string>;
  /** The ascendancies of the class in the order of the tree; empty when it has none. */
  ascendancies(className: string): string[];
  skills(): Promise<BestOutcome<SkillInfo[]>>;
  /** The ranking for a request (kept per request: asking again answers at once). */
  rank(
    request: RankRequest,
    onProgress: (done: number, total: number) => void,
  ): Promise<BestOutcome<RankRow[]>>;
  /** The hand-written facts of the game version, null when there are none. */
  facts(): Promise<SkillFactsFile | null>;
  /** The rules id and the pinned PoB2 commit and the app version, for the key and the result. */
  identity(): Promise<{
    rulesId: string;
    commit: string;
    appVersion: string;
    factsId: string | null;
    /** The tree version the rules name, for the sentence when no skill facts are stored. */
    treeVersion?: string | null;
  }>;
  /** Makes the build in the working entry: the same as `create_build` (support gems and helper skills as the dialog does). */
  make(args: {
    className: string;
    ascendancy: string | null;
    skillId: string;
    level: number;
    gearTier: GearTier;
  }): Promise<BestOutcome<null>>;
  /** Optimise with goal damage and the budget, until a proposal stands (the balanced one is shown); its verified numbers. */
  optimise(budget: RunBudget, options?: { rounds?: boolean }): Promise<BestOutcome<BuildNumbers>>;
  /** Applies the shown proposal and waits until the build is fitted; the numbers of the build then. */
  apply(): Promise<BestOutcome<BuildNumbers>>;
  /** The build on screen as the library would keep it (and its code), null when it cannot be read. */
  snapshot(): Promise<{ snapshot: Snapshot; code: string | null } | null>;
  /** Stops what a deps call is doing (the search); the call then answers with an error. */
  abortWork(): void;
  /** Before the first build: remembers what was open and keeps it as it is. */
  begin(): Promise<void>;
  /**
   * After the run. With a winner: saves it as a new build named `name`, opens it and answers its id. Without (cancelled or
   * failed): puts back what was open. In both cases the working build goes away.
   */
  end(winner: { snapshot: Snapshot; name: string; skill: string } | null): Promise<string | null>;
  /**
   * The Support Gems the engine chooses for a skill made from nothing at a level (the guide shows them for a stand-in span that
   * holds no step); null when the engine cannot make the build. Absent: the result carries none.
   */
  standInSupports?(request: {
    className: string;
    gearTier: GearTier;
    level: number;
    skillId: string;
  }): Promise<{ name: string; tier: number }[] | null>;
  /**
   * Keeps the stand-in measurements of a finished result where the leveling guide finds them (called for a result found in the
   * store, taken over from Pages or just made). Absent: nothing is kept (tests with fakes).
   */
  keepStandIn?(result: BestResult): Promise<void>;
  /** The saved winner of an earlier run: opens the entry when it is still there, else makes it again from the snapshot. */
  place(
    entryId: string | null,
    winner: { snapshot: Snapshot; name: string; skill: string },
  ): Promise<string | null>;
  now(): number;
  /**
   * The second version of the best build (the winner wearing unique items). Absent: the run makes the plain version only
   * (tests with fakes; the app always has it).
   */
  uniques?: UniqueDeps;
}

export interface BestRequest {
  className: string;
  gearTier: GearTier;
}

/** Everything a run keeps between steps. */
export interface BestKept {
  ruleVersion: number;
  pre: Record<string, PreRow>;
  final: Record<string, FinalRow>;
  seconds: { ranking: number; preselect: number; final: number };
}

export interface BestResult {
  ruleVersion: number;
  key: string;
  className: string;
  gearTier: GearTier;
  level: number;
  pob: { commit: string; rulesId: string; factsId: string | null };
  appVersion: string;
  constants: typeof BEST_CONSTANTS;
  /** The candidates in order with their comparison figure on paper. */
  candidates: { name: string; figure: number; gains?: string[] }[];
  setAside: SetAside[];
  skipped: number;
  pre: PreRow[];
  final: FinalRow[];
  winner: {
    id: string;
    name: string;
    ascendancy: string;
    figure: number;
    damageKind: string | null;
    ehp: number | null;
    compare: number;
    totalDps: number | null;
    /** What the skill gains from; absent in a result stored by an older version. */
    gains?: string[];
  } | null;
  buildName: string | null;
  entryId: string | null;
  /** "published" when the result was calculated in advance and taken over, absent when this device calculated it. */
  source?: "published";
  seconds: { ranking: number; preselect: number; final: number; total: number };
  /**
   * The winner wearing the unique items that help it most, or why there is none. Absent in a result of an older version; the
   * plain part of the result is the same with or without it.
   */
  withUniques?: WithUniques;
  /**
   * The measurements the leveling guide's choice of the stand-in skill needs for the winner as the main skill, made by the same
   * rule the guide uses (`chooseStandIn`). The app keeps them when it takes the result over, so a guide made from it measures
   * nothing for the stand-in. Absent in a result of an older version or when the measurement failed.
   */
  standIn?: StandInRows;
}

export interface BestProgress {
  phase: "ranking" | "preselect" | "final" | "uniques";
  /** "Ranking skills", "Trying X (3 of 12)", "Comparing X as Y (4 of 9)". */
  text: string;
  done: number;
  total: number;
  leader: { skill: string; ascendancy: string; compare: number } | null;
}

export type BestRunEnd =
  | { kind: "done"; result: BestResult; fresh?: boolean }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

/** What a result must be for the request that asks: a result from elsewhere is checked against it. */
export interface BestExpect {
  className: string;
  gearTier: GearTier;
  ruleVersion: number;
}

export interface BestStore {
  kept(key: string): Promise<BestKept | null>;
  keep(key: string, kept: BestKept): Promise<void>;
  /** The finished result; `expect` is for stores that may fetch one from elsewhere (the local one ignores it). */
  result(key: string, expect?: BestExpect): Promise<BestResult | null>;
  keepResult(key: string, result: BestResult): Promise<void>;
  snapshot(key: string, row: string): Promise<Snapshot | null>;
  keepSnapshot(key: string, row: string, snapshot: Snapshot): Promise<void>;
}

/** The store the rule keeps its steps in; `best:` keys in the engine file store. */
export function kvBestStore(kv: KeyValueStore): BestStore {
  const get = async <T>(k: string): Promise<T | null> => (await kv.get<T>(k).catch(() => undefined)) ?? null;
  return {
    kept: (key) => get<BestKept>(key),
    keep: (key, kept) => kv.put(key, kept).catch(() => {}),
    result: (key) => get<BestResult>(`${key}:result`),
    keepResult: (key, result) => kv.put(`${key}:result`, result).catch(() => {}),
    snapshot: (key, row) => get<Snapshot>(`${key}:snap:${row}`),
    keepSnapshot: (key, row, snapshot) => kv.put(`${key}:snap:${row}`, snapshot).catch(() => {}),
  };
}

/** The key a result is kept under: the commit, the rules, the class, the tier and the version of the rule. */
export const bestKey = (commit: string, rulesId: string, className: string, tier: GearTier): string =>
  `best:${commit}:${rulesId}:${className}:${tier}:v${BEST_RULE_VERSION}`;

export const finalKey = (skillId: string, ascendancy: string): string => `${skillId}|${ascendancy}`;

/** "Best Witch: Hexblast (Infernalist)", at most 60 characters. */
export function buildNameOf(className: string, skill: string, ascendancy: string): string {
  const name = `Best ${className}: ${skill}${ascendancy === "" ? "" : ` (${ascendancy})`}`;
  return name.length <= 60 ? name : `${name.slice(0, 59)}…`;
}

const seconds = (ms: number): number => Math.round(ms / 100) / 10;

/** Runs the rule for a class: from what the store keeps to the result. Never rejects. */
export async function runBest(
  deps: BestDeps,
  request: BestRequest,
  store: BestStore,
  signal: AbortSignal,
  onProgress: (p: BestProgress) => void,
): Promise<BestRunEnd> {
  const { className, gearTier } = request;
  let begun = false;
  try {
    const identity = await deps.identity();
    const key = bestKey(identity.commit, identity.rulesId, className, gearTier);
    // a store may ask a server for a result calculated in advance (up to 8 s): say so instead of looking stuck
    onProgress({
      phase: "ranking",
      text: "Looking for a result calculated in advance…",
      done: 0,
      total: 0,
      leader: null,
    });
    const done = await store.result(key, { className, gearTier, ruleVersion: BEST_RULE_VERSION });
    if (done) {
      await deps.keepStandIn?.(done).catch(() => {});
      // placing the build (make the entry, load it, fit it) takes about 20 s: say so
      onProgress({ phase: "ranking", text: "Opening the best build…", done: 0, total: 0, leader: null });
      const snapshot = done.winner
        ? await store.snapshot(key, finalKey(done.winner.id, done.winner.ascendancy))
        : null;
      if (done.winner && snapshot && done.buildName !== null) {
        const entryId = await deps.place(done.entryId, {
          snapshot,
          name: done.buildName,
          skill: done.winner.name,
        });
        const placed = { ...done, entryId };
        await store.keepResult(key, placed);
        return { kind: "done", result: placed };
      }
      return { kind: "done", result: done };
    }

    const kept: BestKept = (await store.kept(key)) ?? {
      ruleVersion: BEST_RULE_VERSION,
      pre: {},
      final: {},
      seconds: { ranking: 0, preselect: 0, final: 0 },
    };
    const stop = (): boolean => signal.aborted;
    const ascendancies = deps.ascendancies(className);
    const finalAscendancies: (string | null)[] = ascendancies.length > 0 ? ascendancies : [null];
    const total = (finalistCount: number): number =>
      1 + PRESELECT_COUNT + finalistCount * finalAscendancies.length;
    let stepsDone = 0;
    const show = (p: Omit<BestProgress, "leader">): void => {
      onProgress({
        ...p,
        leader: (() => {
          const l = leader(Object.values(kept.final));
          return l ? { skill: l.name, ascendancy: l.ascendancy, compare: l.compare } : null;
        })(),
      });
    };

    // 1. ranking
    show({ phase: "ranking", text: "Ranking skills", done: 0, total: total(3) });
    const t0 = deps.now();
    const skills = await deps.skills();
    if (!skills.ok) return { kind: "failed", message: skills.error };
    const rank = await deps.rank(
      {
        className,
        level: BEST_BUILD_LEVEL,
        gearTier,
        rulesId: identity.rulesId,
        skillIds: null,
        supports: false,
      },
      (d, t) => show({ phase: "ranking", text: "Ranking skills", done: t > 0 ? d / t : 0, total: total(3) }),
    );
    if (stop()) return { kind: "cancelled" };
    if (!rank.ok) return { kind: "failed", message: rank.error };
    kept.seconds.ranking += seconds(deps.now() - t0);
    await store.keep(key, kept);
    stepsDone = 1;

    // 2. candidates
    const facts = await deps.facts();
    // without the facts the rain skills would no longer be set aside, and the result would be published as if they were
    if (facts === null)
      return {
        kind: "failed",
        message: `No skill facts are stored for tree version ${identity.treeVersion ?? "unknown"}.`,
      };
    const byId = new Map(skills.value.map((s) => [s.id, s]));
    const found: Candidates = pickCandidates(rank.value, byId, deps.mains(className), facts);
    if (found.candidates.length === 0)
      return { kind: "failed", message: "No skill is left as a candidate for this class." };
    const tried = found.candidates.slice(0, PRESELECT_COUNT);
    const firstAscendancy = ascendancies[0] ?? null;

    await deps.begin();
    begun = true;

    // 3. pre-selection
    for (const [i, c] of tried.entries()) {
      if (kept.pre[c.id]) {
        stepsDone++;
        continue;
      }
      if (stop()) return await cancelled(deps);
      show({
        phase: "preselect",
        text: `Trying ${c.name} (${i + 1} of ${tried.length})`,
        done: stepsDone,
        total: total(Math.min(3, tried.length)),
      });
      const tStep = deps.now();
      const built = await buildRetried(
        () => buildOne(deps, className, firstAscendancy, c.id, gearTier, PRESELECT_BUDGET, false, stop),
        stop,
      );
      if (stop()) return await cancelled(deps);
      if ("clock" in built) return await clockStopped(deps);
      kept.seconds.preselect += seconds(deps.now() - tStep);
      const base = { id: c.id, name: c.name, order: i, gains: c.gains };
      kept.pre[c.id] =
        "error" in built
          ? { ...base, ...NO_MEASURE, error: built.error }
          : { ...base, ...measureOf(built.numbers, c.minionRatio) };
      await store.keep(key, kept);
      stepsDone++;
    }

    // 4. final round
    const chosenSkills = finalists(tried.flatMap((c) => (kept.pre[c.id] ? [kept.pre[c.id] as PreRow] : [])));
    if (chosenSkills.length === 0) {
      await deps.end(null);
      begun = false;
      return { kind: "failed", message: "No candidate could be built, so there is nothing to compare." };
    }
    const finalTotal = chosenSkills.length * finalAscendancies.length;
    let n = 0;
    for (const pre of chosenSkills) {
      const candidate = tried[pre.order] as (typeof tried)[number];
      for (const [a, ascendancy] of finalAscendancies.entries()) {
        n++;
        const fk = finalKey(pre.id, ascendancy ?? "");
        if (kept.final[fk]) {
          stepsDone++;
          continue;
        }
        if (stop()) return await cancelled(deps);
        show({
          phase: "final",
          text: `Comparing ${pre.name}${ascendancy ? ` as ${ascendancy}` : ""} (${n} of ${finalTotal})`,
          done: stepsDone,
          total: total(chosenSkills.length),
        });
        const tStep = deps.now();
        const built = await buildRetried(
          () => buildOne(deps, className, ascendancy, pre.id, gearTier, RULE_BUDGET, true, stop),
          stop,
        );
        if (stop()) return await cancelled(deps);
        if ("clock" in built) return await clockStopped(deps);
        if (!("error" in built) && !built.snapshot)
          return await passingFailure(deps, "The build could not be read back from the engine.");
        kept.seconds.final += seconds(deps.now() - tStep);
        const base = {
          id: pre.id,
          name: pre.name,
          ascendancy: ascendancy ?? "",
          order: pre.order,
          ascendancyOrder: a,
          gains: candidate.gains,
        };
        kept.final[fk] =
          "error" in built
            ? { ...base, ...NO_MEASURE, code: null, error: built.error }
            : { ...base, ...measureOf(built.numbers, candidate.minionRatio), code: built.code };
        if (!("error" in built) && built.snapshot) await store.keepSnapshot(key, fk, built.snapshot);
        await store.keep(key, kept);
        stepsDone++;
      }
    }

    // 5. choice
    const finalRows = Object.values(kept.final).sort(
      (x, y) => x.order - y.order || x.ascendancyOrder - y.ascendancyOrder,
    );
    // a row whose build is not in the store cannot win and would never be rebuilt: drop it, so the next start makes it again
    const lost = [];
    for (const row of finalRows)
      if (!row.error && !(await store.snapshot(key, finalKey(row.id, row.ascendancy)))) lost.push(row);
    if (lost.length > 0) {
      for (const row of lost) delete kept.final[finalKey(row.id, row.ascendancy)];
      await store.keep(key, kept);
      return await passingFailure(deps, "A build could not be kept on this device. Start again to retry it.");
    }
    const winner = choose(finalRows);
    const buildName = winner ? buildNameOf(className, winner.name, winner.ascendancy) : null;
    const snapshot = winner ? await store.snapshot(key, finalKey(winner.id, winner.ascendancy)) : null;
    // 6. the stand-in skill of the leveling guide for the winner: measured here so that no guide has to
    let standIn: StandInRows | null = null;
    if (winner && snapshot) {
      show({
        phase: "final",
        text: `Choosing the skill to play before ${winner.name} can be used`,
        done: stepsDone,
        total: total(chosenSkills.length),
      });
      standIn = await standInRowsOf(deps, skills.value, winner.id, facts, {
        className,
        gearTier,
        rulesId: identity.rulesId,
      });
      if (stop()) return await cancelled(deps);
    }
    const entryId = await deps.end(
      winner && snapshot && buildName ? { snapshot, name: buildName, skill: winner.name } : null,
    );
    begun = false;
    const result: BestResult = {
      ruleVersion: BEST_RULE_VERSION,
      key,
      className,
      gearTier,
      level: BEST_BUILD_LEVEL,
      pob: { commit: identity.commit, rulesId: identity.rulesId, factsId: identity.factsId },
      appVersion: identity.appVersion,
      constants: BEST_CONSTANTS,
      candidates: found.candidates.map((c) => ({ name: c.name, figure: c.figure, gains: c.gains })),
      setAside: found.setAside,
      skipped: found.skipped,
      pre: tried.flatMap((c) => (kept.pre[c.id] ? [kept.pre[c.id] as PreRow] : [])),
      final: finalRows,
      winner: winner && {
        id: winner.id,
        name: winner.name,
        ascendancy: winner.ascendancy,
        figure: winner.figure,
        damageKind: winner.damageKind,
        ehp: winner.ehp,
        compare: winner.compare,
        totalDps: winner.totalDps ?? null,
        gains: winner.gains ?? [],
      },
      buildName,
      entryId,
      seconds: {
        ...kept.seconds,
        total: Math.round((kept.seconds.ranking + kept.seconds.preselect + kept.seconds.final) * 10) / 10,
      },
      ...(standIn && { standIn }),
    };
    if (winner && snapshot) await store.keepResult(key, result);
    await deps.keepStandIn?.(result).catch(() => {});
    // `fresh`: this run made the result, so the stage with unique items may follow; a result found in the store never starts it
    return { kind: "done", result, fresh: true };
  } catch (e) {
    if (begun) await deps.end(null).catch(() => null);
    return {
      kind: "failed",
      message: (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "The run failed.",
    };
  }

  /**
   * A failure that may pass (the engine, a stop from outside) is tried once more at once; when it fails again it is kept
   * as the candidate's error like any other, so a failure that repeats cannot fail every later start of the run.
   */
  async function buildRetried(
    once: () => ReturnType<typeof buildOne>,
    stopped: () => boolean,
  ): Promise<Exclude<Awaited<ReturnType<typeof buildOne>>, { transient: true }> | { error: string }> {
    const first = await once();
    if (!("transient" in first) || stopped()) return first;
    const second = await once();
    return "transient" in second ? { error: second.error } : second;
  }

  /** A failure that may pass (the engine, a stop from outside): the run fails and keeps no row for it, so a later start tries again. */
  async function passingFailure(d: BestDeps, message: string): Promise<BestRunEnd> {
    d.abortWork();
    await d.end(null);
    begun = false;
    return { kind: "failed", message };
  }

  /** A search ended by its safety clock: the run fails with its own sentence; what finished before is kept. */
  async function clockStopped(d: BestDeps): Promise<BestRunEnd> {
    d.abortWork();
    await d.end(null);
    begun = false;
    return { kind: "failed", message: CLOCK_STOP_SENTENCE };
  }

  async function cancelled(d: BestDeps): Promise<BestRunEnd> {
    d.abortWork();
    await d.end(null);
    begun = false;
    return { kind: "cancelled" };
  }
}

/**
 * The measurements the guide's choice of the stand-in skill makes for `mainId`, recorded per level (`chooseStandIn` with the
 * ranking as its measure). Null when the choice cannot be made (a failed ranking, a stop): the guide then measures itself.
 */
async function standInRowsOf(
  deps: BestDeps,
  skills: readonly SkillInfo[],
  mainId: string,
  facts: SkillFactsFile | null,
  request: { className: string; gearTier: GearTier; rulesId: string },
): Promise<StandInRows | null> {
  const main = skills.find((s) => s.id === mainId);
  if (!main) return null;
  const rows = new Map<number, Map<string, RankRow>>();
  const supports: Record<string, Record<string, { name: string; tier: number }[]>> = {};
  try {
    const spans = await chooseStandIn(
      main,
      skills,
      async (level, ids) => {
        const ranked = await deps.rank({ ...request, level, skillIds: ids, supports: false }, () => {});
        if (!ranked.ok) throw new Error(ranked.error);
        const at = rows.get(level) ?? new Map<string, RankRow>();
        rows.set(level, at);
        for (const row of ranked.value) at.set(row.id, row);
        return ranked.value;
      },
      facts,
    );
    if (deps.standInSupports)
      for (const span of [...spans].sort((a, b) => a.to - b.to)) {
        const found = await deps.standInSupports({
          className: request.className,
          gearTier: request.gearTier,
          level: span.to,
          skillId: span.id,
        });
        if (found) {
          const at = supports[String(span.to)] ?? {};
          at[span.id] = found.map((g) => ({ name: g.name, tier: g.tier }));
          supports[String(span.to)] = at;
        }
      }
  } catch {
    return null;
  }
  const out: StandInRows = { rows: {} };
  for (const level of [...rows.keys()].sort((a, b) => a - b)) {
    const at = rows.get(level) as Map<string, RankRow>;
    out.rows[String(level)] = Object.fromEntries([...at].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  if (Object.keys(supports).length > 0) out.supports = supports;
  return out;
}

/**
 * One build of the rule: make it, fill the tree with `budget`, and (final round) apply and fit it. The numbers are the
 * proposal's verified numbers (pre-selection) or those of the fitted build (final round, with its code and snapshot).
 */
async function buildOne(
  deps: BestDeps,
  className: string,
  ascendancy: string | null,
  skillId: string,
  gearTier: GearTier,
  budget: RunBudget,
  apply: boolean,
  stopped: () => boolean,
): Promise<
  | { error: string; transient?: true }
  | { clock: true }
  | { numbers: BuildNumbers; code: string | null; snapshot: Snapshot | null }
> {
  const made = await deps.make({ className, ascendancy, skillId, level: BEST_BUILD_LEVEL, gearTier });
  if (!made.ok) return { error: made.error, ...(made.transient && { transient: true as const }) };
  // a cancel during the making stops here: the search is not started for a run that has ended
  if (stopped()) return { error: "The run was cancelled." };
  // only the final round of the rule (the one that applies) searches in rounds; the pre-selection compares builds, one round is enough
  const filled = await deps.optimise(budget, { rounds: apply });
  if (!filled.ok) return { error: filled.error, ...(filled.transient && { transient: true as const }) };
  // a search that ended by its clock is no result: the run fails (the clock is six hours, so this is a device that cannot go on)
  if (filled.value.stoppedEarly === true) return { clock: true };
  if (!apply) return { numbers: filled.value, code: null, snapshot: null };
  if (stopped()) return { error: "The run was cancelled." };
  const applied = await deps.apply();
  if (!applied.ok) return { error: applied.error, ...(applied.transient && { transient: true as const }) };
  const snap = await deps.snapshot();
  return { numbers: applied.value, code: snap?.code ?? null, snapshot: snap?.snapshot ?? null };
}

const measureOf = (numbers: BuildNumbers, ratio: number | null) => ({
  figure: numbers.figure,
  compare: ratio !== null ? numbers.figure * ratio : numbers.figure,
  damageKind: numbers.damageKind,
  ehp: numbers.ehp,
  totalDps: numbers.totalDps,
});

const NO_MEASURE = { figure: 0, compare: 0, damageKind: null, ehp: null, totalDps: null };

export type UniquesRunEnd =
  | { kind: "done"; result: BestResult }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

/**
 * The second part of a best-build run: the winner of a stored result wearing unique items. It starts from the winner's build in
 * the store, works in a working entry of its own (the winner's library entry is never written to) and puts the winner back on
 * screen at its end, also when it is stopped. Done: the result is stored again with `withUniques` and the version's build is kept
 * under the winner's row with `|uniques`. Stopped: nothing about the stage is stored. Never rejects.
 */
export async function runUniquesStage(
  deps: BestDeps,
  result: BestResult,
  store: BestStore,
  signal: AbortSignal,
  onProgress: (p: BestProgress) => void,
): Promise<UniquesRunEnd> {
  const winner = result.winner;
  const uniques = deps.uniques;
  if (!uniques || !winner || result.buildName === null)
    return { kind: "failed", message: "There is no winner to try unique items on." };
  const row = finalKey(winner.id, winner.ascendancy);
  let begun = false;
  const stopped = (): boolean => signal.aborted;
  try {
    const snapshot = await store.snapshot(result.key, row);
    if (!snapshot) return { kind: "failed", message: "The winner's build is not kept on this device." };
    await deps.begin();
    begun = true;
    let withUniques: WithUniques;
    let versionSnapshot: Snapshot | null = null;
    try {
      const worn = await wearUniques({
        deps: { ...deps, uniques },
        plain: { snapshot, name: result.buildName, compare: winner.compare },
        // compare is the figure times the ratio of all minions to one (1 for every other skill): the same formula for every start
        minionRatio: winner.figure > 0 ? winner.compare / winner.figure : null,
        threshold: ehpThreshold(result.final),
        stopped,
        show: (text, count, measuring) =>
          onProgress({
            phase: "uniques",
            text,
            done: count + (measuring && measuring.total > 0 ? measuring.done / measuring.total : 0),
            total: UNIQUES_MAX,
            leader: null,
          }),
      });
      if (worn.kind === "stopped") return await stoppedStage();
      if (worn.kind === "failed") {
        begun = false;
        await uniques.close();
        return { kind: "failed", message: worn.message };
      }
      withUniques = worn.withUniques;
      versionSnapshot = worn.snapshot;
    } catch (e) {
      if (stopped()) return await stoppedStage();
      // an unexpected throw may be a one-off: nothing is stored, so the stage is offered again
      begun = false;
      await uniques.close().catch(() => undefined);
      return {
        kind: "failed",
        message: `The unique items could not be tried: ${(e instanceof Error ? e.message : String(e)).split("\n")[0] ?? ""}`,
      };
    }
    if (stopped()) return await stoppedStage();
    if (versionSnapshot) await store.keepSnapshot(result.key, uniquesRowKey(row), versionSnapshot);
    const done: BestResult = { ...result, withUniques };
    await store.keepResult(result.key, done);
    begun = false;
    await uniques.close();
    return { kind: "done", result: done };
  } catch (e) {
    if (begun) await uniques.close().catch(() => undefined);
    return {
      kind: "failed",
      message: (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "The unique items failed.",
    };
  }

  async function stoppedStage(): Promise<UniquesRunEnd> {
    deps.abortWork();
    begun = false;
    await uniques?.close();
    return { kind: "cancelled" };
  }
}
