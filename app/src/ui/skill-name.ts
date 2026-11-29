import type { SkillGroup } from "../engine/protocol";

/** Name of a skill group: its label, or its skills joined when it has none. */
export function skillGroupName(g: SkillGroup): string {
  return g.label !== "" ? g.label : g.skills.join(", ") || `Skill group ${g.index}`;
}
