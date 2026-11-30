// Which Support Gems a step of the leveling guide prefers. A hand-written guide names the finished build's links and says to use
// the ones you already have; the guide does the same: on the build's own main skill every step takes the finished build's Support
// Gems as far as its level allows, and the engine fills the sockets left by calculation. A pure function of the finished build's
// list, the step levels and the engine's rules text: no clock, no random numbers.

/**
 * How far below the best figure of a round a preferred Support Gem may be and still win the round: 5 percent. The guide's steps
 * send it with `prefer` (`preferWithin`), and the assumption sentence names it.
 */
export const SUPPORT_PREFER_WITHIN = 0.05;

/** A Support Gem of the finished build: its id and its tier (a gem above a level's tier cap cannot be used at that level). */
export interface FinishedSupport {
  id: string;
  tier: number;
}

type Range = { fromLevel: number; toLevel: number; value: number };

/** A list of step ranges from the rules text (`assumptions.supportSockets`, `assumptions.supportTier`); null when it is not one. */
function rangesOf(value: unknown): Range[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out: Range[] = [];
  for (const r of value) {
    if (typeof r !== "object" || r === null) return null;
    const { fromLevel, toLevel, value: v } = r as Record<string, unknown>;
    if (typeof fromLevel !== "number" || typeof toLevel !== "number" || typeof v !== "number") return null;
    out.push({ fromLevel, toLevel, value: v });
  }
  return out;
}

const valueAt = (ranges: readonly Range[], level: number): number | null =>
  ranges.find((r) => r.fromLevel <= level && level <= r.toLevel)?.value ?? null;

/**
 * The Support Gems each step prefers, by level. `levels` are the levels of the steps calculated with the main skill, in any
 * order (they are sorted here and duplicates count once). Going through them in rising level, a step keeps every gem the step
 * before preferred, then, while its number of sockets is larger than its list, adds the next gems of the finished build, in its
 * order, whose tier is within the step's cap; so a gem never leaves once it is in. When the rules text does not hold both step
 * lists, no step prefers anything (an empty map).
 */
export function preferredSupports(
  finished: readonly FinishedSupport[],
  levels: readonly number[],
  rules: unknown,
): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const assumptions = (rules as { assumptions?: { supportSockets?: unknown; supportTier?: unknown } } | null)
    ?.assumptions;
  const sockets = rangesOf(assumptions?.supportSockets);
  const caps = rangesOf(assumptions?.supportTier);
  if (!sockets || !caps) return out;
  const own = finished.filter((s) => s.id !== "");
  let kept: string[] = [];
  for (const level of [...new Set(levels)].sort((a, b) => a - b)) {
    const count = valueAt(sockets, level);
    const cap = valueAt(caps, level);
    if (count === null || cap === null) continue;
    kept = [...kept];
    for (const gem of own) {
      if (kept.length >= count) break;
      if (!kept.includes(gem.id) && gem.tier <= cap) kept.push(gem.id);
    }
    out.set(level, kept);
  }
  return out;
}
