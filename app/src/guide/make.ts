import type { Outcome } from "../engine/pool";
import type { CheckpointInfo, CheckpointRequest, SkillInfo, Stats } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import { type PobPin, rulesPack } from "../engine/rules-pack";
import type { GoalOptions } from "../optimizer/goal";
import { FallbackEvaluator, orderWholeTree, type PassivePass } from "../optimizer/leveling-order";
import { BuildChangedError } from "../optimizer/pool-evaluator";
import type { Candidate, Evaluator } from "../optimizer/types";
import type { SkillFactsFile } from "../rules/skill-facts";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { nodeCost } from "../tree/rules";
import { checkpointLevels, pointsAtLevel, withSpanSteps } from "./checkpoints";
import {
  type AscendancyLeftNode,
  assembleGuide,
  type Guide,
  type GuideBuild,
  type GuideOrder,
  type GuidePack,
  type GuideRules,
  guideRequests,
  inputIdOf,
  inputRequestOf,
  type OrderNode,
  type SkillText,
} from "./guide";
import {
  chooseStandIn,
  measureCount,
  type SpanSupport,
  type StandInSpan,
  spansToCalculate,
  standInPool,
  supportSocketsAt,
  usableLevel,
} from "./stand-in";

/** Everything `makeGuide` calls, so that it runs with the pool in the app, with a bare engine in a measurement and with fakes. */
export interface GuideDeps {
  graph: TreeGraph;
  /** The build's full tree, as the engine holds it. */
  state: BuildState;
  build: GuideBuild;
  goal: GoalOptions;
  pin: PobPin;
  /** The version of the app and the id of its engine code; the guide names both. */
  appVersion: string;
  engineId: string;
  /** PoB2 ids of nodes the build holds that the state does not (weapon-set nodes, detached nodes). */
  notOrdered?: readonly number[];
  /** The nodes of `notOrdered` the graph knows, as graph indices, in groups (see `WholeOrderInput.held`). */
  held?: readonly (readonly number[])[];
  /** Candidates as differences to `state`. */
  evaluator: Evaluator;
  /** A whole-tree calculation for a candidate the evaluator refuses (the pool's `verifyTree`). */
  verify(state: BuildState, candidate: Candidate): Promise<Stats | null>;
  rules(): Promise<string>;
  skillRules(skill: string): Promise<string>;
  /** The pool's `checkpoints`; only called for a build with assumed gear. */
  checkpoints(
    list: readonly CheckpointRequest[],
    options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void },
  ): Promise<Outcome<CheckpointInfo[]>>;
  /** Left out (tests, measurements): every step uses the main skill. */
  standIn?: StandInDeps;
}

/** What the choice of a stand-in skill asks the engine (the pool in the app): only for a build with assumed gear. */
export interface StandInDeps {
  /** The skills the engine has (`listSkills`). */
  skills(): Promise<SkillInfo[]>;
  /** One build per skill, made from nothing at the level with the build's gear tier and no Support Gems; the pool's `rankSkills`. */
  measure(
    level: number,
    skillIds: readonly string[],
    /** `onMeasure` hears how many of this call's builds are done, after each one. */
    options: { signal?: AbortSignal; onMeasure?: (done: number) => void },
  ): Promise<RankRow[]>;
  /** The skill facts of the game version (skills that need preparation), or null. */
  facts(): Promise<SkillFactsFile | null>;
  /**
   * The Support Gems the engine chooses for one skill made from nothing at the level (gear of the build's tier, the sockets the
   * engine assumes at that level), name and tier only; null when the engine cannot make the build. The pool's `rankSkills`
   * with `supports: true`. Left out: spans carry no Support Gems.
   */
  supports?(level: number, skillId: string, options: { signal?: AbortSignal }): Promise<SpanSupport[] | null>;
}

export interface GuideOptions {
  signal?: AbortSignal;
  /** `level` only in the phase "stand-in": the level whose skills are being tried. */
  onProgress?(p: {
    phase: "order" | "stand-in" | "checkpoints";
    done: number;
    total: number;
    level?: number;
  }): void;
}

export interface GuideOrderFigures {
  evaluations: number;
  refused: number;
  fallbacks: number;
}

/** Like the pool's `Outcome`, with the two ways a run can end without a guide. Never a partial guide. */
export type GuideOutcome =
  | { status: "ok"; guide: Guide; order: GuideOrderFigures }
  | { status: "aborted" }
  | { status: "superseded" }
  | { status: "failed"; message: string };

/** The level the skill's first gem level asks for (`skillRules` text), or null when the text does not say. */
function usableFromOf(text: string): number | null {
  const parsed = JSON.parse(text) as { usableFrom?: unknown; levels?: Array<{ characterLevel?: unknown }> };
  // `usableFrom` is the level the gem starts at (its Tier); an answer without it names the lowest gem level
  if (typeof parsed.usableFrom === "number") return parsed.usableFrom;
  const first = parsed.levels?.[0]?.characterLevel;
  return typeof first === "number" ? first : null;
}

/** The role and the description of a skill (`skillRules` text); a description that is not text counts as none. */
function textOf(text: string): SkillText {
  const parsed = JSON.parse(text) as { role?: unknown; description?: unknown };
  return {
    role: typeof parsed.role === "string" ? parsed.role : "other",
    description:
      typeof parsed.description === "string" && parsed.description !== "" ? parsed.description : null,
  };
}

/** The game version of the header: the campaign file's, else the live target version the rules name. */
function gameVersionOf(campaignVersion: string | null, rules: unknown): string | null {
  if (campaignVersion !== null) return campaignVersion;
  const live = (rules as { gameVersion?: { liveTargetVersion?: unknown } } | null)?.gameVersion
    ?.liveTargetVersion;
  return typeof live === "string" ? live : null;
}

/**
 * The stand-in skills for the steps before the main skill can be used (`chooseStandIn`): measured through `deps.standIn`, with
 * progress and abort. None when the guide has no numbers, the engine's answer is missing or the main skill is usable from level 1.
 * The spans can lie before the first checkpoint: no step is calculated with a stand-in then, but the list still names what to play.
 */
async function standInOf(
  deps: GuideDeps,
  build: GuideBuild,
  options: GuideOptions,
): Promise<{ spans: StandInSpan[]; measured: number }> {
  const none = { spans: [], measured: 0 };
  if (!deps.standIn || build.gearTier === null || build.skill === null) return none;
  const all = await deps.standIn.skills();
  const skillId = build.skill.id;
  const main = all.find((s) => s.id === skillId || s.name === skillId);
  if (!main || usableLevel(main) <= 1) return none;
  const total = measureCount(standInPool(main, all));
  if (total === 0) return none;
  const { signal, onProgress } = options;
  let done = 0;
  onProgress?.({ phase: "stand-in", done, total });
  const source = deps.standIn;
  const spans = await chooseStandIn(
    main,
    all,
    async (level, ids) => {
      if (signal?.aborted) throw new Error("aborted");
      const before = done;
      const tell = (n: number) =>
        onProgress?.({ phase: "stand-in", done: Math.min(before + n, total), total, level });
      tell(0);
      const rows = await source.measure(level, ids, { ...(signal && { signal }), onMeasure: tell });
      done = before + ids.length;
      tell(ids.length);
      return rows;
    },
    await source.facts(),
  );
  return { spans, measured: total };
}

/**
 * The Support Gems of the spans before the main skill that hold no guide step: one calculation each, of the span's skill at its
 * last level (`deps.standIn.supports`), and none for a span the engine gives no socket (it answers an empty list without asking).
 * The calculations run together; the answer does not depend on their order. A span the engine cannot make a build for has no
 * entry and the guide names no Support Gems for it. Undefined when the deps cannot calculate them or there are no spans.
 */
async function spanSupportsOf(
  deps: GuideDeps,
  rules: unknown,
  spans: readonly StandInSpan[],
  checkpoints: readonly { level: number }[],
  options: GuideOptions,
  /** How many builds the choice of the spans measured: the progress goes on from there. */
  before: number,
): Promise<Record<number, SpanSupport[]> | undefined> {
  const source = deps.standIn;
  if (!source?.supports || spans.length === 0) return undefined;
  const ask = source.supports.bind(source);
  const levels = checkpoints.map((c) => c.level);
  const sockets = (level: number) => supportSocketsAt(rules, level);
  const wanted = spansToCalculate(spans, levels, sockets);
  const out: Record<number, SpanSupport[]> = {};
  spans.forEach((s, i) => {
    if (sockets(s.to) === 0) out[i] = [];
  });
  const { signal, onProgress } = options;
  let done = 0;
  const total = before + wanted.length;
  if (wanted.length > 0) onProgress?.({ phase: "stand-in", done: before, total });
  await Promise.all(
    wanted.map(async (i) => {
      const span = spans[i] as StandInSpan;
      if (signal?.aborted) throw new Error("aborted");
      const found = await ask(span.to, span.id, signal ? { signal } : {});
      done++;
      onProgress?.({ phase: "stand-in", done: before + done, total, level: span.to });
      if (found !== null) out[i] = found;
    }),
  );
  return out;
}

/** The bigger nodes (not small, not the start, not an option of a choice) of the named ascendancy that the build does not have. */
export function ascendancyLeftOf(
  graph: TreeGraph,
  state: BuildState,
  ascendancyName: string,
): AscendancyLeftNode[] {
  const own = graph.ascendancies.find((a) => a.name === ascendancyName);
  if (own === undefined) return [];
  return graph.nodes
    .filter(
      (n) =>
        n.ascendancy === own.index &&
        n.kind !== "small" &&
        !n.ascendancyStart &&
        !n.multipleChoiceOption &&
        n.stats.length > 0 &&
        !state.allocated.has(n.index),
    )
    .map((n) => ({ name: n.name, kind: n.kind, stats: [...n.stats] }));
}

/**
 * The passive pass of a build's order: forward in chunks for a build the planner made (assumed gear), backward for a build
 * with its own items. Measured on the eight published best builds (`leveling-order-passes-measure.test.ts`).
 */
export const passOf = (build: Pick<GuideBuild, "gearTier">): PassivePass =>
  build.gearTier !== null ? "forward" : "backward";

/**
 * The whole run that makes a leveling guide: rules, checkpoint levels, the order of the points, the engine's answer per
 * checkpoint (for a build with assumed gear), assembly. No clock here: the caller measures time through `onProgress`.
 */
export async function makeGuide(deps: GuideDeps, options: GuideOptions = {}): Promise<GuideOutcome> {
  const { graph, state, build, signal } = { ...deps, ...options };
  const progress = options.onProgress;
  try {
    const pack = await rulesPack(await deps.rules(), deps.pin);
    const rules = pack.rules as unknown as GuideRules;
    const guidePack: GuidePack = {
      gameVersion: gameVersionOf(pack.campaign?.gameVersion ?? null, pack.rules),
      pobCommit: pack.pob.commit,
      upstreamCommit: pack.pob.baseCommit,
      rulesId: pack.rulesId,
      campaignId: pack.campaignId,
      appVersion: deps.appVersion,
      engineId: deps.engineId,
      ...(pack.dataNote && { dataNote: pack.dataNote }),
      rules,
      campaign: pack.campaign,
    };
    const actCheckpoints = checkpointLevels(rules, pack.campaign, build.level);
    if (signal?.aborted) return { status: "aborted" };

    const evaluator = new FallbackEvaluator(deps.evaluator, state, deps.verify);
    const whole = await orderWholeTree({
      graph,
      state,
      goal: deps.goal,
      evaluator,
      pass: passOf(build),
      ...(deps.notOrdered && { notOrdered: deps.notOrdered }),
      ...(deps.held && { held: deps.held }),
      ...(signal && { signal }),
      onProgress: (done, total) => progress?.({ phase: "order", done, total }),
    });
    if (whole.stopReason === "aborted" || signal?.aborted) return { status: "aborted" };

    const nodeOf = (index: number): OrderNode => {
      const n = graph.nodes[index];
      const attribute = state.attributes.get(index);
      return {
        id: n?.id ?? -1,
        name: n?.name ?? "Unknown node",
        kind: n?.kind ?? "small",
        ...(attribute !== undefined && { attribute }),
        // a node that costs no point (the option of a multiple-choice node) is not counted as one
        ...(n !== undefined && nodeCost(graph, index) === 0 && { free: true as const }),
      };
    };
    const order: GuideOrder = {
      passive: whole.passive.flatMap((s) => s.nodes.map(nodeOf)),
      ascendancy: whole.ascendancy.flatMap((s) => s.nodes.map(nodeOf)),
      notOrdered: whole.notOrdered.map((id) => {
        const index = graph.indexById.get(id);
        return {
          id,
          name: index === undefined ? "Unknown node" : (graph.nodes[index]?.name ?? "Unknown node"),
          kind: index === undefined ? "small" : (graph.nodes[index]?.kind ?? "small"),
        };
      }),
    };

    const skillUsableFrom = build.skill === null ? null : usableFromOf(await deps.skillRules(build.skill.id));
    const { spans: standIn, measured } = await standInOf(deps, build, options);
    if (signal?.aborted) return { status: "aborted" };
    // every skill switch before the main skill has a step of its own
    const checkpoints = withSpanSteps(actCheckpoints, standIn);
    const points = checkpoints.map((c) => pointsAtLevel(rules, pack.campaign, c.level));
    const standInSupports = await spanSupportsOf(deps, rules, standIn, checkpoints, options, measured);
    if (signal?.aborted) return { status: "aborted" };

    let answers: CheckpointInfo[] | null = null;
    const requests = guideRequests({ order, checkpoints, points, build, pack: guidePack, standIn });
    if (build.gearTier !== null) {
      const outcome = await deps.checkpoints(requests, {
        ...(signal && { signal }),
        onProgress: (done, total) => progress?.({ phase: "checkpoints", done, total }),
      });
      if (outcome.status === "superseded") return { status: "superseded" };
      if (signal?.aborted) return { status: "aborted" };
      if (outcome.value.length !== requests.length)
        return {
          status: "failed",
          message: `The engine answered ${outcome.value.length} of ${requests.length} checkpoints.`,
        };
      answers = outcome.value;
    }

    // role and description of the main skill and of the last checkpoint's helper skills, for "How to play"
    let skillTexts: Record<string, SkillText> | undefined;
    if ((build.companions || build.needs) && answers !== null) {
      skillTexts = {};
      const triggerId = [...answers].reverse().find((a) => a.trigger)?.trigger?.id ?? "";
      const ids = [
        ...new Set([
          ...(answers.at(-1)?.companions ?? []).map((c) => c.id),
          build.skill?.id ?? "",
          triggerId,
        ]),
      ]
        .filter((id) => id !== "")
        .sort();
      for (const id of ids) skillTexts[id] = textOf(await deps.skillRules(id));
    }
    const pointsByLevel = Array.from({ length: Math.max(0, build.level) }, (_, i) => {
      const p = pointsAtLevel(rules, pack.campaign, i + 1);
      return { passive: p.passive, ascendancy: p.ascendancy };
    });
    const inputId = await inputIdOf(inputRequestOf({ build, order, points }));
    const guide = assembleGuide({
      pack: guidePack,
      build,
      inputId,
      order,
      checkpoints,
      points,
      pointsByLevel,
      answers,
      skillUsableFrom,
      standIn,
      ...(standInSupports && { standInSupports }),
      ...(skillTexts && { skillTexts }),
      ...(build.gearTier !== null && {
        ascendancyLeft: ascendancyLeftOf(graph, state, build.ascendancyName),
      }),
    });
    return {
      status: "ok",
      guide,
      order: { evaluations: whole.evaluations, refused: evaluator.refused, fallbacks: evaluator.fallbacks },
    };
  } catch (error) {
    if (error instanceof BuildChangedError) return { status: "superseded" };
    if (signal?.aborted) return { status: "aborted" };
    return { status: "failed", message: error instanceof Error ? error.message : String(error) };
  }
}
