import { STAT_KEYS, type StatKey, type Stats } from "../engine/protocol";

/** Relative difference below which two numbers of the engine count as equal (the engine's own rounding of its output). */
const ROUNDING = 1e-9;

/** The stats that differ between the numbers the search reported for a tree and the numbers `setTree` gives for it. */
export function differingStats(reported: Stats, calculated: Stats): StatKey[] {
  return STAT_KEYS.filter((key) => {
    const a = reported[key];
    const b = calculated[key];
    if (a === null || b === null) return a !== b;
    return Math.abs(a - b) > ROUNDING * Math.max(1, Math.abs(a), Math.abs(b));
  });
}
