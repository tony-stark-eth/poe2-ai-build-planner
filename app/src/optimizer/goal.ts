import type { StatKey, Stats } from "../engine/protocol";

export type GoalKind = "damage" | "defence" | "balanced";

export interface GoalOptions {
  kind: GoalKind;
  /** Damage figure: PoB2's `TotalDPS`, or `CombinedDPS` for builds that count total damage. */
  damageKey?: "TotalDPS" | "CombinedDPS";
  /** Attribute requirements for candidates whose stats carry no `ReqStr`, `ReqDex`, `ReqInt`; 0 when not given. */
  requirements?: { Str: number; Dex: number; Int: number };
  /** Resistance maximum; a resistance that stood at or above it in the base build may not fall below its base value. */
  resistCap?: number;
  /**
   * Share of the other side that must stay: for "damage" the defence figure (`TotalEHP`), for "defence" the damage
   * figure, each at least this share of the base build's. No effect for "balanced" and for a base figure that is
   * missing or zero. No default.
   */
  keep?: number;
  /**
   * The figures `keep` is a share of, when they are not those of the tree the search starts from: a later round of Optimise
   * starts from the tree of the round before, but the other side must stay at its share of the build on screen. The floor
   * never lies above the start's own figure, so a start that is already below it (the fit lowered it) can still be searched.
   */
  keepReference?: Stats;
  /**
   * `false`: no hard constraints (requirements, spirit, resistances, keep); every candidate with the goal's own figure is
   * acceptable. For the order of a whole tree from the class start, where small trees cannot meet them.
   */
  constraints?: boolean;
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
const ATTRIBUTES: readonly { have: StatKey; need: StatKey; option: "Str" | "Dex" | "Int" }[] = [
  { have: "Str", need: "ReqStr", option: "Str" },
  { have: "Dex", need: "ReqDex", option: "Dex" },
  { have: "Int", need: "ReqInt", option: "Int" },
];
const DEFAULT_RESIST_CAP = 75;

/**
 * `baseline` is PoB2's answer for the build on screen: the score is a ratio to it. `start` is PoB2's answer for the tree
 * the search starts from when that is not the build itself (the tree after the requirement phase): the hard constraints
 * and the floor of `keep` take it as their reference, so what that tree meets stays met.
 */
export function createGoal(options: GoalOptions, baseline: Stats, start: Stats = baseline): Goal {
  const damageKey = options.damageKey ?? "TotalDPS";
  const requirements = options.requirements ?? { Str: 0, Dex: 0, Int: 0 };
  const cap = options.resistCap ?? DEFAULT_RESIST_CAP;
  /** What is left after the requirement, from the figures of `stats`; the options stand in for a missing requirement. */
  const margin = (stats: Stats, a: (typeof ATTRIBUTES)[number]): number | null => {
    const have = stats[a.have];
    return have === null ? null : have - (stats[a.need] ?? requirements[a.option]);
  };
  // A build that already misses a requirement (or overdraws spirit) may not get worse; one that meets it keeps meeting it.
  const floor = (value: number | null): number => Math.min(0, value ?? 0);
  const floors = ATTRIBUTES.map((a) => floor(margin(start, a)));
  /** Unreserved spirit when both sides have it, else the spirit figure; null when the candidate has none. */
  const spirit = (stats: Stats): { now: number | null; was: number | null } =>
    stats.SpiritUnreserved !== null && start.SpiritUnreserved !== null
      ? { now: stats.SpiritUnreserved, was: start.SpiritUnreserved }
      : { now: stats.Spirit, was: start.Spirit };

  const violations = (stats: Stats): string[] => {
    const out: string[] = [];
    if (options.constraints === false) return out;
    ATTRIBUTES.forEach((a, k) => {
      const left = margin(stats, a);
      if (left !== null && left < (floors[k] as number)) out.push(`${a.option} below requirement`);
    });
    const { now, was } = spirit(stats);
    if (now !== null && now < floor(was)) out.push("Spirit overdrawn");
    if (options.keep !== undefined && options.kind !== "balanced") {
      const key: StatKey = options.kind === "damage" ? "TotalEHP" : damageKey;
      const was = (options.keepReference ?? start)[key];
      const now = stats[key];
      const own = start[key];
      const floorOf = (reference: number): number =>
        options.keepReference && own !== null && own > 0
          ? Math.min((options.keep as number) * reference, own)
          : (options.keep as number) * reference;
      if (was !== null && was > 0 && now !== null && now < floorOf(was))
        out.push(options.kind === "damage" ? "Defence falls too far" : "Damage falls too far");
    }
    for (const key of RESISTS) {
      const before = start[key];
      const after = stats[key];
      if (before !== null && after !== null && before >= cap && after < before)
        out.push(`${key} falls below its maximum`);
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
