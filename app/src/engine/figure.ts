import type { StatKey, Stats } from "./protocol";

// The one damage figure of the app: the larger of PoB2's `TotalDPS` and `CombinedDPS`. The search, the choices of Support
// Gems and helper skills, the best-build rule and every display use this function, so a number never differs between places.

/** The damage numbers of a build's stats, as far as the figure reads them. */
export interface FigureStats {
  TotalDPS?: number | null;
  CombinedDPS?: number | null;
}

/** The two keys a damage figure can come from. */
export type DamageKey = "TotalDPS" | "CombinedDPS";

export interface DamageFigure {
  /** The larger of the two numbers; null when both are missing. */
  value: number | null;
  /** Which of the two it is; `TotalDPS` on a tie and when both are missing. */
  key: DamageKey;
  /** True when `CombinedDPS` is the larger: the figure then includes damage over time. */
  overTime: boolean;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The damage figure of a build's stats. */
export function damageFigure(stats: FigureStats | null | undefined): DamageFigure {
  const total = finite(stats?.TotalDPS) ? stats.TotalDPS : null;
  const combined = finite(stats?.CombinedDPS) ? stats.CombinedDPS : null;
  if (total === null && combined === null) return { value: null, key: "TotalDPS", overTime: false };
  if (combined !== null && (total === null || combined > total))
    return { value: combined, key: "CombinedDPS", overTime: true };
  return { value: total, key: "TotalDPS", overTime: false };
}

/** The damage figure as a number for a comparison: 0 where there is none, never negative. */
export const figureNumber = (stats: FigureStats | null | undefined): number =>
  Math.max(0, damageFigure(stats).value ?? 0);

/**
 * The key a search keeps for a whole run, read from the build it starts from: `CombinedDPS` when the build has one that is
 * not below `TotalDPS`, also on a tie. On a tie the two numbers are equal today, but a node that adds damage over time
 * raises only `CombinedDPS`; a search on `TotalDPS` would not see it.
 */
export function damageKeyOf(stats: FigureStats | null | undefined): DamageKey {
  const combined = finite(stats?.CombinedDPS) ? stats.CombinedDPS : 0;
  const total = finite(stats?.TotalDPS) ? stats.TotalDPS : 0;
  return combined > 0 && combined >= total ? "CombinedDPS" : "TotalDPS";
}

/** The words a display adds where the figure includes damage over time. */
export const OVER_TIME_WORDS = "with damage over time";

/** The value a display shows for a stat key: the damage figure for `TotalDPS` (the row named DPS), the engine's own number for the rest. */
export function shownStat(stats: Stats, key: StatKey): number | null {
  return key === "TotalDPS" ? damageFigure(stats).value : (stats[key] ?? null);
}

/** The label of the damage row: "DPS", with "per minion" for a minion skill and the damage-over-time words where the figure has it. */
export function damageLabel(label: string, stats: Stats): string {
  const perMinion = stats.DamageKind === "per minion" ? `${label} per minion` : label;
  return damageFigure(stats).overTime ? `${perMinion} ${OVER_TIME_WORDS}` : perMinion;
}
