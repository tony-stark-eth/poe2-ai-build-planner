import type { RulesData } from "../engine/rules-pack";
import type { CampaignFact, CampaignFile } from "../rules/campaign";
import type { StandInSpan } from "./stand-in";

export type Checkpoint = {
  level: number;
  label: string;
  /** The act whose end this checkpoint is, or the act a build's own level lies in (`actOfLevel`); absent after the campaign. */
  act?: number;
  /** Set at the level where maps start (the first waystone tier of the campaign facts). */
  maps?: MapsStart;
  /** Set on a step the end of a stand-in span made (`withSpanSteps`): the skill switch has a step of its own. */
  standInStep?: true;
  /** On such a step: the act it lies in (the one whose end comes next); absent after the campaign. */
  inAct?: number;
};

/** The waystone tiers of the campaign facts: where maps start and where they end. */
export type MapsStart = {
  firstTier: number;
  firstAreaLevel: number;
  lastTier: number;
  lastAreaLevel: number;
};

/** The label of the checkpoint where maps start. */
export const MAPS_LABEL = "Start of maps";

export type PointsAtLevel = {
  passive: number;
  ascendancy: number;
  /** One sentence for every number that is a planner assumption, and for what is missing. */
  assumed: string[];
};

/**
 * The levels at which the planner assumes an ascendancy step is reached after the first two points, because the campaign
 * facts do not settle them (`ascendancy.steps` is listed as unconfirmed). One place: the end of an act (from the facts) or a level.
 * A step gives `pointsPerStep` points. Each is named as an assumption wherever it counts.
 */
export const ASCENDANCY_STEP_LEVELS: ReadonlyArray<{ act: number; level?: number } | { level: number }> = [
  { act: 3, level: 45 },
  { level: 65 },
  { level: 75 },
];

/**
 * Where the planner assumes the first two ascendancy points come when the campaign facts of a game version do not name the
 * entrance of the first trial (`ascendancy.sekhemasentrance` is `unconfirmed` for 1.0): the end of this act when the facts give
 * the act's levels, else this level (a planner assumption: the levels of 0.5, where the acts and the entrance were given). The
 * assumption is named wherever it counts, and a fact that names the entrance replaces it. An act step of
 * `ASCENDANCY_STEP_LEVELS` falls back to its `level` the same way.
 */
export const ASCENDANCY_FIRST_STEP: { act: number; level: number } = { act: 2, level: 22 };

const factOf = (campaign: CampaignFile | null, id: string): CampaignFact | undefined =>
  campaign?.facts.find((f) => f.id === id);

/** The last area level of each act the facts list, by act number, in order. */
function actEnds(campaign: CampaignFile | null): Array<{ act: number; level: number }> {
  const out: Array<{ act: number; level: number }> = [];
  for (let act = 1; ; act++) {
    const last = factOf(campaign, `acts.act${act}`)?.values.lastAreaLevel;
    if (last === undefined) break;
    out.push({ act, level: last });
  }
  return out;
}

/**
 * The act a character of this level plays in: the first act whose last area level is not below the level (a level between two acts
 * belongs to the next one). Null above the last act the facts list, and without facts: the caller uses the endgame penalty then.
 */
export function actOfLevel(campaign: CampaignFile | null, level: number): number | null {
  return actEnds(campaign).find((e) => e.level >= level)?.act ?? null;
}

/** Where maps start, from the facts' waystone tiers; null when the facts do not give all four numbers. */
export function mapsStart(campaign: CampaignFile | null): MapsStart | null {
  const v = factOf(campaign, "endgame.waystonetier")?.values;
  if (v === undefined) return null;
  const { firstTier, firstAreaLevel, lastTier, lastAreaLevel } = v;
  if (
    firstTier === undefined ||
    firstAreaLevel === undefined ||
    lastTier === undefined ||
    lastAreaLevel === undefined
  )
    return null;
  return { firstTier, firstAreaLevel, lastTier, lastAreaLevel };
}

/**
 * The levels the guide calculates: with campaign facts the end of every act, the level where maps start (when it lies above
 * the last act end), then every full ten above the last act end;
 * without them every full ten. The build's level is always the last one; higher levels are dropped. Sorted, one entry per level
 * (an act end wins over a ten at the same level).
 */
export function checkpointLevels(
  rules: Pick<RulesData, "levels">,
  campaign: CampaignFile | null,
  buildLevel: number,
): Checkpoint[] {
  const top = Math.min(buildLevel, rules.levels.maxLevel);
  const found: Checkpoint[] = [];
  const ends = actEnds(campaign);
  for (const end of ends) found.push({ level: end.level, label: `End of Act ${end.act}`, act: end.act });
  const lastEnd = ends.reduce((m, e) => Math.max(m, e.level), 0);
  // before the tens, so that it keeps its label where it falls on one
  const maps = mapsStart(campaign);
  if (maps !== null && maps.firstAreaLevel > lastEnd)
    found.push({ level: maps.firstAreaLevel, label: MAPS_LABEL, maps });
  for (let level = 10; level <= rules.levels.maxLevel; level += 10) {
    if (level > lastEnd) found.push({ level, label: `Level ${level}` });
  }
  const byLevel = new Map<number, Checkpoint>();
  for (const c of found) if (c.level >= 1 && c.level < top && !byLevel.has(c.level)) byLevel.set(c.level, c);
  const out = [...byLevel.values()].sort((a, b) => a.level - b.level);
  const atTop = found.find((c) => c.level === top);
  // the build's own level inside the campaign is calculated with the penalty of the act it lies in, like every other step
  const act = actOfLevel(campaign, top);
  out.push(atTop ?? { level: top, label: `Level ${top}`, ...(act !== null && { act }) });
  return out;
}

/**
 * Passive and ascendancy points a character has at a level. Passive: one point per level above 1 plus the weapon set points of
 * every quest whose area level the character has reached. Ascendancy: the first two points from the entrance of the first
 * trial, then a step at each of `ASCENDANCY_STEP_LEVELS`, never more than the total the facts name. Without campaign facts
 * the ascendancy points are 0 and the sentence says so; the planner never uses the facts of another game version.
 */
export function pointsAtLevel(rules: RulesData, campaign: CampaignFile | null, level: number): PointsAtLevel {
  const quest = rules.questRewards.entries.reduce(
    (n, e) => (e.areaLevel <= level ? n + e.weaponSetPoints : n),
    0,
  );
  const passive = Math.max(0, (level - 1) * rules.levels.passivePointsPerLevel) + quest;
  const assumed: string[] = [];
  const named = factOf(campaign, "ascendancy.sekhemasentrance")?.values.areaLevel;
  const fallback =
    campaign !== null && named === undefined
      ? (actEnds(campaign).find((e) => e.act === ASCENDANCY_FIRST_STEP.act)?.level ??
        ASCENDANCY_FIRST_STEP.level)
      : undefined;
  const entrance = named ?? fallback;
  if (campaign === null || entrance === undefined) {
    assumed.push(
      campaign === null
        ? "There are no campaign facts for this game version, so ascendancy points are not counted."
        : "The campaign facts do not give the level of the first ascendancy trial, so ascendancy points are not counted.",
    );
    return { passive, ascendancy: 0, assumed };
  }
  const structure = factOf(campaign, "ascendancy.structure")?.values;
  const per = structure?.pointsPerStep ?? 2;
  const total = structure?.total ?? 8;
  let ascendancy = level >= entrance ? per : 0;
  if (named === undefined && ascendancy > 0)
    assumed.push(
      `Ascendancy points 1 and 2 are assumed at level ${entrance} (about the end of Act ${ASCENDANCY_FIRST_STEP.act}): the campaign facts do not give the level of the first ascendancy trial for this game version.`,
    );
  ASCENDANCY_STEP_LEVELS.forEach((step, i) => {
    const at =
      "act" in step ? (actEnds(campaign).find((e) => e.act === step.act)?.level ?? step.level) : step.level;
    if (ascendancy === 0 || at === undefined || level < at || ascendancy >= total) return;
    const first = per * (i + 1) + 1;
    ascendancy = Math.min(total, ascendancy + per);
    assumed.push(
      `Ascendancy points ${first} and ${first + per - 1} are assumed at level ${at}` +
        ("act" in step ? ` (end of Act ${step.act})` : "") +
        ": the facts list the steps after the first trial as unconfirmed.",
    );
  });
  return { passive, ascendancy, assumed };
}

/** The heading of the step that ends a stand-in span: the levels the step covers and the skill played in them. */
export function spanStepLabel(from: number, to: number, skillName: string): string {
  return from >= to ? `Level ${to}: ${skillName}` : `Levels ${from} to ${to}: ${skillName}`;
}

/**
 * The checkpoints with a step at the end of every stand-in span, so that every skill switch has a step. A span that ends at a
 * level that already is a step (the end of an act) keeps that step as it is; a span that reaches the build's level (the last
 * step) gets none. The step covers the levels after the step before it, but not below the span's first level. Sorted by level.
 */
export function withSpanSteps(
  checkpoints: readonly Checkpoint[],
  spans: readonly Pick<StandInSpan, "from" | "to" | "name">[],
): Checkpoint[] {
  const top = checkpoints.at(-1)?.level ?? 0;
  const levels = new Set(checkpoints.map((c) => c.level));
  const added: Checkpoint[] = [];
  for (const span of spans) {
    if (span.to >= top || levels.has(span.to) || span.to < 1) continue;
    levels.add(span.to);
    added.push({ level: span.to, label: "", standInStep: true });
  }
  const all = [...checkpoints, ...added].sort((a, b) => a.level - b.level);
  return all.map((c, i) => {
    if (!c.standInStep) return c;
    const span = spans.find((x) => x.to === c.level) as Pick<StandInSpan, "from" | "to" | "name">;
    const from = Math.max(span.from, (all[i - 1]?.level ?? 0) + 1);
    const act = all.slice(i + 1).find((x) => x.act !== undefined)?.act;
    return { ...c, label: spanStepLabel(from, c.level, span.name), ...(act !== undefined && { inAct: act }) };
  });
}
