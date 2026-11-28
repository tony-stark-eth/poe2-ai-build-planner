import type { SkillInfo } from "../engine/protocol";

/** Rows shown in the skill list; the rest is reached by typing in the filter. */
export const MAX_ROWS = 50;

/** Only attacks and spells: the engine gives no damage figure for buffs, minions, totems, marks, banners and warcries yet. */
export function offeredSkills(skills: readonly SkillInfo[]): SkillInfo[] {
  return skills.filter((s) => s.gemType === "Attack" || s.gemType === "Spell");
}

/** Skills where every word of the query occurs in the name or in a tag, ignoring case. */
export function filterSkills(skills: readonly SkillInfo[], query: string): SkillInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...skills];
  return skills.filter((s) => {
    const hay = [s.name, ...s.tags].map((t) => t.toLowerCase());
    return words.every((w) => hay.some((h) => h.includes(w)));
  });
}

/** Usable skills first, then those that need a higher level; each group by name. */
export function sortSkills(skills: readonly SkillInfo[], level: number): SkillInfo[] {
  const locked = (s: SkillInfo) => (s.minLevel > level ? 1 : 0);
  return [...skills].sort((a, b) => locked(a) - locked(b) || a.name.localeCompare(b.name, "en"));
}

export function usable(skill: SkillInfo, level: number): boolean {
  return skill.minLevel <= level;
}

/** The first `max` rows and how many were left out. */
export function capRows<T>(rows: readonly T[], max = MAX_ROWS): { shown: T[]; more: number } {
  return { shown: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}

/** The list the dialog shows for a query and a level. */
export function visibleSkills(skills: readonly SkillInfo[], query: string, level: number) {
  return capRows(sortSkills(filterSkills(offeredSkills(skills), query), level));
}

/** Up to three tags for the small text of a row, without the kind (it is shown already). */
export function rowTags(skill: SkillInfo): string[] {
  return skill.tags.filter((t) => t !== skill.gemType).slice(0, 3);
}
