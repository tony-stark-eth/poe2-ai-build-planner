import { shownStat } from "../engine/figure";
import type { StatKey, Stats } from "../engine/protocol";
import { formatNumber } from "./stat-pairs";

export const RESISTS: ReadonlyArray<{ key: StatKey; label: string }> = [
  { key: "FireResist", label: "Fire" },
  { key: "ColdResist", label: "Cold" },
  { key: "LightningResist", label: "Lightning" },
  { key: "ChaosResist", label: "Chaos" },
];

/** The lowest of the four resistances, named by its element; null when PoB2 gave none. */
export function lowestResist(stats: Stats): { key: StatKey; label: string; value: number } | null {
  let lowest: { key: StatKey; label: string; value: number } | null = null;
  for (const r of RESISTS) {
    const v = shownStat(stats, r.key);
    if (v !== null && (lowest === null || v < lowest.value))
      lowest = { key: r.key, label: r.label, value: v };
  }
  return lowest;
}

/** The highest value PoB2 gave for a resistance; null when the answer has none (never assumed). */
export function resistMaxOf(stats: Stats, key: StatKey): number | null {
  const max = (stats as unknown as Record<string, unknown>)[`${key}Max`];
  return typeof max === "number" && Number.isFinite(max) ? max : null;
}

/** The line under a resistance: how far it is under its maximum, or (with `atMax`) that it is at it. undefined for none. */
export function resistNote(stats: Stats, key: StatKey, options: { atMax: boolean }): string | undefined {
  const value = shownStat(stats, key);
  const max = resistMaxOf(stats, key);
  if (value === null || max === null) return undefined;
  if (value < max) return `${formatNumber(max - value)}% under its maximum of ${formatNumber(max)}%`;
  if (value === max && options.atMax) return `At its maximum of ${formatNumber(max)}%`;
  return undefined;
}
