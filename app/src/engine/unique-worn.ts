import { UNIQUE_SLOTS, type UniqueCandidate } from "./protocol";

/**
 * Which unique items of a ranking are worth the second, dearer number (`measureWorn`: the item worn, the other pieces taking over
 * its resistances, a full calculation). All three constants live here; the pool's `rankUniques` uses them and nothing else does.
 */

/** Per place the best this many by damage change, and the best this many by survival change. */
export const WORN_PER_SLOT = 3;
/** A change counts for the pre-selection from this ratio (0.02 is two percent). */
export const WORN_MIN_CHANGE = 0.02;
/** At most this many candidates in all. */
export const WORN_MAX = 24;
/** Candidates per `measureWorn` request, so that a search that is queued goes between two of them. */
export const WORN_CHUNK = 4;

const byName = (a: UniqueCandidate, b: UniqueCandidate) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The candidates to measure worn: per place those the character level can wear (level requirement at most `level`), the best
 * `WORN_PER_SLOT` by damage change with at least `WORN_MIN_CHANGE`, plus the best `WORN_PER_SLOT` by survival change with at
 * least `WORN_MIN_CHANGE`, and when that is more than `WORN_MAX`, the ones whose better change is largest (ties by name). The
 * answer is in the order of the places, then damage change descending, then name. Pure: the same ranking gives the same list.
 */
export function wornPreselection(candidates: readonly UniqueCandidate[], level: number): UniqueCandidate[] {
  const picked = new Map<string, UniqueCandidate>();
  for (const slot of UNIQUE_SLOTS) {
    const here = candidates.filter((c) => c.slot === slot && c.levelRequirement <= level);
    const byDamage = here
      .filter((c) => c.damageChange >= WORN_MIN_CHANGE)
      .sort((a, b) => b.damageChange - a.damageChange || byName(a, b))
      .slice(0, WORN_PER_SLOT);
    const bySurvival = here
      .filter((c) => c.survivalChange >= WORN_MIN_CHANGE)
      .sort((a, b) => b.survivalChange - a.survivalChange || byName(a, b))
      .slice(0, WORN_PER_SLOT);
    for (const c of [...byDamage, ...bySurvival]) picked.set(`${c.slot}|${c.name}`, c);
  }
  const best = (c: UniqueCandidate) => Math.max(c.damageChange, c.survivalChange);
  const chosen = [...picked.values()]
    .sort(
      (a, b) =>
        best(b) - best(a) || byName(a, b) || UNIQUE_SLOTS.indexOf(a.slot) - UNIQUE_SLOTS.indexOf(b.slot),
    )
    .slice(0, WORN_MAX);
  return chosen.sort(
    (a, b) =>
      UNIQUE_SLOTS.indexOf(a.slot) - UNIQUE_SLOTS.indexOf(b.slot) ||
      b.damageChange - a.damageChange ||
      byName(a, b),
  );
}
