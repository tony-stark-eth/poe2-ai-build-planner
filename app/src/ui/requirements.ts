import type { Stats } from "../engine/protocol";

export interface MissingAttribute {
  name: "Strength" | "Dexterity" | "Intelligence";
  missing: number;
}

const ATTRIBUTES = [
  { name: "Strength", have: "Str", need: "ReqStr" },
  { name: "Dexterity", have: "Dex", need: "ReqDex" },
  { name: "Intelligence", have: "Int", need: "ReqInt" },
] as const;

/** The attributes below what the skill and the gear need, with how much is missing; empty when nothing is or a figure is absent. */
export function missingAttributes(stats: Stats | null): MissingAttribute[] {
  if (!stats) return [];
  const out: MissingAttribute[] = [];
  for (const a of ATTRIBUTES) {
    const have = stats[a.have];
    const need = stats[a.need];
    if (have === null || need === null || !Number.isFinite(have) || !Number.isFinite(need)) continue;
    const missing = Math.ceil(need - have);
    if (missing > 0) out.push({ name: a.name, missing });
  }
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
