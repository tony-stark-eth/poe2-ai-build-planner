import type { Stats } from "../engine/protocol";
import { attributeGaps } from "../optimizer/requirements";
import { barNumbers, damageFields, describeNodes, KIND_SENTENCE, skillUseOf, sourceLine } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

/** Why there are no numbers, in one sentence. */
function whyNoNumbers(deps: ToolDeps): string {
  if (!deps.engineOn())
    return "The calculation engine is off for this game version, so there are no numbers; only the tree is available.";
  switch (deps.engineKind()) {
    case "starting":
      return "The calculation engine is still starting. Ask again in a moment.";
    case "calculating":
      return "The build is being calculated. Ask again in a moment.";
    case "error":
      return "The engine could not calculate the build.";
    default:
      return "No build with numbers is loaded yet; the player has to import a build or make a new one first.";
  }
}

/** Which app and engine code calculated the answer: `appVersion` and `engineId` (left out when not known). */
export function engineFields(deps: Pick<ToolDeps, "appVersion" | "engineId">): { [key: string]: string } {
  const engineId = deps.engineId?.() ?? null;
  return {
    ...(deps.appVersion && { appVersion: deps.appVersion }),
    ...(engineId && { engineId }),
  };
}

const WEARS_LINES = 10;
const WEARS_LINE_CHARS = 240;

/** The unique items the build wears, as `get_uniques` names them; nothing for a build that wears none (its answer stays as it was). */
function wearsOf(deps: ToolDeps): { [key: string]: JsonValue } {
  const worn = deps.uniques?.wears() ?? [];
  if (worn.length === 0) return {};
  return {
    wears: worn.map((w) => ({
      slot: w.slot,
      name: w.name,
      base: w.base,
      levelRequirement: w.levelRequirement,
      worn: w.worn,
      notCalculated: w.notCalculated
        .slice(0, WEARS_LINES)
        .map((l) => (l.length > WEARS_LINE_CHARS ? `${l.slice(0, WEARS_LINE_CHARS - 1)}\u2026` : l)),
      ...(w.notCalculated.length > WEARS_LINES && {
        notCalculatedMore: w.notCalculated.length - WEARS_LINES,
      }),
      grantsSkill: w.grantsSkill,
    })),
  };
}

/** Strength, Dexterity and Intelligence the build has and the skill and the gear require, as the engine said it; `unmet` names the ones short. */
function attributesOf(stats: Stats | null): { [key: string]: JsonValue } {
  if (!stats) return {};
  const gaps = attributeGaps(stats);
  const one = (have: number | null, required: number | null, gap: number): JsonValue => ({
    have,
    required,
    missing: gap,
  });
  return {
    attributes: {
      strength: one(stats.Str, stats.ReqStr, gaps.str),
      dexterity: one(stats.Dex, stats.ReqDex, gaps.dex),
      intelligence: one(stats.Int, stats.ReqInt, gaps.int),
    },
  };
}

/** What `get_build` answers for the build on screen; the writing tools answer the same after a change. */
export function buildSummary(deps: ToolDeps): JsonValue {
  const graph = deps.graph();
  const build = deps.build();
  if (!graph || !build) throw new ToolError("The passive tree is not loaded yet.");
  const points = deps.points();
  const free = (used: number, max: number) => Math.max(0, max - used);
  const stats = deps.stats();
  const held = describeNodes(graph, build.allocated);
  const made = deps.made();
  return {
    ...(deps.dataNote && { dataNote: deps.dataNote }),
    class: graph.classes[build.classIndex]?.name ?? null,
    ascendancy: graph.ascendancies[build.ascendancyIndex]?.name ?? null,
    level: build.level,
    points: points
      ? {
          passive: {
            used: points.passive.used,
            available: free(points.passive.used, points.passive.max),
          },
          ascendancy: {
            used: points.ascendancy.used,
            available: free(points.ascendancy.used, points.ascendancy.max),
          },
        }
      : null,
    mainSkill: deps.mainSkill(),
    skillUse: skillUseOf(deps.skillUse?.() ?? null),
    gearTier: made?.gearTier ?? null,
    mainSkillGemLevel: made?.gemLevel ?? null,
    mainSkillSupports: made?.supports ?? null,
    helperSkills: made?.companions ?? null,
    ...(made?.trigger !== undefined &&
      made.trigger !== null && {
        triggerSkill: {
          name: made.trigger.name,
          gemLevel: made.trigger.gemLevel,
          damageOfItsOwn: made.trigger.figure,
          ...(made.trigger.supports !== undefined && {
            supportGems: made.trigger.supports.map((g) => ({ name: g.name, tier: g.tier })),
          }),
        },
      }),
    helperSkillsRejected: made?.companionsRejected ?? [],
    questRewardChoices: made?.questChoices ?? null,
    helperSkillsLeftOut: made?.companionsExcluded.map((x) => x.name) ?? [],
    ...wearsOf(deps),
    numbers: stats ? barNumbers(stats) : null,
    ...damageFields(stats),
    ...attributesOf(stats),
    numbersMissing: stats ? null : whyNoNumbers(deps),
    keystones: held.keystones,
    notables: held.notables,
    smallPassives: held.small,
    treeVersion: deps.treeVersion(),
    pobCommit: deps.pobCommit,
    ...engineFields(deps),
    source: sourceLine(deps),
  };
}

export function getBuildTool(deps: ToolDeps): Tool {
  return {
    name: "get_build",
    description:
      "Reads the build on screen: class, ascendancy, level, passive and ascendancy points used and still free, the main skill, " +
      "the numbers of the stats bar (damage, life, mana, energy shield, spirit, effective hit points, armour, evasion, resistances) " +
      "as Path of Building 2 calculated them, what the main skill needs and how it reaches enemies (`skillUse`: cast time, reach, needs such as a corpse or charges, its description), the keystones and notables the build holds by name (small passives only as a count), " +
      "the game version of the tree and the pinned Path of Building 2 commit. For a build made by New build it also says the gear " +
      "tier, the main skill's gem level and support gems (each support gem's `adds` is the fraction the damage figure gains with it, the other gems in place, measured while choosing and before helper skills; absent for a build made before; the fractions do not add up), the helper skills the planner chose (name, role, gem level, Spirit, gain " +
      "as a fraction of the damage figure) and the ones it rejected with the reason, and the quest rewards with a choice (`questRewardChoices`: the quest's key, the option taken or null, why: damage or survival); these are null or empty for any other build. A build that wears unique items (`set_unique`) also answers `wears`, as `get_uniques` names them. When the main skill needs another skill (Raging Spirits needs a Fire Spell), `triggerSkill` names the one the planner chose and its Support Gems (`supportGems`: name, tier). " +
      "`attributes` says per attribute (strength, dexterity, intelligence) what the build has, what the skill and the worn gear require and how much is missing. " +
      "The numbers are null, with a sentence saying why, " +
      "when the engine is off or no build with numbers is loaded. Takes no input. Read this first; never estimate numbers yourself. " +
      "For what a level gives (points, quest rewards, gem and support requirements) ask get_rules, not your memory. " +
      "`treeVersion` is the game version of the tree on screen, and the numbers are for it: the planner has no data for a " +
      "later game version, so when the player asks about one, say so (get_rules' `numbersFor` names the newest version " +
      "Path of Building 2 knows). " +
      KIND_SENTENCE,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError("The numbers are being calculated again after a change. Ask again in a moment.");
      return buildSummary(deps);
    },
  };
}
