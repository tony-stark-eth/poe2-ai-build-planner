import { isMarkingLevel, MAX_PLAYER_LEVEL } from "../guide/blocks";
import { checkpointData, guidePages, guideSummary, summaryWithin } from "../guide/summary";
import { guideText } from "../guide/text";
import { GUIDE_WAIT_SENTENCE } from "../guide/wait";
import { KIND_SENTENCE } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";
import { CALL_AGAIN_SENTENCE, onNudge, TOOL_WAIT_SECONDS } from "./waiting";

/** The longest `get_guide` waits for the run (see `TOOL_WAIT_SECONDS`); the desktop pipe itself gives up after 150 seconds. */
export const GUIDE_WAIT_SECONDS = TOOL_WAIT_SECONDS;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The leveling guide of the build on screen. Read-only: it never changes the build. Making it takes a few minutes, so a
 * call starts the run and waits for it (up to `GUIDE_WAIT_SECONDS`); a ready guide is answered short, one checkpoint
 * in full or one page of its text, never data and text together.
 */
export function getGuideTool(deps: ToolDeps): Tool {
  return {
    name: "get_guide",
    description:
      "Gives the leveling guide of the build on screen: the order in which to take the passive points from level 1 to the " +
      "build's level, with checkpoints at the ends of the acts (or every tenth level). " +
      GUIDE_WAIT_SENTENCE +
      " The call starts it and returns when the guide is ready or after 45 seconds, with the progress " +
      '{ status: "running", phase, done, total, note } if it is not ready yet (then call again; it keeps running). `phase` is ' +
      "the part being made (order: the order of the points; stand-in: the skills to play before the main skill; checkpoints: " +
      "the steps, each calculated in full), and `done` of `total` counts within that part only. " +
      CALL_AGAIN_SENTENCE +
      " `wait: false` " +
      'answers at once. A ready guide comes in three forms. (1) No input: { status: "ready", summary, parts }, the guide in ' +
      "short: per checkpoint the level, the points, the big nodes in order by name, the Support Gems, the helper skills that " +
      "are new or gone and the numbers, then the gear the numbers assume (`gear`: stat priorities, base and mods per slot, resistances against their caps), how to play and the assumptions; `parts` says how many checkpoints and pages " +
      "there are; a summary too long for one answer is shortened, and `shortened` says what it left out and where it is. Tell the player the summary in your own words and offer the full guide in the app (Leveling guide, copy as " +
      "text, save as PDF). (2) `checkpoint: n` (1 to the number of checkpoints): that checkpoint in full, as data (every " +
      "node with its kind, gear, quest rewards). (3) `page: n`: the guide as Markdown text, in pages of at most 12,000 " +
      "characters, with `page` and `pages`. Data and text never come together. Every number comes from Path of Building 2; " +
      "the model never calculates. " +
      KIND_SENTENCE +
      " A guide that was made for another build (the tree, main skill or gear changed since) is made again. Other answers: " +
      '{ status: "busy" } while Optimise or a skill ranking runs (try again after it ends), { status: "failed", message } and ' +
      '{ status: "superseded" } (the build changed during the run; the next call starts again). `restart: true` makes a new ' +
      'guide even when a fresh one exists. When the player names their level ("I am level 23", "I am at level 40"), pass it as ' +
      "`playerLevel`: the summary then answers `youAreHere` (the step the player is in and what the character should have by now) " +
      'and `page` gives the text with the steps marked "behind you" and "you are here". When the unique items were measured for the build (`get_uniques`), the text has the block "Unique items worth looking for" and the summary a short `uniques` part; else the summary says `uniques: { status: "not measured" }`. Without `playerLevel` the level ' +
      "stored with the open build is used, if there is one. The level only marks the guide; it never changes it. Does not change the build.",
    inputSchema: {
      type: "object",
      properties: {
        restart: {
          type: "boolean",
          description: "Make a new guide even when a fresh one exists.",
        },
        wait: {
          type: "boolean",
          description: "Wait for a running guide (default true). False answers at once with the progress.",
        },
        checkpoint: {
          type: "integer",
          minimum: 1,
          description: "One checkpoint in full, counted from 1. Not together with `page`.",
        },
        playerLevel: {
          type: "integer",
          minimum: 1,
          maximum: MAX_PLAYER_LEVEL,
          description:
            "The level of the player's character, 1 to 100. Pass it whenever the player names their level.",
        },
        page: {
          type: "integer",
          minimum: 1,
          description:
            "One page of the guide as Markdown text, counted from 1. Not together with `checkpoint`.",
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
      const checkpoint = input.checkpoint as number | undefined;
      const page = input.page as number | undefined;
      const given = input.playerLevel;
      if (
        given !== undefined &&
        !(Number.isInteger(given) && (given as number) >= 1 && (given as number) <= MAX_PLAYER_LEVEL)
      )
        throw new ToolError(
          `\`playerLevel\` is the level of the character, a whole number from 1 to ${MAX_PLAYER_LEVEL}.`,
        );
      const stored = deps.playerLevel?.get() ?? null;
      const level = given !== undefined ? (given as number) : stored;
      const marking = isMarkingLevel(level) ? level : null;
      if (checkpoint !== undefined && page !== undefined)
        throw new ToolError(
          "Ask for either `checkpoint` or `page`, not both: data and text never come together.",
        );
      const guide = deps.guide;
      /** The unique items measured for the build on screen, or null when there are none for it (then the guide has no block). */
      const findings = () => {
        const u = deps.uniques.state.peek();
        return u.kind === "ready" && !deps.uniques.stale.peek() ? u.findings : null;
      };
      const progress = (): JsonValue | null => {
        const s = guide.state.peek();
        return s.kind === "running"
          ? { status: "running", phase: s.phase, done: s.done, total: s.total, note: GUIDE_WAIT_SENTENCE }
          : null;
      };
      /** The answer for a ready guide in the form asked for. */
      const readyAnswer = (): JsonValue => {
        const s = guide.state.peek();
        if (s.kind !== "ready") return { status: "busy" };
        const found = findings();
        const pages = guidePages(
          marking === null && found === null
            ? s.text
            : guideText(s.guide, { playerLevel: marking, ...(found && { uniques: found }) }),
        );
        const count = s.guide.sections.length;
        if (checkpoint !== undefined) {
          if (checkpoint > count)
            throw new ToolError(`There are ${count} checkpoints; ask for a number from 1 to ${count}.`);
          return { status: "ready", checkpoint: checkpointData(s.guide, checkpoint) as JsonValue };
        }
        if (page !== undefined) {
          if (page > pages.length)
            throw new ToolError(
              `There are ${pages.length} pages; ask for a number from 1 to ${pages.length}.`,
            );
          return { status: "ready", page, pages: pages.length, text: pages[page - 1] ?? "" };
        }
        return {
          status: "ready",
          // shortened part by part when it would pass the answer limit (a guide with many steps and a measured gear plan)
          summary: summaryWithin(guideSummary(s.guide, marking, found)) as JsonValue,
          parts: { checkpoints: count, pages: pages.length },
        };
      };
      /** No guide to hand over: a finished guide of an older build asks for a new run, anything else is busy. */
      const noAnswer = (): JsonValue => {
        const s = guide.state.peek();
        return s.kind === "ready" && guide.stale.peek() ? { status: "superseded" } : { status: "busy" };
      };
      /** What the state says now; `start` lets it begin a run when there is none. */
      const answer = (start: boolean): JsonValue => {
        const s = guide.state.peek();
        if (s.kind === "running") return progress() as JsonValue;
        if (s.kind === "superseded") {
          guide.forgetOutcome();
          return { status: "superseded" };
        }
        if (s.kind === "failed") {
          guide.forgetOutcome();
          return { status: "failed", message: s.message };
        }
        if (s.kind === "ready" && !guide.stale.peek() && (!start || input.restart !== true))
          return readyAnswer();
        if (!start) return noAnswer();
        if (deps.optimise.phase.peek() === "running" || deps.rank.state.peek().kind === "running")
          return { status: "busy" };
        void guide.make();
        return progress() ?? noAnswer();
      };
      const first = answer(true);
      if (input.wait === false || (first as { status?: string }).status !== "running") return first;
      // The run is going: wait until it is no longer running, or until the time is up.
      await new Promise<void>((resolve) => {
        let done = false;
        let stop: (() => void) | null = null;
        let unhook: (() => void) | null = null;
        const finish = () => {
          if (done) return;
          done = true;
          stop?.();
          unhook?.();
          resolve();
        };
        stop = guide.state.subscribe((s) => {
          if (s.kind !== "running") finish();
        });
        if (done) stop();
        // another request ends the wait: the queue answers one request at a time
        else unhook = onNudge(finish);
        void (deps.sleep ?? defaultSleep)(GUIDE_WAIT_SECONDS * 1000).then(finish);
      });
      return answer(false);
    },
  };
}
