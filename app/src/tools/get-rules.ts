import { type RulesPack, treeVersionOf } from "../engine/rules-pack";
import { engineFields } from "./get-build";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

/**
 * The rules have no smaller request: the tool takes no input, so its answer may be longer than the others'. The real
 * rules and campaign facts were 20,203 characters when this was set (1 December); the live spec of the tools reads them.
 */
export const RULES_ANSWER_CHARS = 30000;

/**
 * Which game version the numbers are for, in one place an assistant reads first: the newest tree version the pinned PoB2
 * knows and the game version of the campaign facts stored for it, both read from the pack at run time. The engine's own
 * text stays as it is (its hash is `rulesId`), so the confusing `liveTargetVersion` is explained here, not renamed.
 * Desktop test of 9 December: an assistant asked about 1.0 did not say that the planner knows only an older version.
 */
export function numbersFor(pack: RulesPack): JsonValue {
  const treeVersion = treeVersionOf(pack.rules);
  const gameVersion = pack.campaign?.gameVersion ?? null;
  const named =
    gameVersion !== null
      ? `game version ${gameVersion} (passive tree version ${treeVersion ?? "unknown"})`
      : `passive tree version ${treeVersion ?? "unknown"} (no campaign facts name its game version)`;
  return {
    treeVersion,
    gameVersion,
    sentence:
      `These rules are for ${named}: the newest version the pinned Path of Building 2 knows. A build's numbers are for ` +
      "the tree version of that build (`treeVersion` in get_build), which the player may have chosen older. " +
      "The planner has no data for a later game version. When the player asks about a later one, say that the numbers " +
      "are for this version and may change; never present them as the later version's.",
    liveTargetVersion:
      "`rules.gameVersion.liveTargetVersion` is Path of Building 2's marker for the format of new build files, not a " +
      "game version; ignore it when you name the version.",
  };
}

export function getRulesTool(deps: ToolDeps): Tool {
  return {
    name: "get_rules",
    description:
      "Gives the rules of the game as the pinned Path of Building 2 holds them, instead of guessing them: `numbersFor` says " +
      "which game version the rules are for (the newest tree version PoB2 knows and the game version of the campaign facts; " +
      "a build's own version is get_build's `treeVersion`) and what to say when the player asks about a later version; then the tree " +
      "versions, the highest level and the passive points a character has at it, the weapon set points each quest gives in " +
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
      return { numbersFor: numbersFor(answer.pack), ...answer.pack, ...engineFields(deps) };
    },
  };
}
