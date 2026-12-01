import type { SkillInfo } from "../engine/protocol";
import type { SkillFactsFile } from "../rules/skill-facts";
import type { GraphClass, TreeGraph } from "../tree/model";

/** Rows shown in the skill list; the rest is reached by typing in the filter. */
export const MAX_ROWS = 50;

/** The ids of the skills that give a damage figure; null until the engine has said. */
export type UsableIds = ReadonlySet<string> | null;

/**
 * Attacks and spells, and with the engine's answer also every other skill that gives a figure (minions, totems). Buffs,
 * auras and curses give none and are not listed.
 */
export function offeredSkills(skills: readonly SkillInfo[], usableIds: UsableIds = null): SkillInfo[] {
  return skills.filter(
    (s) => s.gemType === "Attack" || s.gemType === "Spell" || usableIds?.has(s.id) === true,
  );
}

/** Without the engine's answer the level decides; with it, the skill must also be one that gives a figure. */
export function pickable(skill: SkillInfo, level: number, usableIds: UsableIds): boolean {
  return skill.minLevel <= level && (usableIds === null || usableIds.has(skill.id));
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

export type SkillAttribute = NonNullable<SkillInfo["attribute"]>;
const NO_ATTRIBUTES: ReadonlySet<SkillAttribute> = new Set();

/** The attributes a class is strongest in (one or two); none when the data has no base attributes for it. */
export function mainAttributes(
  cls: Pick<GraphClass, "baseAttributes"> | undefined,
): ReadonlySet<SkillAttribute> {
  const base = cls?.baseAttributes;
  if (!base) return NO_ATTRIBUTES;
  const values: [SkillAttribute, number][] = [
    ["str", base.strength],
    ["dex", base.dexterity],
    ["int", base.intelligence],
  ];
  const top = Math.max(...values.map(([, v]) => v));
  return new Set(values.filter(([, v]) => v === top).map(([a]) => a));
}

/** A skill fits a class when its main attribute is one of the class's, or it has none. Without class data all fit. */
export function fits(skill: SkillInfo, mains: ReadonlySet<SkillAttribute>): boolean {
  return mains.size === 0 || skill.attribute === null || mains.has(skill.attribute);
}

const ATTRIBUTE_NAME: Record<SkillAttribute, string> = {
  str: "Strength",
  dex: "Dexterity",
  int: "Intelligence",
};

/** `needs Strength` for a skill that does not fit; null for one that does. */
export function needsText(skill: SkillInfo, mains: ReadonlySet<SkillAttribute>): string | null {
  return skill.attribute !== null && !fits(skill, mains) ? `needs ${ATTRIBUTE_NAME[skill.attribute]}` : null;
}

/** The fact's sentence for a skill by its name (as PoB2 names it), from the facts of the game version; null when none. */
export function factLine(name: string, facts: SkillFactsFile | null): string | null {
  return facts?.facts.find((f) => f.skill === name)?.statement ?? null;
}

/** Usable skills that fit the class first, then the other usable ones, then those that need a higher level; each by name. */
export function sortSkills(
  skills: readonly SkillInfo[],
  level: number,
  mains: ReadonlySet<SkillAttribute> = NO_ATTRIBUTES,
  usableIds: UsableIds = null,
): SkillInfo[] {
  const rank = (s: SkillInfo) => (!pickable(s, level, usableIds) ? 2 : fits(s, mains) ? 0 : 1);
  return [...skills].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "en"));
}

export function usable(skill: SkillInfo, level: number): boolean {
  return skill.minLevel <= level;
}

/** The first `max` rows and how many were left out. */
export function capRows<T>(rows: readonly T[], max = MAX_ROWS): { shown: T[]; more: number } {
  return { shown: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}

/** The list the dialog shows for a query and a level. */
export function visibleSkills(
  skills: readonly SkillInfo[],
  query: string,
  level: number,
  mains: ReadonlySet<SkillAttribute> = NO_ATTRIBUTES,
  usableIds: UsableIds = null,
) {
  return capRows(sortSkills(filterSkills(offeredSkills(skills, usableIds), query), level, mains, usableIds));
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
