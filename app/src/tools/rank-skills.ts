import { type RankRequest, type RankRow, rankKey } from "../engine/rank-session";
import { KIND_SENTENCE } from "./common";
import { type JsonValue, READS } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";
import { CALL_AGAIN_SENTENCE, onNudge, TOOL_WAIT_SECONDS } from "./waiting";
import { matchName, norm, unknownName } from "./write-tools";

/** The longest `rank_skills` waits for the run (see `TOOL_WAIT_SECONDS`); the desktop pipe itself gives up after 150 seconds. */
export const RANK_WAIT_SECONDS = TOOL_WAIT_SECONDS;
export const RANK_TOP_DEFAULT = 30;
export const RANK_TOP_MAX = 60;
export const RANK_SKILLS_MAX = 20;

const KINDS = ["hit", "damage over time", "per minion"];
const GEAR_TIERS = ["starter", "typical", "strong"];

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The number the list is sorted by: PoB2's Full DPS with all minions out where there is one, else the damage figure. */
const sortFigure = (r: RankRow): number => r.allMinions ?? r.figure;

function rowJson(r: RankRow, withDescription: boolean): { [key: string]: JsonValue } {
  return {
    skill: r.name,
    damage: Math.round(r.figure),
    damageKind: r.damageKind,
    ...(r.minionLimit !== null && { minionLimit: r.minionLimit }),
    ...(r.castTime !== null && { castTime: Math.round(r.castTime * 100) / 100 }),
    ...(r.reach.length > 0 && { reach: r.reach }),
    ...(r.needs.length > 0 && { needs: r.needs }),
    ...(withDescription && r.description !== null && { description: r.description }),
    ...(r.allMinions !== null && { allMinions: Math.round(r.allMinions) }),
    totalEhp: r.ehp === null ? null : Math.round(r.ehp),
    weapon: r.weapon,
    role: r.role,
    gemType: r.gemType,
  };
}

function assumptions(supports: boolean, tier: string): string[] {
  return [
    "Every skill is calculated in a build made from nothing: an empty passive tree, so no passive points are spent.",
    `The gear is assumed gear of the "${tier}" tier, chosen by measurement for each skill.`,
    supports
      ? "Each skill has Support Gems, chosen by calculation (the full build)."
      : "No Support Gems; the order stays close to the full build, but the figures are lower.",
    "No helper skills (curses, marks, buffs).",
    "A figure of kind per minion is one minion's damage; `allMinions` is Path of Building's Full DPS with all minions out (up to `minionLimit`).",
    "A filled passive tree multiplies the damage by about 4 to 13 times depending on the skill, so close neighbours can swap places; use the ranking to pick candidates, then compare them with create_build and optimise.",
    "A warcry or buff with a figure shows the attack it empowers (the row's role says so).",
  ];
}

/**
 * Every usable skill of a class and level with the numbers the engine calculates for a build made from nothing. Read-only: it
 * never changes the build on screen or the library. A full ranking takes minutes, so a call starts the run and waits for it
 * (up to `RANK_WAIT_SECONDS`); a finished ranking is kept and answers at once.
 */
export function rankSkillsTool(deps: ToolDeps): Tool {
  return {
    name: "rank_skills",
    description:
      "Ranks the skills of the game by damage for a class and a level, measured by the engine instead of remembered: every " +
      "usable skill is calculated in a build made from nothing (empty passive tree, assumed gear of the tier, no Support Gems, no " +
      "helper skills), with its damage figure, kind, total effective hit points, the weapon the gear assumed, the skill's role and gem type. " +
      "For a minion skill with a limit the row also has `allMinions`, Path of Building's Full DPS with all minions out. " +
      `Use it to choose candidates on measured ground: take the best few, make each with create_build, run optimise on each and ` +
      "compare the results; the empty tree is a filter, not the final order (a filled tree multiplies the damage by about 4 to 13 times " +
      "depending on the skill). " +
      KIND_SENTENCE +
      " A warcry or buff with a figure shows the attack it empowers (the row's role says so). " +
      "A figure assumes one target and that what the skill needs is there. Every row has `castTime` (seconds for one use), `reach` " +
      "(area, chain, projectile) and `needs` (a corpse, a status to consume, charges, a channel, ...); read `needs` and the description " +
      "(in the rows when `skills` is named) before choosing: a skill that needs preparation deals its figure less often. " +
      "Input: className and level (required), gearTier (default typical), `kind` to show one kind only, `top` (default 30, at most 60), " +
      `\`skills\` (up to ${RANK_SKILLS_MAX} skill names: rank only these; then \`supports: true\` measures them with Support Gems, the full build). ` +
      "A full ranking takes about a minute or two on a desktop (more on a phone): the call waits up to 45 seconds and then answers " +
      '{ status: "running", done, total, note }, where `done` of `total` counts the skills measured; call again, it keeps running. ' +
      CALL_AGAIN_SENTENCE +
      " `wait: false` answers at once. A finished ranking is kept per class, level and gear tier, " +
      'so asking again answers at once. Answers { status: "ready", className, level, gearTier, total, shown, skills, assumptions }, sorted ' +
      'highest first; { status: "busy" } while Optimise or the leveling guide runs (try again after it ends), { status: "failed", message }. ' +
      "Does not change the build on screen.",
    annotations: READS,
    inputSchema: {
      type: "object",
      properties: {
        className: { type: "string", minLength: 1, description: "The class, for example Witch." },
        level: { type: "integer", minimum: 1, maximum: 100, description: "The character level, 1 to 100." },
        gearTier: {
          type: "string",
          enum: GEAR_TIERS,
          description:
            "Assumed gear. Default typical. starter: what drops while levelling and in the first maps; typical: solid gear after some weeks, bought cheaply or crafted simply; strong: what characters at the top of the ladder wear. A guide or build says what each assumes.",
        },
        kind: {
          type: "string",
          enum: KINDS,
          description:
            'Show only skills whose figure is of this kind: "hit", "damage over time" or "per minion".',
        },
        top: {
          type: "integer",
          minimum: 1,
          maximum: RANK_TOP_MAX,
          description: `How many rows to answer, best first. Default ${RANK_TOP_DEFAULT}, at most ${RANK_TOP_MAX}.`,
        },
        skills: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          maxItems: RANK_SKILLS_MAX,
          description: `Rank only these skills, by name (up to ${RANK_SKILLS_MAX}).`,
        },
        supports: {
          type: "boolean",
          description: "Measure with Support Gems (the full build). Only together with `skills`.",
        },
        wait: {
          type: "boolean",
          description: "Wait for a running ranking (default true). False answers at once with the progress.",
        },
      },
      required: ["className", "level"],
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.graph()) throw new ToolError("The passive tree is not loaded yet.");
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so no skills can be ranked.",
        );
      const a = deps.assistant;
      if (!a) throw new ToolError("This version of the planner cannot rank skills.");
      const choices = await a.choices();
      if ("error" in choices) throw new ToolError(choices.error);
      const className = matchName(choices.classes, String(input.className));
      if (!className) throw unknownName("class", String(input.className), choices.classes);
      const typedSkills = input.skills as string[] | undefined;
      if (input.supports === true && !typedSkills)
        throw new ToolError(
          "`supports: true` is only allowed together with `skills`: measuring every skill with Support Gems takes too long. Name up to 20 skills, or leave `supports` out.",
        );
      let skillIds: string[] | null = null;
      if (typedSkills) {
        const all = await a.skills();
        if ("error" in all) throw new ToolError(all.error);
        skillIds = [];
        for (const typed of typedSkills) {
          const skill = all.find((s) => norm(s.name) === norm(typed) || s.id === typed.trim());
          if (!skill) {
            const near = all.filter((s) => norm(s.name).includes(norm(typed))).map((s) => s.name);
            throw unknownName("skill", typed, near.length > 0 ? near : all.map((s) => s.name));
          }
          if (!skillIds.includes(skill.id)) {
            skillIds.push(skill.id);
          }
        }
      }
      const rules = await deps.rules();
      if ("error" in rules) throw new ToolError(rules.error);
      const gearTier = (input.gearTier as RankRequest["gearTier"] | undefined) ?? "typical";
      const request: RankRequest = {
        className,
        level: Number(input.level),
        gearTier,
        rulesId: rules.pack.rulesId,
        skillIds,
        supports: input.supports === true,
      };
      const key = rankKey(deps.pobCommit, request);
      const rank = deps.rank;

      const progress = (): JsonValue | null => {
        const s = rank.state.peek();
        return s.kind === "running"
          ? {
              status: "running",
              className: s.className,
              level: s.level,
              done: s.done,
              total: s.total,
              note: CALL_AGAIN_SENTENCE,
            }
          : null;
      };
      const answer = (): JsonValue => {
        const s = rank.state.peek();
        if (s.kind === "running") {
          if (s.key !== key)
            return {
              status: "busy",
              message: `A ranking for ${s.className} at level ${s.level} is running. Ask again when it has ended.`,
            };
          return progress() as JsonValue;
        }
        if (s.kind === "failed") {
          rank.forgetOutcome();
          return { status: "failed", message: s.message };
        }
        if (s.kind !== "ready" || s.key !== key)
          return { status: "failed", message: "The ranking was stopped. Ask again to start it." };
        const ranked = s.result.rows.filter((r) => r.figure > 0);
        const kind = input.kind as string | undefined;
        const kept = (kind ? ranked.filter((r) => r.damageKind === kind) : ranked).sort(
          (x, y) => sortFigure(y) - sortFigure(x) || x.name.localeCompare(y.name),
        );
        const top = typeof input.top === "number" ? input.top : RANK_TOP_DEFAULT;
        const shown = kept.slice(0, top);
        const without = s.result.rows.filter((r) => r.figure <= 0).map((r) => r.name);
        return {
          status: "ready",
          ...(rules.pack.dataNote && { dataNote: rules.pack.dataNote }),
          className,
          level: request.level,
          gearTier,
          total: kept.length,
          shown: shown.length,
          skills: shown.map((r) => rowJson(r, typedSkills !== undefined)),
          ...(typedSkills && without.length > 0 && { withoutFigure: without }),
          assumptions: assumptions(request.supports, gearTier),
        };
      };

      const started = await rank.start(request);
      if (started === "busy") {
        const s = rank.state.peek();
        if (s.kind === "running" && s.key !== key)
          return {
            status: "busy",
            message: `A ranking for ${s.className} at level ${s.level} is running. Ask again when it has ended.`,
          };
        return { status: "busy" };
      }
      if (input.wait === false || rank.state.peek().kind !== "running") return answer();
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
        stop = rank.state.subscribe((s) => {
          if (s.kind !== "running") finish();
        });
        if (done) stop();
        // another request ends the wait: the queue answers one request at a time
        else unhook = onNudge(finish);
        void (deps.sleep ?? defaultSleep)(RANK_WAIT_SECONDS * 1000).then(finish);
      });
      return answer();
    },
  };
}
