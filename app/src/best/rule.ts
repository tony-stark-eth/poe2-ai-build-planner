// The fixed rule "best build for a class": the pure parts. It only orders and filters numbers the engine gave; the runner
// (`run.ts`) drives the engine with them. Nothing here reads the clock, random numbers or the device's locale, so the same
// rows give the same answer on every run and every device.

import { figureNumber } from "../engine/figure";
import { type SkillInfo, WEAR_SLOTS } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import { OPTIMISE_BUDGET, type RunBudget } from "../optimizer/budget";
import type { SkillFactsFile } from "../rules/skill-facts";

/** Counts every answer of the rule names, so that a change of the rule is visible in the key results are kept under. */
// 8: the assumed gear now carries resistance runes in its armour sockets, so every figure of a made build changed.
// 10: a skill whose fact says it needs another skill (Raging Spirits needs a Fire Spell) is no longer set aside: the planner chooses that skill.
// 11: five more skills are set aside by a fact (Incinerate, Bloodhound's Mark, Magnetic Salvo, Walking Calamity, Hexblast).
// 12: the result carries a second version, the winner wearing unique items (`withUniques`); the plain part is unchanged.
// 13: no search of the rule can end by a clock (six hours instead of ten minutes), so a slow device gives the same result; the
//     version with unique items falls back to the last valid state, and it names what was tried (`trail`).
// 14: the trigger skill gets Support Gems of its own.
// 15: the filling spends every free point, the fit counts the resistance penalty of the level's act, and a result carries
//     the stand-in measurements of its winner (`standIn`).
// 16: each Support Gem and gear stat carries the number it adds (`adds`), measured with the others in place.
// 17: a ring is measured against Ring 2 when Ring 1 holds a unique item (the place the fit puts it in).
// 18: no change of the rule; raised at the freeze of 6 December so that the published builds are calculated again with
//     exactly the code version 0.1.0 ships (the key does not know the app's code).
// 19: the filling of free points tries again only the takes that can still beat the best, with 800 trees instead of 200, so a
//     search spends every point (a level-100 Witch had 19 passive and 6 ascendancy points left free).
// 20: the game version 1.0.0 (other tree, skills and gear); a skill that PoB2 allows only with a weapon in each hand (Gladiator's
//     Prowess) gets two one-handed weapons of its type and can be used.
export const BEST_RULE_VERSION = 20;
/** The character level the build is made for. */
export const BEST_BUILD_LEVEL = 90;
/** How many candidates are tried with a small budget. */
export const PRESELECT_COUNT = 12;
/** How many of them go on to the final round. */
export const FINAL_COUNT = 3;
/**
 * The final round only considers builds whose effective hit points are at least this share of the round's median. The
 * median, not the highest: one very sturdy build must not push out a field of normal ones (first real run, Mercenary:
 * a build with six times the damage and 7,100 hit points lost to one with 11,000).
 */
export const EHP_FLOOR = 0.75;
/**
 * The safety clock of every search of the rule: six hours, so long that it never decides on any device. The ten minutes of the
 * Optimise button would end a search of the rule early on a slow runner or a phone and make the result depend on the speed.
 */
export const RULE_SAFETY_MS = 6 * 3_600_000;
/** The budget of the final round and of every search of the stage: the counts of the Optimise button, a clock that never decides. */
export const RULE_BUDGET: RunBudget = { ...OPTIMISE_BUDGET, safetyMs: RULE_SAFETY_MS };
/** A search of the rule that ended by its clock anyway: the run (or the stage) fails, nothing is kept. */
export const CLOCK_STOP_SENTENCE =
  "A search ended by its safety clock, so its result would depend on the speed of this device. Nothing was kept.";

/** The small budget of the pre-selection: no second search and no fallback. */
export const PRESELECT_BUDGET: RunBudget = {
  evaluations: 300,
  priorNodes: 150,
  fallbackEvaluations: 0,
  secondEvaluations: 0,
  cleanupEvaluations: 100,
  safetyMs: RULE_SAFETY_MS,
};
/** Parts of a skill's description (read at run time) that name a condition. Lower case. */
export const PREPARATION_MARKS: readonly string[] = [
  "can only",
  "requires",
  "detonate",
  "primed for",
  "cull",
];

/**
 * The `skillUse.needs` codes that keep a skill from being used at all without something (a corpse, a condition, charges,
 * a combo, rage). Every other code means the skill gains from something, while PoB2's figure is the plain use: such a skill
 * is a candidate and carries the codes as `gains` (measured 30 Nov, `docs/plan/M6-sieger-pruefung.md`).
 */
export const GATE_NEEDS: readonly string[] = [
  "corpse",
  "usage condition",
  "requires charges",
  "combo",
  "consumes rage",
];

/** The constants of the rule, for the result. */
export const BEST_CONSTANTS = {
  ruleVersion: BEST_RULE_VERSION,
  level: BEST_BUILD_LEVEL,
  preselect: PRESELECT_COUNT,
  final: FINAL_COUNT,
  ehpFloor: EHP_FLOOR,
  preselectBudget: PRESELECT_BUDGET,
  finalBudget: RULE_BUDGET,
  marks: PREPARATION_MARKS,
  gateNeeds: GATE_NEEDS,
} as const;

/** Why a skill is not a candidate: a code for programs and a sentence for the player. */
export type ReasonCode = "class" | "preparation" | "single-target" | "minions";

export interface SetAside {
  id: string;
  name: string;
  code: ReasonCode;
  /** In words, for the player. */
  reason: string;
  /** The comparison figure the skill had on paper. */
  figure: number;
}

export interface Candidate {
  id: string;
  name: string;
  /** The figure candidates are ordered by: all minions for a per-minion row, else the damage figure. */
  figure: number;
  /** The row's own kind of figure. */
  damageKind: string | null;
  /** The ratio of all minions to one minion at the empty tree for a per-minion skill; null otherwise. */
  minionRatio: number | null;
  /** The row's `needs` codes that are not gates (the skill gains from them), in the row's order; mostly empty. */
  gains: string[];
}

export interface Candidates {
  candidates: Candidate[];
  setAside: SetAside[];
  /** Rows without a damage figure and rows of role movement or trigger: not candidates, not listed. */
  skipped: number;
}

const isMinion = (r: RankRow): boolean =>
  r.role === "minion" || r.damageKind === "per minion" || r.minionLimit !== null;

/** The figure a row is compared by: all minions for a per-minion row that has it, else the damage figure. */
export const comparisonFigure = (r: RankRow): number =>
  r.damageKind === "per minion" && r.allMinions !== null ? r.allMinions : r.figure;

/** Plain code-point order: the same on every device (no locale). */
export const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The attributes a gem requires most; a list from an older cache has the one `attribute` only. */
export const gemAttributes = (s: SkillInfo): readonly string[] =>
  Array.isArray(s.attributes) ? s.attributes : s.attribute ? [s.attribute] : [];

const GAINS_WORDS: Readonly<Record<string, string>> = {
  "consumes charges": "charges",
  "consumes freeze": "a frozen enemy",
  "consumes ignite": "an ignited enemy",
  "consumes shock": "a shocked enemy",
  "consumes bleeding": "a bleeding enemy",
  "consumes poison": "a poisoned enemy",
  "consumes parried": "a parried enemy",
  "consumes dazed": "a dazed enemy",
  "consumes instillment": "an elemental infusion",
  "consumes broken armour": "broken armour",
  channel: "channelling",
  stages: "stages built up",
  "detonates after time": "a delayed explosion",
  detonator: "something to detonate",
  shield: "a shield",
};

/** The hint that goes with a candidate's figure, in plain words; no sentence for an empty list. Pure, no locale. */
export function gainsSentence(gains: readonly string[] | undefined): string {
  if (!gains || gains.length === 0) return "";
  const words = gains.map((g) => GAINS_WORDS[g] ?? g);
  return `The figure is the plain use; the skill gains from: ${words.join(", ")}.`;
}

const REASON_TEXT: Record<ReasonCode, string> = {
  class: "does not fit the class: the attributes it asks for most are not the class's main attributes",
  preparation: "needs preparation: its figure assumes something that has to happen first",
  "single-target": "hits one enemy at a time, so as a main skill it does not clear groups",
  minions: "minions cannot be compared yet: there is no figure for all of them",
};

/**
 * Which rows are candidates, and a reason in words for every other row the player may wonder about. `mains` are the class's
 * main attributes (empty: all fit). `facts` are the hand-written skills that need preparation the data does not say.
 */
export function pickCandidates(
  rows: readonly RankRow[],
  skills: ReadonlyMap<string, SkillInfo>,
  mains: ReadonlySet<string>,
  facts: SkillFactsFile | null,
): Candidates {
  const factNames = new Set((facts?.facts ?? []).filter((f) => !f.needs).map((f) => f.skill));
  // a skill whose fact says it needs another skill is not set aside: the planner chooses that skill and puts it into the build
  const carried = new Set((facts?.facts ?? []).filter((f) => f.needs).map((f) => f.skill));
  const candidates: Candidate[] = [];
  const setAside: SetAside[] = [];
  let skipped = 0;
  for (const r of rows) {
    const hasFigure = comparisonFigure(r) > 0 || r.figure > 0;
    if (r.error !== undefined || !hasFigure || r.role === "movement" || r.role === "trigger") {
      skipped++;
      continue;
    }
    const skill = skills.get(r.id);
    const figure = comparisonFigure(r);
    const aside = (code: ReasonCode): void => {
      setAside.push({ id: r.id, name: r.name, code, reason: REASON_TEXT[code], figure });
    };
    const attributes = skill ? gemAttributes(skill) : [];
    if (mains.size > 0 && attributes.length > 0 && !attributes.every((a) => mains.has(a))) {
      aside("class");
      continue;
    }
    const text = (r.description ?? "").toLowerCase();
    const warcry = r.needs.includes("warcry") || (skill?.tags ?? []).includes("warcry");
    if (
      !carried.has(r.name) &&
      (r.needs.some((n) => GATE_NEEDS.includes(n)) ||
        warcry ||
        PREPARATION_MARKS.some((m) => text.includes(m)) ||
        factNames.has(r.name))
    ) {
      aside("preparation");
      continue;
    }
    if (r.reach.length === 0 && !isMinion(r)) {
      aside("single-target");
      continue;
    }
    if (r.damageKind === "per minion" && r.allMinions === null) {
      aside("minions");
      continue;
    }
    candidates.push({
      id: r.id,
      name: r.name,
      figure,
      damageKind: r.damageKind,
      minionRatio:
        r.damageKind === "per minion" && r.allMinions !== null && r.figure > 0
          ? r.allMinions / r.figure
          : null,
      gains: r.needs.filter((n) => !GATE_NEEDS.includes(n)),
    });
  }
  const order = (a: { figure: number; name: string }, b: { figure: number; name: string }): number =>
    b.figure - a.figure || byName(a.name, b.name);
  candidates.sort(order);
  setAside.sort(order);
  return { candidates, setAside, skipped };
}

/** What one build of the pre-selection or the final round came to. Every number is the engine's. */
export interface Measure {
  /** The damage figure (the larger of TotalDPS and CombinedDPS). */
  figure: number;
  /** The comparison figure: the damage figure, scaled to all minions for a per-minion skill. */
  compare: number;
  damageKind: string | null;
  ehp: number | null;
  /** The damage figure the header of the app shows for the build (the same as `figure`). */
  totalDps?: number | null;
}

export interface PreRow extends Measure {
  id: string;
  name: string;
  /** Position among the candidates (the tie-break). */
  order: number;
  /** What the skill gains from (see `Candidate.gains`); absent in a result stored by an older version. */
  gains?: string[];
  error?: string;
}

export interface FinalRow extends Measure {
  id: string;
  name: string;
  ascendancy: string;
  /** Position of the skill among the candidates, then of the ascendancy in the class's list (the tie-break). */
  order: number;
  ascendancyOrder: number;
  /** What the skill gains from (see `Candidate.gains`); absent in a result stored by an older version. */
  gains?: string[];
  /** The build's code (Path of Building's export), so that the build can be made again. */
  code: string | null;
  error?: string;
}

/** The skills that go on to the final round: the best figures of the pre-selection (ties: the earlier candidate). */
export function finalists(rows: readonly PreRow[], count = FINAL_COUNT): PreRow[] {
  return rows
    .filter((r) => r.error === undefined && r.compare > 0)
    .sort((a, b) => b.compare - a.compare || a.order - b.order)
    .slice(0, count);
}

/**
 * The least effective hit points a build of the round may have: `floor` of the median of the round (the lower middle value for
 * an even count; every build that gave a figure counts, also one that loses). Null when no build gave a figure.
 */
export function ehpThreshold(rows: readonly FinalRow[], floor = EHP_FLOOR): number | null {
  const ok = rows.filter((r) => r.error === undefined && r.compare > 0);
  if (ok.length === 0) return null;
  const sorted = ok.map((r) => r.ehp ?? 0).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  return floor * median;
}

/**
 * The winner of the final round: the highest comparison figure among the builds whose effective hit points are at least
 * `EHP_FLOOR` of the median of the round (`ehpThreshold`). Ties: the earlier candidate, then the earlier ascendancy.
 */
export function choose(rows: readonly FinalRow[], floor = EHP_FLOOR): FinalRow | null {
  const threshold = ehpThreshold(rows, floor);
  if (threshold === null) return null;
  const ok = rows.filter((r) => r.error === undefined && r.compare > 0);
  const held = ok.filter((r) => (r.ehp ?? 0) >= threshold);
  return (
    [...held].sort(
      (a, b) => b.compare - a.compare || a.order - b.order || a.ascendancyOrder - b.ascendancyOrder,
    )[0] ?? null
  );
}

/** The leader of rows so far by the same rule, for the progress panel. */
export const leader = (rows: readonly FinalRow[]): FinalRow | null => choose(rows);

/** The figure of a build's stats as the engine defines it: the larger of TotalDPS and CombinedDPS. */
export const figureOfStats = figureNumber;

/** The second version of the best build wears at most this many unique items. */
export const UNIQUES_MAX = 3;
/** How many items are tried in all (one that does not hold is taken off again and never tried twice); ends the stage for sure. */
export const UNIQUES_ATTEMPTS = 6;

/** The sentence when no unique item makes the winner better. */
export const NO_UNIQUE_BETTER = "No unique item beats the assumed gear for this build.";

/** The part of a row of the unique-item job the rule looks at. */
export interface UniqueChoice {
  slot: string;
  name: string;
  verdict: string;
  damageChange: number | null;
}

/** The name an item is remembered by in the sets of used places and tried items. */
export const uniqueId = (slot: string, name: string): string => `${slot}|${name}`;

const slotOrder = (slot: string): number => {
  const i = (WEAR_SLOTS as readonly string[]).indexOf(slot);
  return i < 0 ? WEAR_SLOTS.length : i;
};

/**
 * The next item to wear, from the rows of the job: among the rows with verdict `better` the largest damage gain, and only when
 * there is none among the rows with verdict `attributes`. A row counts only with a damage gain above zero, not in a place
 * already used, and not among `tried` (items that were taken off again). Ties: the engine's order, the place and then the name.
 * Null when no row is left.
 */
export function nextUnique<T extends UniqueChoice>(
  rows: readonly T[],
  usedSlots: ReadonlySet<string>,
  tried: ReadonlySet<string>,
): T | null {
  for (const verdict of ["better", "attributes"]) {
    const left = rows.filter(
      (r) =>
        r.verdict === verdict &&
        r.damageChange !== null &&
        r.damageChange > 0 &&
        !usedSlots.has(r.slot) &&
        !tried.has(uniqueId(r.slot, r.name)),
    );
    const best = [...left].sort(
      (a, b) =>
        (b.damageChange as number) - (a.damageChange as number) ||
        slotOrder(a.slot) - slotOrder(b.slot) ||
        byName(a.name, b.name),
    )[0];
    if (best) return best;
  }
  return null;
}

/** The numbers of the finished second version, for its check. */
export interface UniquesCheck {
  compare: number;
  ehp: number | null;
  /** The comparison figure of the version without unique items. */
  plainCompare: number;
  /** `ehpThreshold` of the final round. */
  threshold: number | null;
  /** How much Strength, Dexterity and Intelligence the build still lacks (the sum). */
  missing: number;
}

/** Why the second version is not valid, or null when it is: every requirement met, the survival floor held, the figure above the plain version. */
export function uniquesInvalid(c: UniquesCheck): string | null {
  if (c.missing > 0) return "The build with unique items still lacks attributes for its items.";
  if (c.threshold !== null && (c.ehp ?? 0) < c.threshold)
    return "The build with unique items has too little survival.";
  if (!(c.compare > c.plainCompare)) return NO_UNIQUE_BETTER;
  return null;
}
