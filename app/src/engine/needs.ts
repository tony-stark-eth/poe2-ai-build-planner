import { GATE_NEEDS } from "../best/rule";
import type { SkillFactsFile } from "../rules/skill-facts";
import type { NeedsRequest } from "./protocol";

/**
 * What the planner holds about a main skill that needs another skill the player uses (the `needs` of its skill fact): what the
 * engine is asked for, and the words the guide uses.
 */
export interface HeldNeeds {
  /** The main skill's name as the fact has it. */
  skill: string;
  request: NeedsRequest;
  /** The gem ids that are never the trigger skill: every skill that has a fact of its own. Sorted. */
  excluded: string[];
  /** The names of the Support Gems the planner holds a fact about: never a Support Gem of the trigger skill. Sorted. */
  supportsExcluded: string[];
  /** The codes of what a skill needs that keep it from being a trigger skill (the fixed rule's `GATE_NEEDS`): it must be castable at will. */
  gate: string[];
  /** The fact's sentence. */
  statement: string;
}

/**
 * The `needs` of a skill, from the facts of the game version and the list of skills the engine knows; null when the skill has
 * no fact, or a fact without `needs`.
 */
export function needsOf(
  facts: SkillFactsFile | null,
  skillName: string | null,
  skills: readonly { id: string; name: string }[],
): HeldNeeds | null {
  if (facts === null || skillName === null) return null;
  const fact = facts.facts.find((f) => f.skill === skillName);
  if (!fact?.needs || fact.needs.types.length === 0) return null;
  const withFact = new Set(facts.facts.map((f) => f.skill));
  return {
    skill: fact.skill,
    request: { types: [...fact.needs.types], verb: fact.needs.verb },
    excluded: skills
      .filter((s) => withFact.has(s.name))
      .map((s) => s.id)
      .sort(),
    supportsExcluded: (facts.supports ?? []).map((s) => s.support).sort(),
    gate: [...GATE_NEEDS],
    statement: fact.statement,
  };
}
