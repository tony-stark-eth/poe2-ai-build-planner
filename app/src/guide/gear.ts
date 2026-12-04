import type {
  GearCheckElement,
  GearFacts,
  GearModWhy,
  GearPlanMod,
  GearPlanPiece,
  GearRequirements,
  GearTier,
  MaxHit,
  SlotUpgrade,
  WornUnique,
} from "../engine/protocol";
import { formatWholeNumber } from "./blocks";

/** The assumed gear of the guide's last step: what the numbers of the guide were calculated with. */
export type GuideGear = {
  tier: GearTier;
  /** Per slot the base and the mods in the engine's order of choice. */
  pieces: GearPlanPiece[];
  /** The three elemental resistances against their caps. */
  check: GearCheckElement[];
  /** The facts of the tier (most prefixes and suffixes, the roll); null in a guide made before they were sent. */
  facts: GearFacts | null;
  /** The unique items the build wears as the last step's answer names them; absent when it wears none (the bytes stay as before). */
  uniques?: WornUnique[];
};

/** The most priority lines the block shows. */
export const PRIORITY_MAX = 6;
/** Of those, the most that are chosen by damage (the rest by hit points). */
const PRIORITY_BY_DAMAGE = 4;

/** The gear of an answer as the guide keeps it; null when the answer has no plan (an older build, a build without gear). */
export function gearOf(
  answer: {
    gearTier: GearTier | null;
    gearPlan?: GearPlanPiece[];
    gearCheck?: GearCheckElement[];
    gearFacts?: GearFacts | null;
    uniques?: WornUnique[];
  } | null,
): GuideGear | null {
  if (answer === null || answer.gearTier === null) return null;
  const pieces = answer.gearPlan ?? [];
  if (pieces.length === 0) return null;
  const uniques = answer.uniques ?? [];
  return {
    tier: answer.gearTier,
    pieces,
    check: answer.gearCheck ?? [],
    facts: answer.gearFacts ?? null,
    ...(uniques.length > 0 && { uniques }),
  };
}

/** The unique item a piece of the plan is: the engine marks the piece (`unique`) and the answer names it. */
export function uniqueOfPiece(gear: GuideGear, piece: GearPlanPiece): WornUnique | undefined {
  if (piece.unique !== true) return undefined;
  return gear.uniques?.find((u) => u.slot === piece.slot && u.worn);
}

/** What a piece is called: the unique's name where the build wears one, else the base. */
export function pieceName(gear: GuideGear, piece: GearPlanPiece): string {
  return uniqueOfPiece(gear, piece)?.name ?? piece.base;
}

/** The place an item is worn from, as one sentence part: "level 40" is its requirement. */
function fromLevel(u: WornUnique): string {
  return `level ${u.levelRequirement}`;
}

/**
 * The lines about the unique items of the gear plan, for the "Per slot" list: one entry per unique item of the answer, with
 * the lines that belong under its slot. A piece that wears it carries them under its name; an item the level is still below
 * is named at its slot too, because the guide assumes the rare piece there.
 */
export function uniqueSlotLines(gear: GuideGear, slot: string): string[] {
  const out: string[] = [];
  for (const u of gear.uniques ?? []) {
    if (u.slot !== slot) continue;
    out.push(
      u.worn
        ? `A unique item you chose. It can be worn from ${fromLevel(u)}; the steps before that level assume the rare piece.`
        : `You chose ${u.name}, a unique item. It can be worn from ${fromLevel(u)}; until then, and in this guide's last step, the rare piece is assumed.`,
    );
    if (u.worn) {
      for (const line of u.notCalculated) out.push(`Not in the numbers: ${line}`);
      if (u.grantsSkill !== null) out.push(`Grants the skill ${u.grantsSkill}`);
    }
  }
  return out;
}

/** A gain (ratio minus one) as a whole percentage, as in "about 7 %". */
function percent(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

/** The same stat on another piece or at another roll: the text with its numbers taken out. */
const statKey = (text: string): string => text.replace(/\d+(\.\d+)?/g, "#");

type Gain = { text: string; damage: number; ehp: number; ids: Set<string> };

/** The marker a priority gets when no piece of the plan carries the stat. */
export const NOT_ON_GEAR = " (not on the assumed gear: an upgrade beyond these numbers)";

/**
 * What every stat brings, best over all slots: the engine's measurement of each group alone on each piece (`ranking`, which
 * differs per piece because the bases carry different groups) and the worth of each chosen mod. The same stat on several
 * pieces counts once, at its best figure.
 */
function gainsOf(gear: GuideGear): Gain[] {
  const best = new Map<string, Gain>();
  const add = (text: string, id: string, damage: number | null, ehp: number | null) => {
    const key = statKey(text);
    const now = best.get(key);
    const d = damage ?? 0;
    const e = ehp ?? 0;
    if (now === undefined) best.set(key, { text, damage: d, ehp: e, ids: new Set([id]) });
    else {
      now.ids.add(id);
      // the text follows the larger gain, so that the roll shown is the one that was measured
      if (d + e > now.damage + now.ehp) now.text = text;
      now.damage = Math.max(now.damage, d);
      now.ehp = Math.max(now.ehp, e);
    }
  };
  for (const piece of gear.pieces) {
    for (const r of piece.ranking ?? []) add(r.text, r.id, r.damage, r.ehp);
    for (const m of piece.mods) add(m.text, m.id, m.damage, m.ehp);
  }
  return [...best.values()];
}

/**
 * The stats that bring most over the whole gear, at most `PRIORITY_MAX` lines: up to four by damage, then by effective hit
 * points. Each line says what the engine measured for the stat, rounded to whole percent.
 */
export function gearPriorities(
  gear: GuideGear,
  max = PRIORITY_MAX,
  maxByDamage = PRIORITY_BY_DAMAGE,
): string[] {
  const gains = gainsOf(gear);
  // A stat is on the gear when a piece carries a mod with its id or with the same text apart from the numbers (the key the
  // gains are merged by). A unique piece lists no mods, so with one worn nothing can be said and nothing is marked.
  const mods = gear.pieces.flatMap((p) => p.mods);
  const carriedIds = new Set(mods.map((m) => m.id));
  const carriedKeys = new Set(mods.map((m) => statKey(m.text)));
  const markable = !gear.pieces.some((p) => p.unique === true);
  const carried = (g: Gain) =>
    !markable || carriedKeys.has(statKey(g.text)) || [...g.ids].some((id) => carriedIds.has(id));
  const note = (g: Gain) => (carried(g) ? "" : NOT_ON_GEAR);
  const byDamage = gains
    .filter((g) => Math.round(g.damage * 100) > 0)
    .sort((a, b) => b.damage - a.damage || (a.text < b.text ? -1 : 1))
    .slice(0, maxByDamage);
  const taken = new Set(byDamage);
  const byHitPoints = gains
    .filter((g) => Math.round(g.ehp * 100) > 0 && !taken.has(g))
    .sort((a, b) => b.ehp - a.ehp || (a.text < b.text ? -1 : 1))
    .slice(0, max - byDamage.length);
  return [
    ...byDamage.map((g) => `${g.text} \u2014 about ${percent(g.damage)} more damage${note(g)}`),
    ...byHitPoints.map((g) => `${g.text} \u2014 about ${percent(g.ehp)} more effective hit points${note(g)}`),
  ].filter((line) => !line.includes("about 0 %"));
}

const WHY: Record<GearModWhy, string> = {
  resistance: "resistance",
  damage: "damage",
  defence: "hit points",
  template: "",
};

/** How good a stat is among its kind: "tier 1 of 5, item level 81"; empty for a mod an older guide holds without the figures. */
export function tierText(m: GearPlanMod): string {
  const parts: string[] = [];
  if (typeof m.tier === "number" && typeof m.tiers === "number") parts.push(`tier ${m.tier} of ${m.tiers}`);
  if (typeof m.itemLevel === "number") parts.push(`item level ${m.itemLevel}`);
  return parts.join(", ");
}

/** The reasons and the tier of a stat in brackets: "(damage, tier 1 of 5, item level 81)". */
function modLine(m: GearPlanMod, withWhy: boolean): string {
  const inside = [withWhy ? WHY[m.why] : "", tierText(m)].filter((x) => x !== "").join(", ");
  return inside === "" ? m.text : `${m.text} (${inside})`;
}

/** What to look for on a piece (the mods the engine chose by measurement, with the reason and the tier) and what is only assumed (the template's). */
export function gearSlotLines(piece: GearPlanPiece): { lookFor: string[]; alsoAssumed: string[] } {
  return {
    lookFor: piece.mods.filter((m) => m.why !== "template").map((m) => modLine(m, true)),
    alsoAssumed: piece.mods.filter((m) => m.why === "template").map((m) => modLine(m, false)),
  };
}

/**
 * The sockets of a piece and what sits in them: "Sockets: 2 \u00d7 Rune Name (+18% to Cold Resistance each)"; equal runes
 * count together, empty sockets are named ("Sockets: 1 \u00d7 Rune Name (+14% to Fire Resistance), 1 empty"). Empty when the piece has
 * no sockets or the plan is from before sockets were assumed.
 */
export function runeLine(piece: GearPlanPiece): string {
  const sockets = piece.sockets ?? 0;
  if (sockets <= 0) return "";
  const groups = new Map<string, { text: string; count: number }>();
  for (const rune of piece.runes ?? []) {
    const group = groups.get(rune.name);
    if (group === undefined) groups.set(rune.name, { text: rune.text, count: 1 });
    else group.count += 1;
  }
  const parts = [...groups.entries()].map(
    ([name, g]) => `${g.count} \u00d7 ${name} (${g.text}${g.count > 1 ? " each" : ""})`,
  );
  const empty = sockets - (piece.runes?.length ?? 0);
  if (empty > 0) parts.push(`${empty} empty`);
  return `Sockets: ${parts.join(", ")}`;
}

/** What the base asks for: "Requires level 58, 121 Intelligence"; empty when the engine gave none. */
export function requirementLine(requires: GearRequirements | undefined): string {
  if (requires === undefined) return "";
  const parts: string[] = [];
  if (typeof requires.level === "number" && requires.level > 0) parts.push(`level ${requires.level}`);
  for (const [key, name] of [
    ["str", "Strength"],
    ["dex", "Dexterity"],
    ["int", "Intelligence"],
  ] as const) {
    const v = requires[key];
    if (typeof v === "number" && v > 0) parts.push(`${v} ${name}`);
  }
  return parts.length === 0 ? "" : `Requires ${parts.join(", ")}`;
}

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** One short line per element: "Fire: 102%, the cap of 77% is reached" or "Cold: 63%, under the cap of 75%". */
export function gearCheckLines(gear: GuideGear): string[] {
  return gear.check.map(
    (e) =>
      `${capital(e.element)}: ${e.resist}%, ${e.atCap ? `the cap of ${e.cap}% is reached` : `under the cap of ${e.cap}%`}`,
  );
}

/** One sentence for every element that stands under its cap. */
export function gearCheckSentences(gear: GuideGear): string[] {
  return gear.check
    .filter((e) => !e.atCap)
    .map((e) => {
      const gap = Math.round((e.cap - e.resist) * 10) / 10;
      return `${capital(e.element)} is ${gap}% under its cap: look for ${e.element} resistance on the next piece you replace.`;
    });
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function words(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function tiersBelow(n: number): string {
  if (n <= 0) return "at the best your level allows";
  return `${n === 1 ? "one tier" : `${words(n)} tiers`} below the best your level allows`;
}

function rollWords(roll: number): string {
  if (roll < 0.4) return "low rolls";
  if (roll < 0.65) return "average rolls";
  return "high rolls";
}

/**
 * One plain sentence about what a gear tier assumes, built from the engine's facts (no constants of its own). Facts saved
 * before the tiers were measured carry no `below`: then only the counts and the roll are named.
 */
export function tierSentence(tier: GearTier | null, facts: GearFacts): string {
  const name = tier === null ? "" : `${capital(tier)}: `;
  const stats = facts.prefixes + facts.suffixes;
  const roll = rollWords(facts.roll);
  if (facts.below === undefined) {
    return `${name}up to ${facts.prefixes} prefixes and ${facts.suffixes} suffixes per piece, ${roll}.`;
  }
  const picked = facts.belowPicked ?? facts.below;
  const spread =
    picked < facts.below && (facts.picks ?? 0) > 0
      ? `the ${words(facts.picks ?? 0)} that help your build most ${tiersBelow(picked)}, the others ${tiersBelow(facts.below).replace(" the best your level allows", "")}`
      : `each ${tiersBelow(facts.below)}`;
  const ladder = tier === "strong" ? " This is what characters at the top of the ladder wear." : "";
  return `${name}${words(stats)} stats per piece, ${spread}, ${roll}.${ladder}`;
}

/** What a tier of a stat means, then the sentence of the gear tier built from its facts. */
export function tierMeaning(facts: GearFacts | null, tier: GearTier | null = null): string {
  const base =
    "Tier 1 is the best a stat can be on that piece. The item level is the lowest level an item needs to carry the stat.";
  if (facts === null) return base;
  return `${tierSentence(tier, facts)} ${base}`;
}

/** The most priority lines a step shows, and of those the most chosen by damage. */
export const STEP_PRIORITY_MAX = 4;
const STEP_PRIORITY_BY_DAMAGE = 3;

/** What a step says about gear: the stats that bring most at its level, the slots to upgrade first and the weapon bases its numbers assume. */
export type StepGear = { lookFor: string[]; weapons: string[]; upgrade?: string; uniques?: string[] };

/** The slots in the order that breaks ties between equal gains: weapon, off-hand, helmet, body armour, gloves, boots, belt, amulet, rings. */
const UPGRADE_SLOT_ORDER = [
  "Weapon 1",
  "Weapon 2",
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Belt",
  "Amulet",
  "Ring 1",
  "Ring 2",
];

/** What a slot is called for a player. */
const UPGRADE_SLOT_NAME: Record<string, string> = {
  "Weapon 1": "Weapon",
  "Weapon 2": "Off-hand",
};

/** How many slots the line names by damage; after them one slot that only brings hit points. */
export const UPGRADE_BY_DAMAGE = 3;

const slotRank = (slot: string): number => {
  const i = UPGRADE_SLOT_ORDER.indexOf(slot);
  return i < 0 ? UPGRADE_SLOT_ORDER.length : i;
};

/** A fraction as a whole percent, the one rounding every reason uses (`Math.round(ratio * 100)`). */
export function wholePercent(ratio: number): number {
  return Math.round(ratio * 100);
}

/**
 * "about 18 %" for a gain that rounds to 1 % or more, "under 1 %" for a small one above 0; undefined for 0 or less (the callers
 * say what that means for them).
 */
export function aboutPercent(ratio: number): string | undefined {
  if (!(ratio > 0)) return undefined;
  const whole = wholePercent(ratio);
  return whole >= 1 ? `about ${whole} %` : "under 1 %";
}

/**
 * "about 11 % less damage" for a measured gain below 0 that rounds to 1 % or more; undefined for a smaller loss and for 0
 * or more (the gain's own wording applies, "almost nothing now" for a loss under 1 %). The loss is how far the figure with the gem lies under the figure without it.
 */
export function aboutLoss(ratio: number): string | undefined {
  if (!(ratio < 0)) return undefined;
  const whole = wholePercent(-ratio);
  return whole >= 1 ? `about ${whole} % less damage` : undefined;
}

/**
 * The line "Upgrade first: Body Armour (about 12 % more damage), Gloves (about 8 %), Boots (about 5 % more effective hit
 * points)" from the engine's measured gain of each slot one gear tier higher: the three slots with the largest damage gain
 * (ties by the fixed slot order), then the slot with the largest hit point gain among those whose damage gain is nothing,
 * unless it is one of the three. A gain that rounds to 0 % counts as none. Undefined when no slot gains.
 */
export function upgradeLine(upgrades: readonly SlotUpgrade[] | undefined): string | undefined {
  if (upgrades === undefined) return undefined;
  const whole = (ratio: number) => Math.round(ratio * 100);
  const bySlot = (a: SlotUpgrade, b: SlotUpgrade) => slotRank(a.slot) - slotRank(b.slot);
  const name = (slot: string) => UPGRADE_SLOT_NAME[slot] ?? slot;
  const byDamage = upgrades
    .filter((u) => whole(u.damage) >= 1)
    .sort((a, b) => b.damage - a.damage || bySlot(a, b))
    .slice(0, UPGRADE_BY_DAMAGE);
  const onlyHitPoints = upgrades
    .filter((u) => whole(u.damage) < 1 && whole(u.ehp) >= 1)
    .sort((a, b) => b.ehp - a.ehp || bySlot(a, b))[0];
  const parts = byDamage.map(
    (u, i) => `${name(u.slot)} (about ${whole(u.damage)} %${i === 0 ? " more damage" : ""})`,
  );
  if (onlyHitPoints !== undefined)
    parts.push(`${name(onlyHitPoints.slot)} (about ${whole(onlyHitPoints.ehp)} % more effective hit points)`);
  return parts.length === 0 ? undefined : `Upgrade first: ${parts.join(", ")}`;
}

/** The gear lines of one step from its measured plan; null when the step has none. */
export function stepGear(gear: GuideGear | null, upgrades?: readonly SlotUpgrade[]): StepGear | null {
  if (gear === null) return null;
  const lookFor = gearPriorities(gear, STEP_PRIORITY_MAX, STEP_PRIORITY_BY_DAMAGE);
  const weapons = gear.pieces.filter((p) => p.slot.startsWith("Weapon")).map((p) => pieceName(gear, p));
  const upgrade = upgradeLine(upgrades);
  const uniques = (gear.uniques ?? []).map((u) =>
    u.worn
      ? `${u.slot}: ${u.name}, the unique item you chose (from ${fromLevel(u)})`
      : `${u.slot}: ${u.name} comes from ${fromLevel(u)}; this step assumes the rare piece`,
  );
  if (lookFor.length === 0 && weapons.length === 0 && uniques.length === 0 && upgrade === undefined)
    return null;
  return {
    lookFor,
    weapons,
    ...(upgrade !== undefined && { upgrade }),
    ...(uniques.length > 0 && { uniques }),
  };
}

/**
 * The one plain sentence that opens the block. With a level it says which step the list belongs to: the gear is assumed anew
 * at every step, and the block holds the last one's. What the tiers mean follows in `gearHow`.
 */
export function gearIntro(tier: GearTier, level: number | null = null): string {
  const head =
    level === null
      ? `The numbers in this guide assume gear with these stats (tier ${tier}).`
      : `This is the gear of the last step, level ${level} (tier ${tier}). Every step is calculated with gear made for its own level, and names the stats that matter most there.`;
  return `${head} Look for the same stats, the first ones first.`;
}

/** The heading of the part that tells how the gear is chosen; the dialog folds it. */
export const GEAR_HOW_HEADING = "How this gear is chosen";

/** What the gear tier assumes and what a tier of a stat means, built from the engine's facts. */
export const gearHow = (tier: GearTier, facts: GearFacts | null): string => tierMeaning(facts, tier);

/** A hit this share below the strongest element's counts as clearly weaker. */
export const WEAK_ELEMENT_GAP = 0.05;

const ELEMENTS = ["fire", "cold", "lightning"] as const;

const finiteOf = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Elements whose largest hits lie this close together (a share of the largest) are one "elemental" value, the lowest of them. */
export const ELEMENTS_EVEN_GAP = 0.01;

function elementsEven(fire: number, cold: number, lightning: number): boolean {
  const top = Math.max(fire, cold, lightning);
  return top - Math.min(fire, cold, lightning) <= top * ELEMENTS_EVEN_GAP;
}

/**
 * The line under "Numbers": the largest hit survived at full life per damage type. The three elements read "elemental" with
 * the lowest of them when they lie within ELEMENTS_EVEN_GAP of each other; a value that is missing is left out; null when none is there. Ends with a full stop on purpose: the
 * phone flow reads lines of the numbers list as "Name: number".
 */
export function maxHitLine(maxHit: MaxHit | undefined): string | null {
  if (!maxHit) return null;
  const parts: string[] = [];
  const add = (name: string, v: number | null) => {
    if (finiteOf(v)) parts.push(`${name} ${formatWholeNumber(v)}`);
  };
  add("physical", maxHit.physical);
  const [fire, cold, lightning] = [maxHit.fire, maxHit.cold, maxHit.lightning];
  if (finiteOf(fire) && finiteOf(cold) && finiteOf(lightning) && elementsEven(fire, cold, lightning))
    add("elemental", Math.min(fire, cold, lightning));
  else {
    add("fire", fire);
    add("cold", cold);
    add("lightning", lightning);
  }
  add("chaos", maxHit.chaos);
  return parts.length === 0 ? null : `Largest hit you survive at full life: ${parts.join(", ")}.`;
}

/**
 * The sentence for the elements that are clearly weaker (at least WEAK_ELEMENT_GAP below the strongest element); null when none
 * is. Physical and chaos are never named: the penalty of the act hits only the elements.
 */
export function weakElementSentence(maxHit: MaxHit | undefined): string | null {
  if (!maxHit) return null;
  const known = ELEMENTS.map((name) => ({ name, value: maxHit[name] })).filter(
    (e): e is { name: (typeof ELEMENTS)[number]; value: number } => finiteOf(e.value),
  );
  if (known.length < 2) return null;
  const top = Math.max(...known.map((e) => e.value));
  const weak = known.filter((e) => e.value <= top * (1 - WEAK_ELEMENT_GAP));
  if (weak.length === 0) return null;
  const hit = (e: { name: string; value: number }) => `a ${e.name} hit above ${formatWholeNumber(e.value)}`;
  const [only] = weak;
  return only && weak.length === 1
    ? `Your weakest element is ${only.name}: ${hit(only)} is more than you survive at full life.`
    : `Your weakest elements are ${weak.map((e) => e.name).join(" and ")}: ${weak.map(hit).join(" or ")} is more than you survive at full life.`;
}

/** The two sentences of "Assumptions" for the largest hit; the name of the enemy setting comes from the engine's answer. */
export function maxHitAssumptions(enemy: string | null | undefined): string[] {
  return [
    `"Largest hit you survive" is Path of Building 2's maximum hit taken, calculated against ${
      enemy ? `its enemy setting "${enemy}"` : "its enemy setting"
    } with the resistance penalty of each step; it is not a boss of the campaign.`,
    "The planner does not know which damage a given boss deals: Path of Building 2 holds no boss data for the campaign, and the planner adds none.",
  ];
}
