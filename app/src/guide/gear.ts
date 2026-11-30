import type {
  GearCheckElement,
  GearModWhy,
  GearPlanMod,
  GearPlanPiece,
  GearRankingEntry,
  GearTier,
} from "../engine/protocol";

/** The assumed gear of the guide's last step: what the numbers of the guide were calculated with. */
export type GuideGear = {
  tier: GearTier;
  /** Per slot the base and the mods in the engine's order of choice. */
  pieces: GearPlanPiece[];
  /** The three elemental resistances against their caps. */
  check: GearCheckElement[];
};

/** The most priority lines the block shows. */
export const PRIORITY_MAX = 6;
/** Of those, the most that are chosen by damage (the rest by hit points). */
const PRIORITY_BY_DAMAGE = 4;

/** The gear of an answer as the guide keeps it; null when the answer has no plan (an older build, a build without gear). */
export function gearOf(
  answer: { gearTier: GearTier | null; gearPlan?: GearPlanPiece[]; gearCheck?: GearCheckElement[] } | null,
): GuideGear | null {
  if (answer === null || answer.gearTier === null) return null;
  const pieces = answer.gearPlan ?? [];
  if (pieces.length === 0) return null;
  return { tier: answer.gearTier, pieces, check: answer.gearCheck ?? [] };
}

/** A gain (ratio minus one) as a percentage in the guide's number form: at most one decimal. */
function percent(ratio: number): string {
  const tenths = Math.round(ratio * 1000);
  const whole = Math.floor(Math.abs(tenths) / 10);
  const decimal = Math.abs(tenths) % 10;
  return `${tenths < 0 ? "-" : ""}${whole}${decimal > 0 ? `.${decimal}` : ""}%`;
}

/** The ranking: it is the same on every piece that has one, so the first is taken. */
function rankingOf(gear: GuideGear): GearRankingEntry[] {
  return gear.pieces.find((p) => p.ranking !== undefined && p.ranking.length > 0)?.ranking ?? [];
}

/**
 * The stat groups that bring most, damage first and then hit points, at most `PRIORITY_MAX` lines. Each line names the
 * stat in the engine's words and what the engine measured for it; the app only turns the ratios into percentages.
 */
export function gearPriorities(gear: GuideGear): string[] {
  const ranking = rankingOf(gear);
  const byDamage = [...ranking]
    .filter((r) => r.damage > 0)
    .sort((a, b) => b.damage - a.damage)
    .slice(0, PRIORITY_BY_DAMAGE);
  const taken = new Set(byDamage.map((r) => r.id));
  const byHitPoints = [...ranking]
    .filter((r) => r.ehp > 0 && !taken.has(r.id))
    .sort((a, b) => b.ehp - a.ehp)
    .slice(0, PRIORITY_MAX - byDamage.length);
  const line = (r: GearRankingEntry): string => {
    const gains = [
      ...(r.damage > 0 ? [`${percent(r.damage)} damage`] : []),
      ...(r.ehp > 0 ? [`${percent(r.ehp)} hit points`] : []),
    ];
    return `${r.text}: ${gains.join(", ")}`;
  };
  return [...byDamage, ...byHitPoints].map(line);
}

const WHY: Record<GearModWhy, string> = {
  resistance: "resistance",
  damage: "damage",
  defence: "hit points",
  template: "from the template",
};

/** The mod's text and the short reason it is there: "+10% to Fire Resistance (suffix, resistance)". */
export function gearModText(mod: GearPlanMod): string {
  return `${mod.text} (${mod.kind}, ${WHY[mod.why] ?? mod.why})`;
}

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** One short line per element: "Fire: 75% (cap 75%), at the cap". */
export function gearCheckLines(gear: GuideGear): string[] {
  return gear.check.map(
    (e) =>
      `${capital(e.element)}: ${e.resist}% (cap ${e.cap}%)${e.atCap ? ", at the cap" : ", under the cap"}`,
  );
}

/** One sentence for every element that stands under its cap. */
export function gearCheckSentences(gear: GuideGear): string[] {
  return gear.check
    .filter((e) => !e.atCap)
    .map((e) => {
      const gap = Math.round((e.cap - e.resist) * 10) / 10;
      return `${capital(e.element)} is ${gap}% under its cap: put a ${e.element} resistance on the next free suffix.`;
    });
}

/** The sentence that opens the block. */
export function gearIntro(tier: GearTier): string {
  return `The numbers in this guide assume gear with these stats (tier ${tier}). Look for the same stats, the first ones first.`;
}
