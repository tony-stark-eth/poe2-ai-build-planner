import type { StatKey, Stats } from "../engine/protocol";

export type GoalKind = "damage" | "defence" | "balanced";

export interface GoalOptions {
  kind: GoalKind;
  /** Damage figure: PoB2's `TotalDPS`, or `CombinedDPS` for builds that count total damage. */
  damageKey?: "TotalDPS" | "CombinedDPS";
  /** Attribute requirements of the build's gear and gems (PoB2 `ReqStr` and so on); 0 when not given. */
  requirements?: { Str: number; Dex: number; Int: number };
  /** Resistance maximum; a resistance that stood at or above it in the base build may not fall below its base value. */
  resistCap?: number;
}

/** A goal is a pure function over PoB2's numbers. The score is only used to compare candidates, never shown. */
export interface Goal {
  readonly kind: GoalKind;
  /** Higher is better. Null when a hard constraint is violated or the goal's own figure is missing. */
  score(stats: Stats): number | null;
  /** The violated hard constraints, empty when the candidate is acceptable. */
  violations(stats: Stats): string[];
}

const RESISTS: readonly StatKey[] = ["FireResist", "ColdResist", "LightningResist", "ChaosResist"];
const ATTRIBUTES: readonly ("Str" | "Dex" | "Int")[] = ["Str", "Dex", "Int"];
const DEFAULT_RESIST_CAP = 75;

/** `baseline` is PoB2's answer for the build the search starts from. */
export function createGoal(options: GoalOptions, baseline: Stats): Goal {
  const damageKey = options.damageKey ?? "TotalDPS";
  const requirements = options.requirements ?? { Str: 0, Dex: 0, Int: 0 };
  const cap = options.resistCap ?? DEFAULT_RESIST_CAP;
  const spirit0 = baseline.Spirit ?? 0;

  const violations = (stats: Stats): string[] => {
    const out: string[] = [];
    for (const key of ATTRIBUTES) {
      const have = stats[key];
      if (have !== null && have < requirements[key]) out.push(`${key} below requirement`);
    }
    // Spirit may not be overdrawn; a build that already was must not get worse.
    if (stats.Spirit !== null && stats.Spirit < Math.min(0, spirit0)) out.push("Spirit overdrawn");
    for (const key of RESISTS) {
      const was = baseline[key];
      const now = stats[key];
      if (was !== null && now !== null && was >= cap && now < was) out.push(`${key} falls below its maximum`);
    }
    return out;
  };

  const ratio = (key: StatKey, stats: Stats): number | null => {
    const now = stats[key];
    if (now === null) return null;
    const was = baseline[key];
    // Without a usable base figure the raw number is all there is to compare.
    return was === null || was <= 0 ? now : now / was;
  };

  const value = (stats: Stats): number | null => {
    if (options.kind === "damage") return ratio(damageKey, stats);
    if (options.kind === "defence") return ratio("TotalEHP", stats);
    const d = ratio(damageKey, stats);
    const e = ratio("TotalEHP", stats);
    return d === null || e === null ? null : d * e;
  };

  return {
    kind: options.kind,
    violations,
    score: (stats) => (violations(stats).length > 0 ? null : value(stats)),
  };
}
