import { type Tool, type ToolDeps, ToolError } from "./types";

export function getRulesTool(deps: ToolDeps): Tool {
  return {
    name: "get_rules",
    description:
      "Gives the rules of the game as the pinned Path of Building 2 holds them, instead of guessing them: the game and tree " +
      "version, the highest level and the passive points a character has at it, the weapon set points each quest gives in " +
      "PoB2's order (act, area, area level, the reward as PoB2 words it), the elemental resistance penalty per act, the " +
      "classes with their ascendancies, and what the planner assumes when it makes a build from nothing (support gem sockets and " +
      "tier by level, the three gear tiers; these are assumptions, not rules of the game). Every part names its source. " +
      "`rulesId` identifies the exact rules: the same id means the same rules. Takes no input. Starts the engine when it is not " +
      "running, which can take a while the first time.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const answer = await deps.rules();
      if ("error" in answer) throw new ToolError(answer.error);
      return answer.pack;
    },
  };
}
