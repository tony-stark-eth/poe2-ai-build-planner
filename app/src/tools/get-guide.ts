import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

/**
 * The leveling guide of the build on screen. Read-only: it never changes the build. Making it takes about a minute, so a
 * call starts the run and answers its progress; a later call answers the guide.
 */
export function getGuideTool(deps: ToolDeps): Tool {
  return {
    name: "get_guide",
    description:
      "Gives the leveling guide of the build on screen: the order in which to take the passive points from level 1 to the " +
      "build's level, checkpoints at the ends of the acts (or every tenth level), at each of them the points to spend, the nodes " +
      "to take in order, the support gems, the numbers the build has there (damage, life, resistances with the penalty of the " +
      "act) and the quest rewards. Every number comes from Path of Building 2; the model never calculates. Making the guide " +
      'takes about a minute: the first call starts it and answers { status: "running", phase, done, total } (phase is ' +
      '"order" or "checkpoints"); call again later, with some wait in between, for the progress or for { status: "ready", ' +
      "guide, text } where `guide` is the data and `text` the same guide as Markdown, ready to show to the player. A " +
      "guide that was made for another build (the tree, main skill or gear changed since) is made again. Other answers: " +
      '{ status: "busy" } while Optimise runs (try again after it ends), { status: "failed", message } and ' +
      '{ status: "superseded" } (the build changed during the run; the next call starts again). `restart: true` makes a new ' +
      "guide even when a fresh one exists. Does not change the build.",
    inputSchema: {
      type: "object",
      properties: {
        restart: {
          type: "boolean",
          description: "Make a new guide even when a fresh one exists.",
        },
      },
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.graph() || !deps.build()) throw new ToolError("The passive tree is not loaded yet.");
      if (!deps.engineOn())
        throw new ToolError("The calculation engine is off for this game version, so there is no guide.");
      if (!deps.stats() || !deps.optimiseAvailable())
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      const guide = deps.guide;
      const progress = (): JsonValue | null => {
        const s = guide.state.peek();
        return s.kind === "running"
          ? { status: "running", phase: s.phase, done: s.done, total: s.total }
          : null;
      };
      const s = guide.state.peek();
      if (s.kind === "running") return progress();
      if (s.kind === "superseded") {
        guide.forgetOutcome();
        return { status: "superseded" };
      }
      if (s.kind === "failed") {
        guide.forgetOutcome();
        return { status: "failed", message: s.message };
      }
      if (s.kind === "ready" && !guide.stale.peek() && input.restart !== true)
        return { status: "ready", guide: s.guide as unknown as JsonValue, text: s.text };
      if (deps.optimise.phase.peek() === "running") return { status: "busy" };
      void guide.make();
      return progress() ?? { status: "busy" };
    },
  };
}
