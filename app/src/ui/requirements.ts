import type { Stats } from "../engine/protocol";
import { type AttributeCounts, attributeGaps, type Rechosen } from "../optimizer/requirements";

export interface MissingAttribute {
  name: "Strength" | "Dexterity" | "Intelligence";
  missing: number;
}

/** The attributes below what the skill and the gear need, with how much is missing; empty when nothing is or a figure is absent. */
export function missingAttributes(stats: Stats | null): MissingAttribute[] {
  if (!stats) return [];
  const gaps = attributeGaps(stats);
  const out: MissingAttribute[] = [];
  if (gaps.str > 0) out.push({ name: "Strength", missing: gaps.str });
  if (gaps.dex > 0) out.push({ name: "Dexterity", missing: gaps.dex });
  if (gaps.int > 0) out.push({ name: "Intelligence", missing: gaps.int });
  return out;
}

/** The warning line, or null when nothing is missing. */
export function requirementText(missing: readonly MissingAttribute[]): string | null {
  if (missing.length === 0) return null;
  const parts = missing.map((m) => `${m.missing} more ${m.name}`);
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Your skill and gear need ${list}. In the game you cannot use them until then.`;
}

const NAMES = [
  { key: "str", name: "Strength" },
  { key: "dex", name: "Dexterity" },
  { key: "int", name: "Intelligence" },
] as const;

/** "a, b and c" for the attributes of `counts` that are above 0, each as `text(count, name)`; empty list when none. */
function listOf(
  counts: AttributeCounts,
  text: (count: number, name: string, first: boolean) => string,
): string[] {
  return NAMES.filter((n) => counts[n.key] > 0).map((n, k) => text(counts[n.key], n.name, k === 0));
}

const joined = (parts: readonly string[]): string =>
  parts.length === 1
    ? (parts[0] as string)
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/** Where the attribute points of the proposal go, or null when none serves a requirement. */
export function requirementsChosenText(chosen: AttributeCounts): string | null {
  const parts = listOf(chosen, (count, name, first) =>
    first
      ? `${count} attribute ${count === 1 ? "point goes" : "points go"} into ${name}`
      : `${count} into ${name}`,
  );
  return parts.length === 0 ? null : `${joined(parts)}, so you can use your skill and gear.`;
}

/**
 * What a proposal still lacks, from the numbers it shows: for a build the planner made those are the fit's (gear and Support
 * Gems chosen again for the tree), which can meet what the search's own numbers missed, so the search's count would say
 * "short" for a build that lacks nothing after Apply. The search's count stands only where the shown numbers carry no
 * requirement figures.
 */
export function shownMissing(
  stats: Stats,
  searched: AttributeCounts | undefined,
): AttributeCounts | undefined {
  const known = [stats.ReqStr, stats.ReqDex, stats.ReqInt, stats.Str, stats.Dex, stats.Int].every(
    (v) => typeof v === "number" && Number.isFinite(v),
  );
  return known ? attributeGaps(stats) : searched;
}

/** The warning when free points ran out before every requirement was met, or null when nothing is missing. */
export function requirementsShortText(missing: AttributeCounts): string | null {
  const parts = listOf(missing, (count, name) => `${count} ${name}`);
  return parts.length === 0
    ? null
    : `Not enough free points for every requirement: still ${joined(parts)} short.`;
}

const NAME_OF = { strength: "Strength", dexterity: "Dexterity", intelligence: "Intelligence" } as const;

/** What the proposal changes in attribute nodes the build already has, in plain words; null when it changes none. */
export function requirementsRechosenText(rechosen: readonly Rechosen[] | undefined): string | null {
  const parts = (rechosen ?? [])
    .filter((r) => r.count > 0)
    .map((r) =>
      r.count === 1
        ? `1 attribute node you already have changes from ${NAME_OF[r.from]} to ${NAME_OF[r.to]}.`
        : `${r.count} attribute nodes you already have change from ${NAME_OF[r.from]} to ${NAME_OF[r.to]}.`,
    );
  return parts.length === 0 ? null : parts.join(" ");
}
