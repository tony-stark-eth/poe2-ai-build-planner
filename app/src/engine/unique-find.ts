import { figureNumber } from "./figure";
import type { NewBuildCode, UniqueRanking } from "./pool";
import {
  type GearCheckElement,
  type GearTier,
  UNIQUE_SLOTS,
  type UniqueCandidate,
  type UniqueWear,
  type WearSlot,
} from "./protocol";

/**
 * The job "Unique items": which of PoB2's unique items are worth a closer look for the build on screen (the pre-selection of
 * the ranking), what the build's own fit says with the item worn (the real number), and the verdict. Everything here is pure;
 * the run itself is `unique-session.ts`. The constants of the pre-selection and of the verdict live in this one file.
 */

/** Per place the best this many by the single measurement's damage change (`damageChange` of the ranking) ... */
export const PICK_BY_DAMAGE = 2;
/** ... with at least this ratio (0.02 is two percent). */
export const PICK_MIN_DAMAGE = 0.02;
/** Per place the best this many by the `worn` estimate's survival change, not already chosen ... */
export const PICK_BY_SURVIVAL = 1;
/** ... with at least this ratio. */
export const PICK_MIN_SURVIVAL = 0.05;
/** At most this many candidates are fitted (a fit costs 6 to 7 seconds on a desktop). */
export const PICK_MAX = 12;

/** "better": damage at least this much and survival not below `BETTER_LOSS` ... */
export const BETTER_GAIN = 0.02;
/** ... or survival at least `BETTER_GAIN` and damage not below `-BETTER_DAMAGE_LOSS`. */
export const BETTER_LOSS = -0.05;
export const BETTER_DAMAGE_LOSS = 0.02;
/** "trade": damage at least this much and survival below `BETTER_LOSS`. */
export const TRADE_GAIN = 0.1;

/**
 * "attributes": the item would be "better" or "trade", but the build lacks Strength, Dexterity or Intelligence for it, so the
 * character cannot wear it until the tree gives them.
 */
export type UniqueVerdict = "better" | "trade" | "attributes" | "no";

/**
 * The verdict on a fitted item from its two changes against the build on screen (ratios minus one). `better`: the damage rises
 * by at least two percent and the survival does not fall by more than five, or the survival rises by at least two percent and the
 * damage does not fall by more than two. `trade`: the damage rises by at least ten percent and the survival falls by more than
 * five. Everything else is `no`.
 */
export function uniqueVerdict(damageChange: number, survivalChange: number): UniqueVerdict {
  if (
    (damageChange >= BETTER_GAIN && survivalChange >= BETTER_LOSS) ||
    (survivalChange >= BETTER_GAIN && damageChange >= -BETTER_DAMAGE_LOSS)
  )
    return "better";
  if (damageChange >= TRADE_GAIN && survivalChange < BETTER_LOSS) return "trade";
  return "no";
}

/** A candidate of the ranking that is to be fitted, and the place it is fitted in (a ring goes to Ring 2 when Ring 1 wears one). */
export interface UniquePick {
  candidate: UniqueCandidate;
  slot: WearSlot;
}

const byName = (a: UniqueCandidate, b: UniqueCandidate): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/** The larger of the two numbers a candidate was picked by: its single damage change and its estimated survival change. */
const bestOf = (c: UniqueCandidate): number => Math.max(c.damageChange, c.worn?.survivalChange ?? -Infinity);

/**
 * The candidates to fit, from the ranking of the build's level: per place the best `PICK_BY_DAMAGE` by damage change (at least
 * `PICK_MIN_DAMAGE`) and the best `PICK_BY_SURVIVAL` by the estimated survival change (at least `PICK_MIN_SURVIVAL`, not already
 * chosen); only items whose level requirement is at most the build's level and that the build does not wear in that place
 * (a ring: in neither ring); at most `PICK_MAX`, ordered by the larger of the two numbers, descending, ties by name. A ring
 * is fitted in Ring 1 unless Ring 1 already wears a unique, then in Ring 2.
 */
export function pickUniques(
  ranking: Pick<UniqueRanking, "slots">,
  input: { level: number; worn: readonly UniqueWear[] },
): UniquePick[] {
  const wornName = (slot: WearSlot) => input.worn.find((u) => u.slot === slot)?.name;
  const taken = (c: UniqueCandidate): boolean =>
    c.slot === "Ring 1"
      ? [wornName("Ring 1"), wornName("Ring 2")].includes(c.name)
      : wornName(c.slot) === c.name;
  const target = (c: UniqueCandidate): WearSlot =>
    c.slot === "Ring 1" && wornName("Ring 1") !== undefined ? "Ring 2" : c.slot;
  const picked: UniquePick[] = [];
  for (const slot of UNIQUE_SLOTS) {
    const here = (ranking.slots.find((s) => s.slot === slot)?.candidates ?? []).filter(
      (c) => c.levelRequirement <= input.level && !taken(c),
    );
    const chosen = new Set<UniqueCandidate>();
    for (const c of here
      .filter((x) => x.damageChange >= PICK_MIN_DAMAGE)
      .sort((a, b) => b.damageChange - a.damageChange || byName(a, b))
      .slice(0, PICK_BY_DAMAGE))
      chosen.add(c);
    const survivors = here
      .filter((x) => !chosen.has(x) && (x.worn?.survivalChange ?? -Infinity) >= PICK_MIN_SURVIVAL)
      .sort((a, b) => (b.worn?.survivalChange ?? 0) - (a.worn?.survivalChange ?? 0) || byName(a, b))
      .slice(0, PICK_BY_SURVIVAL);
    for (const c of survivors) chosen.add(c);
    for (const c of chosen) picked.push({ candidate: c, slot: target(c) });
  }
  return picked
    .sort((a, b) => bestOf(b.candidate) - bestOf(a.candidate) || byName(a.candidate, b.candidate))
    .slice(0, PICK_MAX);
}

/** The build's list of unique items with the pick worn in its place (an item already worn there is replaced). */
export function wearWith(worn: readonly UniqueWear[], pick: UniquePick): UniqueWear[] {
  return [
    ...worn.filter((u) => u.slot !== pick.slot).map((u) => ({ slot: u.slot, name: u.name })),
    { slot: pick.slot, name: pick.candidate.name },
  ];
}

/** The numbers a build shows: the damage figure, Life and the total effective hit points. */
export interface UniqueNumbers {
  damage: number;
  life: number | null;
  totalEhp: number;
}

/** What the build on screen shows, the numbers every row is compared with. */
export interface UniqueHeader {
  damage: number;
  totalEhp: number;
}

/** One fitted unique item. Every number is the engine's; the changes are ratios minus one against the build on screen. */
export interface UniqueRow {
  /** The place it was fitted in (a ring may be fitted in Ring 2). */
  slot: WearSlot;
  name: string;
  base: string;
  levelRequirement: number;
  verdict: UniqueVerdict;
  /** The damage figure with the item against the build on screen; null when the fit failed. */
  damageChange: number | null;
  /** The total effective hit points likewise; null when the fit failed. */
  survivalChange: number | null;
  /** The numbers the build shows after wearing the item (equal to what `set_unique` leaves in the header); null when the fit failed. */
  numbers: UniqueNumbers | null;
  /** The three elemental resistances against their caps in that fit. */
  resistances: GearCheckElement[];
  unmetAttributes: Array<{ attribute: "str" | "dex" | "int"; required: number; have: number }>;
  /** The text of each line Path of Building does not calculate: the numbers leave these effects out. */
  notCalculated: string[];
  /** The first skill the item grants, or null; the numbers leave out what it does. */
  grantsSkill: string | null;
  /** The reason the fit failed (verdict "no"). */
  error?: string;
}

/** The result of the job for one build. */
export interface UniqueFindings {
  /** The build's fingerprint (`guideFingerprint`) the findings are for; they are stale when it changes. */
  fingerprint: string;
  level: number;
  tier: GearTier;
  /** What the build showed when the rows were compared with it. */
  header: UniqueHeader;
  /** How many unique items the first stage measured. */
  candidates: number;
  /** How many fits were made (one per pre-selected item). */
  measured: number;
  /** Better first, then trade, then attributes, then no; inside by damage change descending, then name. */
  rows: UniqueRow[];
}

const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** A row that would be shown but asks for attributes the build does not have is "attributes"; every other verdict stays. */
export const verdictWithAttributes = (verdict: UniqueVerdict, unmet: number): UniqueVerdict =>
  verdict !== "no" && unmet > 0 ? "attributes" : verdict;

/** The row of a failed fit: the verdict is "no" and the sentence says why. */
export function failedRow(pick: UniquePick, reason: string): UniqueRow {
  const c = pick.candidate;
  return {
    slot: pick.slot,
    name: c.name,
    base: c.base,
    levelRequirement: c.levelRequirement,
    verdict: "no",
    damageChange: null,
    survivalChange: null,
    numbers: null,
    resistances: [],
    unmetAttributes: [],
    notCalculated: [],
    grantsSkill: null,
    error: sentence(reason),
  };
}

/**
 * The row of a pick from the fit with the item worn (the answer of `checkpoint` with the item among the request's `uniques`),
 * against the numbers the build shows. A fit that gave no numbers, or whose answer does not say the item was worn, is a failed row.
 */
export function rowOf(pick: UniquePick, fit: NewBuildCode, header: UniqueHeader): UniqueRow {
  if (fit.skillDisabled !== null) return failedRow(pick, fit.skillDisabled);
  const stats = fit.stats;
  if (!stats || typeof stats.TotalEHP !== "number")
    return failedRow(pick, "The engine gave no numbers for it");
  const said = fit.uniques?.find((u) => u.slot === pick.slot && u.name === pick.candidate.name);
  if (!said) return failedRow(pick, "The engine did not say whether the item was worn");
  if (!said.worn) return failedRow(pick, "The character level is below the item's requirement");
  const damage = figureNumber(stats);
  const damageChange = damage / header.damage - 1;
  const survivalChange = stats.TotalEHP / header.totalEhp - 1;
  return {
    slot: pick.slot,
    name: said.name,
    base: said.base,
    levelRequirement: said.levelRequirement,
    verdict: verdictWithAttributes(uniqueVerdict(damageChange, survivalChange), said.unmetAttributes.length),
    damageChange,
    survivalChange,
    numbers: { damage, life: stats.Life ?? null, totalEhp: stats.TotalEHP },
    resistances: fit.gearCheck ?? [],
    unmetAttributes: said.unmetAttributes,
    notCalculated: said.notCalculated,
    grantsSkill: said.grantsSkill,
  };
}

const VERDICT_ORDER: Record<UniqueVerdict, number> = { better: 0, trade: 1, attributes: 2, no: 3 };

/** Better first, then trade, then attributes, then no; inside a verdict by damage change descending (a failed row last), then name. */
export function orderRows(rows: readonly UniqueRow[]): UniqueRow[] {
  return [...rows].sort(
    (a, b) =>
      VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] ||
      (b.damageChange ?? -Infinity) - (a.damageChange ?? -Infinity) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}
