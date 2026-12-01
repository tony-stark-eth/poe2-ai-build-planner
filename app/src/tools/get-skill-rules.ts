import { type Tool, type ToolDeps, ToolError } from "./types";

export function getSkillRulesTool(deps: ToolDeps): Tool {
  return {
    name: "get_skill_rules",
    description:
      "Gives the rules of one skill gem as the pinned Path of Building 2 holds them: for each gem level the character level it " +
      "needs and the strength, dexterity and intelligence the character needs for it, and the support gems that can support " +
      "the skill (id, name, tier, the character level each needs), sorted by id. It also names the skill's role (buff, curse, " +
      "mark, offering, minion, damage, movement, trigger or other) and gives PoB2's description text of the skill, or null " +
      "when there is none; for a skill that works only while the player uses another skill (Raging Spirits needs a Fire Spell) it " +
      "also gives `needs` (the skill types of that other skill, the verb and a sentence). Use it to say from which level a skill and " +
      "its supports can be used; never guess these numbers. Takes the skill as its gem id or its exact name (for example " +
      '"Arc"). Fails with a sentence for a skill that does not exist. Starts the engine when it is not running.',
    inputSchema: {
      type: "object",
      properties: {
        skill: { type: "string", minLength: 1, description: "The skill's gem id, or its exact name." },
      },
      required: ["skill"],
      additionalProperties: false,
    },
    async run(input) {
      const answer = await deps.skillRules(String(input.skill));
      if ("error" in answer) throw new ToolError(answer.error);
      return answer.pack;
    },
  };
}
