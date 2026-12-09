import type { UniqueFindings, UniqueRow } from "../engine/unique-find";
import { damageFields, KIND_SENTENCE } from "./common";
import { type JsonValue, READS } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";
import { CALL_AGAIN_SENTENCE, onNudge, TOOL_WAIT_SECONDS } from "./waiting";

/** The longest `get_uniques` waits for the run (see `TOOL_WAIT_SECONDS`). */
export const UNIQUES_WAIT_SECONDS = TOOL_WAIT_SECONDS;

/**
 * Lines Path of Building does not calculate that one row lists, and the longest a line is (the rest is cut with "..."). When
 * the whole answer would pass `ANSWER_BUDGET` characters the rows list fewer lines (these steps, down to none) and say how many
 * they left out; the answer stays under `MAX_ANSWER_CHARS` whatever the engine said.
 */
const LINE_STEPS = [10, 5, 3, 2, 1, 0];
const MAX_LINE_CHARS = 240;
const ANSWER_BUDGET = 17000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const percent = (ratio: number | null): number | null =>
  ratio === null ? null : Math.round(ratio * 1000) / 10;

const cut = (line: string): string =>
  line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS - 3)}...` : line;

function rowJson(r: UniqueRow, maxLines: number): { [key: string]: JsonValue } {
  const lines = r.notCalculated.slice(0, maxLines).map(cut);
  return {
    slot: r.slot,
    name: r.name,
    base: r.base,
    levelRequirement: r.levelRequirement,
    verdict: r.verdict,
    damageChangePercent: percent(r.damageChange),
    survivalChangePercent: percent(r.survivalChange),
    ...(r.numbers && {
      numbers: { damage: r.numbers.damage, life: r.numbers.life, totalEhp: r.numbers.totalEhp },
    }),
    ...(r.resistances.length > 0 && {
      resistances: r.resistances.map((x) => ({
        element: x.element,
        resist: x.resist,
        cap: x.cap,
        atCap: x.atCap,
      })),
    }),
    notCalculated: lines,
    ...(r.notCalculated.length > maxLines && { notCalculatedMore: r.notCalculated.length - maxLines }),
    grantsSkill: r.grantsSkill,
    unmetAttributes: r.unmetAttributes.map((u) => ({
      attribute: u.attribute,
      required: u.required,
      have: u.have,
    })),
    ...(r.error !== undefined && { error: r.error }),
  };
}

function assumptions(f: UniqueFindings): string[] {
  return [
    `The build is the build on screen at level ${f.level} with assumed gear of the "${f.tier}" tier: every row is the build calculated again with that one item worn in its place (gear, Support Gems and helper skills chosen again around it) and compared with the numbers the build shows now.`,
    "Only a few items per place were calculated: the first stage measured every item that fits, the best by damage and by survival were fitted. An item that is not in the list was not better in that first stage.",
    "Each item is calculated with the middle of its value ranges and the variant Path of Building 2 chooses by default.",
    "`notCalculated` lines are effects Path of Building 2 does not calculate: the numbers leave them out. Say so when you recommend the item. `grantsSkill` is a skill the item gives; the numbers leave out what it does.",
    "`unmetAttributes` are attributes the build lacks for the item.",
    "A unique item is a find, not a plan: the build is fine without any of them.",
  ];
}

/**
 * The unique items worth wearing for the build on screen, measured. Read-only: it never changes the build. The run takes
 * minutes, so a call starts it and waits (up to `UNIQUES_WAIT_SECONDS`); finished findings are kept per build and answer at once.
 */
export function getUniquesTool(deps: ToolDeps): Tool {
  return {
    name: "get_uniques",
    description:
      "Finds the unique items worth wearing for the build on screen, measured on this build by the engine instead of remembered. " +
      "First every unique item that fits a place is calculated alone, then the most promising few per place are fitted: the build is " +
      "calculated again with the item worn (gear, Support Gems and helper skills chosen again around it) and compared with the numbers the build shows now. " +
      "Each row has the slot, name, base, the character level it needs, a verdict (`better`: more damage and about as much survival, or more survival and about as much damage; " +
      "`trade`: much more damage for clearly less survival; `attributes`: it would help, but the build lacks Strength, Dexterity or Intelligence for it (`unmetAttributes`), so the character cannot wear it until the tree gives them (wear it with `set_unique`, then `optimise` can change attribute nodes the build already has to the missing attribute when another attribute has points to spare); `no`), the change in damage and in survival in percent, the numbers " +
      "after wearing it (`numbers`: damage, life, total effective hit points) and the three resistances against their caps. " +
      "A row's numbers are exactly what the build shows after `set_unique` with that slot and name; the model never calculates them. " +
      "`notCalculated` lists the lines of the item Path of Building does not calculate: those effects are NOT in the numbers, so when you " +
      "recommend an item with such lines you must say that its numbers leave them out and name them. `grantsSkill` is a skill the item " +
      "gives, `unmetAttributes` the attributes the build lacks for it. " +
      "The answer also says what the build wears now (`wears`). Rows with verdict `no` are only counted unless `all: true`. " +
      KIND_SENTENCE +
      " The run takes about a minute or two on a desktop (more on a phone): the call waits up to 45 seconds and then answers " +
      '{ status: "running", phase, done, total, note }; call again, it keeps running. `phase` is measuring (every item alone) or ' +
      "fitting (the few most promising worn, each a calculation of the whole build), and `done` of `total` counts within that phase. " +
      CALL_AGAIN_SENTENCE +
      " `wait: false` answers at once. Findings are kept for the build " +
      "as it is; after any change of the build the next call measures again. " +
      'Answers { status: "ready", candidates, measured, wears, shown, rows, assumptions }; { status: "busy" } while Optimise, the leveling ' +
      'guide, a skill ranking or the best-build rule runs (try again after it ends); { status: "failed", message }. ' +
      "Only for a build the planner made (a build with its own items is refused with a sentence). Does not change the build; " +
      "wear an item with set_unique.",
    annotations: READS,
    inputSchema: {
      type: "object",
      properties: {
        all: {
          type: "boolean",
          description: "Also list the rows with verdict `no` (default: only their count).",
        },
        wait: {
          type: "boolean",
          description:
            "Wait for a running measurement (default true). False answers at once with the progress.",
        },
      },
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.graph()) throw new ToolError("The passive tree is not loaded yet.");
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so no unique items can be measured.",
        );
      if (!deps.stats())
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError(
          "The build is still being made: its gear and gems are being chosen. Ask again in a moment.",
        );
      const uniques = deps.uniques;

      const progress = (): JsonValue | null => {
        const s = uniques.state.peek();
        return s.kind === "running"
          ? { status: "running", phase: s.phase, done: s.done, total: s.total, note: CALL_AGAIN_SENTENCE }
          : null;
      };
      const answer = (): JsonValue => {
        const s = uniques.state.peek();
        if (s.kind === "running") return progress() as JsonValue;
        if (s.kind === "failed") {
          uniques.forgetOutcome();
          return { status: "failed", message: s.message };
        }
        if (s.kind === "superseded") {
          uniques.forgetOutcome();
          return {
            status: "failed",
            message:
              "The build changed while the unique items were measured. Ask again to measure the build as it is now.",
          };
        }
        if (s.kind !== "ready" || uniques.stale.peek())
          return { status: "failed", message: "The measurement was stopped. Ask again to start it." };
        const f = s.findings;
        const shown = f.rows.filter((r) => input.all === true || r.verdict !== "no");
        const hidden = f.rows.length - shown.length;
        const worn = uniques.wears();
        const make = (maxLines: number): JsonValue => ({
          status: "ready",
          ...(deps.dataNote && { dataNote: deps.dataNote }),
          level: f.level,
          gearTier: f.tier,
          ...damageFields(deps.stats()),
          now: { damage: f.header.damage, totalEhp: f.header.totalEhp },
          wears: worn.map((w) => ({
            slot: w.slot,
            name: w.name,
            base: w.base,
            levelRequirement: w.levelRequirement,
            worn: w.worn,
            notCalculated: w.notCalculated.slice(0, maxLines).map(cut),
            ...(w.notCalculated.length > maxLines && {
              notCalculatedMore: w.notCalculated.length - maxLines,
            }),
            grantsSkill: w.grantsSkill,
          })),
          candidates: f.candidates,
          measured: f.measured,
          shown: shown.length,
          ...(hidden > 0 && { verdictNo: hidden }),
          rows: shown.map((r) => rowJson(r, maxLines)),
          assumptions: assumptions(f),
        });
        // fewer lines per row until the answer fits, so that it never passes the limit of an answer
        for (const maxLines of LINE_STEPS) {
          const answer = make(maxLines);
          if (JSON.stringify(answer).length <= ANSWER_BUDGET || maxLines === 0) return answer;
        }
        return make(0);
      };

      const started = await uniques.start();
      if (started === "busy")
        return {
          status: "busy",
          message:
            "Optimise, the leveling guide, a skill ranking or the best-build rule is running, or the unique items are being measured for another build. Ask again when it has ended.",
        };
      if (typeof started === "object") throw new ToolError(started.refused);
      if (input.wait === false || uniques.state.peek().kind !== "running") return answer();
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
        stop = uniques.state.subscribe((s) => {
          if (s.kind !== "running") finish();
        });
        if (done) stop();
        // another request ends the wait: the queue answers one request at a time
        else unhook = onNudge(finish);
        void (deps.sleep ?? defaultSleep)(UNIQUES_WAIT_SECONDS * 1000).then(finish);
      });
      return answer();
    },
  };
}
