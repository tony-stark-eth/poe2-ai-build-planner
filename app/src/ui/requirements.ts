import type { Stats } from "../engine/protocol";
import { attributeGaps } from "../optimizer/requirements";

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
