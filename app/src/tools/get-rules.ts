import { engineFields } from "./get-build";
import { type Tool, type ToolDeps, ToolError } from "./types";

/**
 * The rules have no smaller request: the tool takes no input, so its answer may be longer than the others'. The real
 * rules and campaign facts were 20,203 characters when this was set (1 December); the live spec of the tools reads them.
 */
export const RULES_ANSWER_CHARS = 30000;

export function getRulesTool(deps: ToolDeps): Tool {
  return {
    name: "get_rules",
    description:
      "Gives the rules of the game as the pinned Path of Building 2 holds them, instead of guessing them: the game and tree " +
      "version, the highest level and the passive points a character has at it, the weapon set points each quest gives in " +
      "PoB2's order (act, area, area level, the reward as PoB2 words it), the elemental resistance penalty per act, the " +
      "classes with their ascendancies, and what the planner assumes when it makes a build from nothing (support gem sockets and " +
      "tier by level, the three gear tiers; these are assumptions, not rules of the game). Every part names its source. " +
      "`campaign` holds the few facts PoB2 does not know (the area levels of the acts, the ascendancy trials, support gem " +
      "sockets, the entry to the endgame): curated by hand for one game version, each with its source. Its list " +
      "`unconfirmed` names what the sources do not settle; say that it is open, never state it as a rule. `campaign` is " +
      "null when no facts are stored for the game version, and `campaignNote` says so. " +
      "`rulesId` and `campaignId` identify the exact rules and facts: the same ids mean the same content; name them, the " +
      "game version and the PoB2 commit when you write a guide. Takes no input. Starts the engine when it is not " +
      "running, which can take a while the first time.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    maxAnswerChars: RULES_ANSWER_CHARS,
    async run() {
      const answer = await deps.rules();
      if ("error" in answer) throw new ToolError(answer.error);
      return { ...answer.pack, ...engineFields(deps) };
    },
  };
}
