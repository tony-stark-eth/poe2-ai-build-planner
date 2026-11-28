import type { SkillInfo } from "../engine/protocol";
import type { GraphClass, TreeGraph } from "../tree/model";

/** Rows shown in the skill list; the rest is reached by typing in the filter. */
export const MAX_ROWS = 50;

/** Only attacks and spells: the engine gives no damage figure for buffs, minions, totems, marks, banners and warcries yet. */
export function offeredSkills(skills: readonly SkillInfo[]): SkillInfo[] {
  return skills.filter((s) => s.gemType === "Attack" || s.gemType === "Spell");
}

/** Tags that say nothing to a player: the engine's marker for gems that grant a skill, and the attribute names. */
const HIDDEN_TAGS = new Set([
  "grants_active_skill",
  "strength",
  "dexterity",
  "intelligence",
  "str",
  "dex",
  "int",
]);

/** The tags of a skill for display: without the hidden ones and the one that repeats the kind, capitalised, spaces for underscores. */
export function cleanTags(skill: SkillInfo): string[] {
  const kind = skill.gemType?.toLowerCase();
  return skill.tags
    .filter((t) => !HIDDEN_TAGS.has(t.toLowerCase()) && t.toLowerCase() !== kind)
    .map((t) => {
      const words = t.replace(/_/g, " ").trim();
      return words.charAt(0).toUpperCase() + words.slice(1);
    });
}

/** Skills where every word of the query occurs in the name, the kind or a shown tag, ignoring case. */
export function filterSkills(skills: readonly SkillInfo[], query: string): SkillInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...skills];
  return skills.filter((s) => {
    const hay = [s.name, s.gemType ?? "", ...cleanTags(s), ...s.weaponTypes].map((t) => t.toLowerCase());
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

/** Up to three tags for the small text of a row. */
export function rowTags(skill: SkillInfo): string[] {
  return cleanTags(skill).slice(0, 3);
}

/**
 * The classes a new build can start with: those with a start node. The tree export also holds classes of the older game
 * (no ascendancy) that Path of Building 2 does not know; when the tree has classes with released ascendancies, only
 * those are offered.
 */
export function newBuildClasses(graph: TreeGraph): GraphClass[] {
  const withStart = graph.classes.filter((c) => c.startNode >= 0);
  const released = (c: GraphClass) => c.ascendancies.some((i) => graph.ascendancies[i]?.released === true);
  const known = withStart.filter(released);
  return known.length > 0 ? known : withStart;
}
