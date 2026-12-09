// best_build: the fixed rule "best build for a class" as a tool. It starts the run (or goes on with a run that is going or a
// kept one), waits for it up to `TOOL_WAIT_SECONDS`, and answers progress or the result. The steps are in `best/run.ts`.

import { BEST_BUILD_LEVEL, EHP_FLOOR, FINAL_COUNT, gainsSentence, PRESELECT_COUNT } from "../best/rule";
import type { BestResult } from "../best/run";
import { isUniquesVersion } from "../best/uniques";
import type { GearTier } from "../engine/protocol";
import { isMarkingLevel, MAX_PLAYER_LEVEL } from "../guide/blocks";
import { KIND_SENTENCE } from "./common";
import type { JsonValue } from "./schema";
import { WRITES } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";
import { onNudge, TOOL_WAIT_SECONDS } from "./waiting";
import { assistantOf, matchName, unknownName } from "./write-tools";

/** The longest the answer lists set-aside skills (name and reason code). */
const MAX_SET_ASIDE = 60;
const GEAR_TIERS = ["starter", "typical", "strong"];

/**
 * What a waiting assistant must know: the steps are not equal in length, so `done` of `total` says nothing about the time
 * left. In the third acceptance run an assistant read 0.6 of 22 after three minutes as "one to two hours" and gave up.
 * The seconds are measured ones (desktop, first run: ranking 290 s of 1,070 s).
 */
export const RUNNING_NOTE =
  "The steps are not equal in length: step 1, the ranking, alone takes about a quarter of the whole run, so do not " +
  "extrapolate from done and total. A first run takes about 20 minutes on a desktop computer and longer on a phone. " +
  "The run goes on between calls: keep calling until the status is ready, and tell the player how long it takes.";

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const round = (n: number | null): number | null => (n === null ? null : Math.round(n));

const gain = (now: number | null, was: number | null): number | null =>
  now === null || was === null || !(was > 0) ? null : Math.round((now / was - 1) * 1000) / 10;

/** The second version of the best build, named next to the plain one; absent for a result without the field. */
function uniquesJson(r: BestResult, stageRuns: boolean): JsonValue | undefined {
  const v = r.withUniques;
  const w = r.winner;
  if (!w) return undefined;
  if (v === undefined)
    return {
      available: false,
      why: stageRuns
        ? "The search for unique items is still running after the build above; ask again in a few minutes for the second version."
        : 'The search for unique items has not run for this result. The player can start it with the button "Try unique items" on the best-build screen.',
    };
  if (!isUniquesVersion(v)) return { available: false, why: v.none };
  return {
    available: true,
    name: v.buildName,
    items: v.items.map((i) => ({ slot: i.slot, name: i.name })),
    damage: round(v.figure),
    damageKind: v.damageKind,
    totalEhp: round(v.ehp),
    damageGainPercent: gain(v.figure, w.figure),
    survivalGainPercent: gain(v.ehp, w.ehp),
    note:
      "The build above wears assumed gear and needs no unique item. This version wears the unique items listed and is the same " +
      'build otherwise, searched again. The player takes it over with the button "Take over this version" on the best-build screen.',
  };
}

function resultJson(
  r: BestResult,
  dataNote: string | undefined,
  playerLevel: number | null,
  stageRuns: boolean,
): JsonValue {
  const w = r.winner;
  return {
    ...(dataNote && { dataNote }),
    status: "ready",
    className: r.className,
    gearTier: r.gearTier,
    level: r.level,
    build: w && {
      name: r.buildName,
      skill: w.name,
      ascendancy: w.ascendancy,
      damage: round(w.figure),
      damageKind: w.damageKind,
      totalEhp: round(w.ehp),
      saved: r.entryId !== null,
      ...(gainsSentence(w.gains) !== "" && { gains: w.gains ?? [], gainsNote: gainsSentence(w.gains) }),
    },
    ...(uniquesJson(r, stageRuns) !== undefined && { withUniques: uniquesJson(r, stageRuns) as JsonValue }),
    finalRound: r.final.map((f) => ({
      skill: f.name,
      ascendancy: f.ascendancy,
      damage: round(f.figure),
      damageKind: f.damageKind,
      totalEhp: round(f.ehp),
      chosen: w !== null && f.id === w.id && f.ascendancy === w.ascendancy,
      ...((f.gains?.length ?? 0) > 0 && { gains: f.gains ?? [] }),
      ...(f.error !== undefined && { error: f.error }),
    })),
    preselection: r.pre.map((p) => ({
      skill: p.name,
      damage: round(p.figure),
      damageKind: p.damageKind,
      ...((p.gains?.length ?? 0) > 0 && { gains: p.gains ?? [] }),
      ...(p.error !== undefined && { error: p.error }),
    })),
    setAside: r.setAside.slice(0, MAX_SET_ASIDE).map((s) => ({ skill: s.name, why: s.code })),
    ...(r.setAside.length > MAX_SET_ASIDE && { moreSetAside: r.setAside.length - MAX_SET_ASIDE }),
    skippedWithoutFigure: r.skipped,
    rule: {
      version: r.ruleVersion,
      level: r.level,
      preselected: PRESELECT_COUNT,
      finalists: FINAL_COUNT,
      ehpFloor: EHP_FLOOR,
    },
    cannotKnow:
      "The figure is for one target and assumes the skill works without preparation. It does not measure clear speed or feel.",
    ...(playerLevel !== null && { playerLevel }),
    next:
      w === null || r.entryId === null
        ? "No build was saved in the player's list. Do not call get_build or get_guide for this result; say so and ask again later."
        : (stageRuns
            ? "The build is saved in the player's list. The unique-items step is still working on its own copy, so wait for it to end before get_build or get_guide. "
            : "The build is saved in the player's list and open: ") +
          "get_build gives its numbers, get_guide makes the leveling guide" +
          (playerLevel === null
            ? "."
            : ` and marks the step of the player's level ${playerLevel} (the level is stored with the build, so call get_guide without it).`),
    seconds: r.seconds.total,
    source: {
      pobCommit: r.pob.commit,
      rulesId: r.pob.rulesId,
      appVersion: r.appVersion,
      // a result calculated in advance and taken over; absent when this device calculated it
      ...(r.source === "published" && { origin: "published" }),
    },
  };
}

export function bestBuildTool(deps: ToolDeps): Tool {
  /** The level named in a call whose run has not ended yet; it goes to the build the run makes. */
  let pendingLevel: { className: string; gearTier: GearTier; level: number } | null = null;
  return {
    name: "best_build",
    description:
      "The best build for a class by a FIXED, documented rule over the engine's numbers: the same build on every run and every " +
      `device. It ranks the usable skills (empty tree, level ${BEST_BUILD_LEVEL}), sets aside skills that do not fit the class's ` +
      "attributes, need preparation (a corpse, a usage condition, charges required, a combo, rage, a warcry, a listed condition) or hit one enemy at a time, " +
      `builds the first ${PRESELECT_COUNT} candidates with a short tree fill, then the best ${FINAL_COUNT} as every ascendancy of the class ` +
      "with the full Optimise and Apply, and chooses the highest damage among the builds with at least " +
      `${Math.round(EHP_FLOOR * 100)} per cent of the median effective hit points of that round. The winner is saved as ONE new build in the player's list ` +
      "and opened (the build that was open stays as it was). " +
      KIND_SENTENCE +
      " A skill that only gains from something (charges, channelling, a shield) stays a candidate and carries `gains`: its figure is the plain use. The rule cannot know: the figure is for one target and assumes the skill works without preparation; it does not measure clear " +
      "speed or feel. You may deviate from its choice with reasons: the table of the final round and the set-aside list are in the answer. " +
      "Input: className (required), gearTier (default typical), playerLevel (optional: when the player names the level their character has, pass it; it is stored with the build and get_guide then marks where they stand). A first run takes about 20 minutes on a desktop computer (the " +
      "steps are not equal in length; the ranking alone is a quarter of it): the call waits up to " +
      `${TOOL_WAIT_SECONDS} seconds and then answers { status: "running", step, done, total, leader, note }, where \`done\` of ` +
      "`total` counts the steps of the rule and `leader` is the best finished build of the final round so far (null before); " +
      "keep calling until it is ready, it keeps " +
      "running between calls, and " +
      "a cancelled or interrupted run goes on from what it finished. A finished result is kept per game build, class and tier, so asking " +
      'again answers at once and opens the saved build. Answers { status: "ready", build, withUniques, finalRound, preselection, setAside, ... }; ' +
      "`withUniques` is the second version of the build: the same winner wearing the unique items that help it most (at most three), with the gain against `build` in per cent, or `available: false` and why. `build` stays the version without unique items, which every build can be played with; name both to the player. " +
      '{ status: "busy" } while Optimise, the leveling guide or a ranking runs, { status: "failed", message }. ' +
      "Next: get_guide for the leveling guide.",
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        className: { type: "string", minLength: 1, description: "The class, for example Witch." },
        gearTier: {
          type: "string",
          enum: GEAR_TIERS,
          description:
            "Assumed gear. Default typical. starter: what drops while levelling and in the first maps; typical: solid gear after some weeks, bought cheaply or crafted simply; strong: what characters at the top of the ladder wear. A guide or build says what each assumes.",
        },
        playerLevel: {
          type: "integer",
          minimum: 1,
          maximum: MAX_PLAYER_LEVEL,
          description:
            "The level of the player's character, 1 to 100. Pass it when the player names it; it is stored with the build that is made.",
        },
        wait: {
          type: "boolean",
          description: "Wait for a running run (default true). False answers at once with the progress.",
        },
      },
      required: ["className"],
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.graph()) throw new ToolError("The passive tree is not loaded yet.");
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so no build can be chosen.",
        );
      const given = input.playerLevel;
      if (given !== undefined) {
        if (!(Number.isInteger(given) && (given as number) >= 1 && (given as number) <= MAX_PLAYER_LEVEL))
          throw new ToolError(
            `\`playerLevel\` is the level of the character, a whole number from 1 to ${MAX_PLAYER_LEVEL}.`,
          );
      }
      const a = assistantOf(deps);
      const choices = await a.choices();
      if ("error" in choices) throw new ToolError(choices.error);
      const className = matchName(choices.classes, String(input.className));
      if (!className) throw unknownName("class", String(input.className), choices.classes);
      const request = { className, gearTier: (input.gearTier as GearTier | undefined) ?? "typical" };
      // bound to this request: a call for another build never reads it
      if (given !== undefined) pendingLevel = { ...request, level: given as number };
      const best = deps.best;
      // The rule needs the engine. Asking for the skills starts it and waits for the start, so that the
      // first call of a fresh app does not answer "the engine is not running".
      if (best.state.peek().kind !== "running") {
        const started = await a.skills();
        if ("error" in started) {
          pendingLevel = null;
          throw new ToolError(started.error);
        }
      }

      /** The level of this answer's build: stored with it when a call named one, else what the build already has. */
      const levelOf = async (entryId: string | null): Promise<number | null> => {
        if (entryId === null || !deps.playerLevel) return null;
        const level =
          pendingLevel && pendingLevel.className === className && pendingLevel.gearTier === request.gearTier
            ? pendingLevel.level
            : null;
        if (level === null) {
          const kept = deps.playerLevel.get();
          return isMarkingLevel(kept) ? kept : null;
        }
        pendingLevel = null;
        await deps.playerLevel.set(entryId, isMarkingLevel(level) ? level : null);
        return isMarkingLevel(level) ? level : null;
      };

      const answer = async (): Promise<JsonValue> => {
        const s = best.state.peek();
        if (s.kind === "running") {
          if (s.request.className !== className || s.request.gearTier !== request.gearTier)
            return {
              status: "busy",
              message: `A best-build run for ${s.request.className} is going. Ask again when it has ended.`,
            };
          return {
            status: "running",
            className,
            step: s.progress?.text ?? "Starting",
            note: RUNNING_NOTE,
            done: s.progress ? Math.round(s.progress.done * 10) / 10 : 0,
            total: s.progress?.total ?? 0,
            leader: s.progress?.leader
              ? {
                  skill: s.progress.leader.skill,
                  ascendancy: s.progress.leader.ascendancy,
                  damage: Math.round(s.progress.leader.compare),
                }
              : null,
          };
        }
        if (s.kind === "failed") {
          best.forgetOutcome();
          return { status: "failed", message: s.message };
        }
        if (
          s.kind === "ready" &&
          s.request.className === className &&
          s.request.gearTier === request.gearTier
        )
          return resultJson(
            s.result,
            deps.dataNote,
            await levelOf(s.result.entryId),
            s.uniques !== undefined,
          );
        return { status: "failed", message: "The run was stopped. Ask again to go on." };
      };

      if (best.start(request) === "busy") {
        const s = best.state.peek();
        // no run takes the level: a later call for the same class must not find it
        if (
          !(
            s.kind === "running" &&
            s.request.className === className &&
            s.request.gearTier === request.gearTier
          )
        )
          pendingLevel = null;
        if (s.kind === "running")
          return {
            status: "busy",
            message: `A best-build run for ${s.request.className} is going. Ask again when it has ended.`,
          };
        return { status: "busy", message: best.busyReason() };
      }
      if (input.wait === false || best.state.peek().kind !== "running") return await answer();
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
        stop = best.state.subscribe((s) => {
          if (s.kind !== "running") finish();
        });
        if (done) stop();
        // another request ends the wait: the queue answers one request at a time
        else unhook = onNudge(finish);
        void (deps.sleep ?? defaultSleep)(TOOL_WAIT_SECONDS * 1000).then(finish);
      });
      return await answer();
    },
  };
}
