import type { NodeKind } from "../data/tree-format";
import { damageFigure } from "../engine/figure";
import { sha256Hex } from "../engine/files";
import type { HeldNeeds } from "../engine/needs";
import type {
  Attribute,
  CheckpointInfo,
  CheckpointRequest,
  ChosenSupport,
  ChosenTrigger,
  GearItem,
  GearTier,
  MaxHit,
  QuestChoice,
  RefusedCompanion,
  Stats,
  UniqueWear,
} from "../engine/protocol";
import type { RulesData } from "../engine/rules-pack";
import type { CampaignFile } from "../rules/campaign";
import { formatWholeNumber } from "./blocks";
import type { Checkpoint, MapsStart, PointsAtLevel } from "./checkpoints";
import { fitRequest } from "./fit";
import { type GuideGear, gearOf, maxHitAssumptions, maxHitLine, type StepGear, stepGear } from "./gear";
import { nodesForPoints, pointsOfNodes } from "./order-points";
import { MINION_SENTENCE, playRank, roleSentence, triggerSentence } from "./roles";
import { lastStepIn, type SpanSupport, type StandInSpan, standInAt, supportSocketsAt } from "./stand-in";

/** The format of the guide's text and data; one constant, shown in the technical list (37: a node that changes with the class names the class's variant, from PoB2 at run time; 35: the line about assumed ascendancy points stands right under the step's points and says it is an assumption; 34: survival for hit points and no space before %; 33: the "more points" note counts the nodes the order did not place). */
export const GUIDE_FORMAT = 37;

/** A node of the order: PoB2's node id, the name and kind from the tree, and the attribute choice if the node has one. */
export type OrderNode = {
  id: number;
  name: string;
  kind: NodeKind;
  attribute?: Attribute;
  /** True for a node that costs no point (the option of a multiple-choice node): Path of Building does not count it. Absent: it costs one. */
  free?: true;
};

/** The order of the points as three lists of nodes in click order (all steps of the order laid one after another). */
export type GuideOrder = {
  passive: OrderNode[];
  ascendancy: OrderNode[];
  /** Nodes the order does not place (weapon set nodes, loose nodes). They belong to the last checkpoint only. */
  notOrdered: OrderNode[];
};

/**
 * What the guide reads of the `rules` answer: `RulesData` plus the parts that are only shown (quest texts, the resistance
 * penalty per act). The extra fields are optional because the guide must work with the part `RulesData` names.
 */
export type GuideRules = {
  levels: RulesData["levels"];
  questRewards: {
    entries: Array<
      RulesData["questRewards"]["entries"][number] & {
        area?: string | null;
        info?: string | null;
        description?: string | null;
        reward?: string | null;
        options?: string[] | null;
        key?: string | null;
      }
    >;
  };
  resistancePenalty?: { entries: Array<{ index: number; label: string; penalty: number }> };
};

export type GuidePack = {
  gameVersion: string | null;
  pobCommit: string;
  upstreamCommit: string;
  rulesId: string;
  campaignId: string | null;
  /** The version of the app that made the guide. */
  appVersion: string;
  /** The id of the engine code (our own Lua files) that calculated it. */
  engineId: string;
  /** The manifest's warning about the pinned data, when it has one. */
  dataNote?: string;
  rules: GuideRules;
  campaign: CampaignFile | null;
};

export type GuideBuild = {
  className: string;
  ascendancyName: string;
  level: number;
  skill: { id: string; name: string } | null;
  gearTier: GearTier | null;
  /** Support Gem ids that are never chosen. */
  exclude: string[];
  goal: string;
  /**
   * Helper skills: null when the build on screen has none (the guide calculates without them); else the gem ids of the helper
   * skills the player left out, which hold for every checkpoint, and `use`, the helper skills of the finished build in their
   * order. Each step takes from `use` what it can carry; without `use` every step chooses its own.
   */
  companions?: { exclude: string[]; use?: string[] } | null;
  /**
   * What the main skill needs of another skill the player uses (its fact's `needs`): every step that is calculated with the
   * main skill asks the engine to choose that skill, and the guide names it. Absent or null: the main skill needs none.
   */
  needs?: HeldNeeds | null;
  /**
   * The quest rewards with a choice that the finished build took (the choice of the fit of the build on screen). Every step but
   * the last applies them (those within its level); the last chooses on its own and so equals the build on screen. Absent:
   * every step chooses its own.
   */
  questChoices?: QuestChoice[];
  /**
   * The unique items the build on screen wears (`AssumedGear.uniques`), sent with every checkpoint so that the last step equals
   * the build on screen. Absent or empty: the planner's rare gear. A step calculated with a stand-in skill leaves them out.
   */
  uniques?: UniqueWear[];
};

/** What `skillRules` says of a skill that the guide shows: its role and PoB2's description text (null when none). */
export type SkillText = { role: string; description: string | null };

export type GuideInput = {
  pack: GuidePack;
  build: GuideBuild;
  inputId: string;
  order: GuideOrder;
  checkpoints: Checkpoint[];
  /** Same index as `checkpoints`. */
  points: PointsAtLevel[];
  /** Same index as `checkpoints`; null for an imported build with its own items (order only, no numbers). */
  answers: CheckpointInfo[] | null;
  /**
   * The passive and ascendancy points a character has at every level from 1 (index 0) to the build's level, from the same rules
   * and campaign facts as `points`. Absent: the guide cannot say what a character has at a level between two checkpoints.
   */
  pointsByLevel?: readonly { passive: number; ascendancy: number }[];
  /** The level from which the skill can be used (`skillRules`); null when unknown. */
  skillUsableFrom: number | null;
  /** By gem id: the role and description of the main skill and of the last checkpoint's helper skills. Read at run time. */
  skillTexts?: Record<string, SkillText>;
  /**
   * The skills the steps before the main skill can be used are calculated with (`chooseStandIn`), in level order; each step
   * inside a span carries that skill as `main skill` in its request (`guideRequests`). Absent or empty: every step uses the main skill.
   */
  standIn?: readonly StandInSpan[];
  /**
   * The bigger nodes of the build's ascendancy that the tree does not have, with the stat lines the tree shows (`makeGuide`
   * reads them from the tree graph). Present only for a build the planner made; absent: the guide says nothing of free points.
   */
  ascendancyLeft?: readonly AscendancyLeftNode[];
  /**
   * The Support Gems of the spans in `standIn` that hold no guide step, by the span's index in `standIn`: one calculation each
   * (`spansToCalculate`). A span that holds a step takes that step's Support Gems. Absent: spans carry no Support Gems.
   */
  standInSupports?: Readonly<Record<number, readonly SpanSupport[]>>;
};

/** A bigger ascendancy node the finished build does not have: its name, its kind and the text the tree shows. */
export type AscendancyLeftNode = { name: string; kind: NodeKind; stats: string[] };

/** The ascendancy points the finished build leaves unspent, and the bigger nodes of its ascendancy it does not have. */
export type FreeAscendancy = { free: number; nodes: AscendancyLeftNode[] };

/** The campaign facts' own sentences about where the first ascendancy points come from. */
export type AscendancyFacts = { first: string; entrance: string | null };

export type GuideHeader = {
  format: typeof GUIDE_FORMAT;
  gameVersion: string | null;
  pobCommit: string;
  upstreamCommit: string;
  rulesId: string;
  campaignId: string | null;
  appVersion: string;
  engineId: string;
  inputId: string;
  className: string;
  ascendancyName: string;
  skill: { id: string; name: string } | null;
  level: number;
  gearTier: GearTier | null;
  excludedSupports: string[];
  goal: string;
  /** Whether the guide was made with helper skills, and the ids of those the player left out (ascending). */
  helpers: boolean;
  excludedHelpers: string[];
  /** The warning about the pinned data; left out of the data when there is none, so a guide without one is unchanged. */
  dataNote?: string;
};

export type GuideQuestReward = {
  act: number;
  areaLevel: number;
  /** The place (PoB2's `Area`) and the giver or reward (`Info`); null when the rules do not say. */
  area: string | null;
  info: string | null;
  description: string | null;
  reward: string | null;
  options: string[];
  weaponSetPoints: number;
  /** What the engine took at this quest at this step: the option and why; null for a quest without a choice, or one the engine did not answer for. */
  choice?: {
    option: string | null;
    why: "damage" | "survival" | null;
    /** True when the engine tried the options of this quest and none changed damage or survival (the quest stays open on purpose). */
    open?: true;
  };
};

/** The skill that triggers the main skill at a step, as the engine chose it. */
export type GuideTrigger = Pick<ChosenTrigger, "id" | "name" | "gemLevel" | "supports">;

/** What the guide says about the skill the main skill needs; present when the main skill's fact has `needs`. */
export type GuideNeeds = {
  /** The main skill's name. */
  skill: string;
  verb: "cast" | "use";
  /** PoB2 skill type names the trigger skill carries. */
  types: string[];
  /** The fact's sentence. */
  statement: string;
  /** True when a Support Gem the planner holds a fact about is kept out of the trigger skill's Support Gems. */
  supportsLeftOut?: true;
};

export type GuideHelper = { id: string; name: string; role: string; gemLevel: number; spirit: number };

/** One step of "How to play". `role` is a helper's role, or "main". */
export type HowToPlayStep = {
  id: string;
  name: string;
  role: string;
  /** Spirit the skill reserves; 0 for none and for the main skill. */
  spirit: number;
  sentence: string;
  /** PoB2's description of the skill; null when PoB2 has none. */
  description: string | null;
};

export type SectionAnswer = {
  gemLevel: number;
  /** False when the damage figure must not be shown (the skill is disabled or gives 0). */
  skillUsable: boolean;
  supports: ChosenSupport[];
  /** By gem id, ascending, against the previous section. */
  supportsAdded: ChosenSupport[];
  supportsRemoved: ChosenSupport[];
  /** The helper skills at this checkpoint in the engine's order; null when the guide has none. */
  helpers: GuideHelper[] | null;
  /** Against the previous checkpoint, in the engine's order (the previous one's order for the gone). */
  helpersNew: GuideHelper[];
  helpersGone: GuideHelper[];
  /** The helper skills of the finished build the engine could not place at this step, with its reason (see `RefusedCompanion`). */
  helpersRefused: RefusedCompanion[];
  /**
   * The skill that triggers the main skill at this step: absent when the main skill needs none (or the step was calculated
   * with a stand-in); null when it needs one and none is usable at this level.
   */
  trigger?: GuideTrigger | null;
  /** True when the trigger skill is another one than at the step before (not at the first step with numbers). */
  triggerNew?: boolean;
  stats: Stats;
  gear: GearItem[];
  /** What to look for on gear at this step, from the step's own measured plan; absent when the step has no plan. */
  gearLook?: StepGear;
  /** The largest hit survived per damage type at this step; absent when the engine sent none. */
  maxHit?: MaxHit;
};

export type GuideSection = {
  label: string;
  level: number;
  /** What the rules give at this level. */
  points: { passive: number; ascendancy: number };
  /** What the build spends by this section (its tree); less than `points` when the build is short of them. */
  spent: { passive: number; ascendancy: number };
  /** Nodes since the previous checkpoint, in click order. */
  passiveNodes: OrderNode[];
  ascendancyNodes: OrderNode[];
  answer: SectionAnswer | null;
  questRewards: GuideQuestReward[];
  resistancePenalty: { label: string; penalty: number } | null;
  notes: string[];
  /** The stand-in skill this step was calculated with (before the main skill can be used); absent or null: the main skill. */
  standIn?: { id: string; name: string } | null;
  /** True at the first step that is calculated with the main skill after steps calculated with a stand-in. */
  mainFromHere?: boolean;
  /** Set at the step where maps start: the waystone tiers of the campaign facts. */
  maps?: MapsStart;
  /** The planner's assumptions about ascendancy points that are new at this step (the facts list the later trials as unconfirmed). */
  ascendancyAssumed?: string[];
};

/** One stretch of levels and the skill played in it; the main skill is the last one and runs to the build's level. */
export type GuideSkillSpan = {
  from: number;
  to: number;
  id: string;
  name: string;
  /**
   * The Support Gems the engine chose for this span's skill at the span's last level (a span that holds a guide step: that step's
   * Support Gems). Only on the spans before the main skill, and only when the engine answered.
   */
  supports?: SpanSupport[];
  /** How many support sockets the engine assumes at that level; null when the rules do not say. Present with `supports`. */
  supportSockets?: number | null;
};

export type Guide = {
  header: GuideHeader;
  assumptions: string[];
  sections: GuideSection[];
  notOrdered: OrderNode[];
  /** For the build on the highest level; null when the guide has neither helper skills nor a trigger skill. */
  howToPlay: HowToPlayStep[] | null;
  /** Present when the main skill needs another skill: the words the steps use for it. */
  needs?: GuideNeeds;
  /** The assumed gear of the last step with its measured plan; absent when the build has none (own items, no plan). */
  gear?: GuideGear;
  /** Which skill is played at which levels while leveling, the main skill last; absent or empty when the main skill is used from the start. */
  skillsWhileLeveling?: GuideSkillSpan[];
  /** The campaign facts' sentences about the first trial; absent when the facts hold none. */
  ascendancyFacts?: AscendancyFacts;
  /** Present when the finished build leaves ascendancy points unspent and the planner made it. */
  freeAscendancy?: FreeAscendancy;
  /** What a character has at each level from 1 (index 0) to the build's level; absent for a guide made without it. Data only: no text reads it unless a player level is given. */
  pointsByLevel?: { passive: number; ascendancy: number }[];
};

/** The part of a tree at a level: the node ids (ascending) and the attribute choices of exactly those nodes. */
export type TreeAtLevel = {
  /** How many nodes of each list the tree holds. */
  passiveCount: number;
  ascendancyCount: number;
  /** The points those nodes cost (fewer than the count where a node costs nothing). */
  passivePoints: number;
  ascendancyPoints: number;
  nodes: number[];
  attributeChoices: Record<string, Attribute>;
};

/**
 * The tree at a level: the first `min(points, length)` nodes of each list. The last checkpoint of a guide is the build's
 * full tree: all nodes of both lists and the nodes the order did not place.
 */
export function treeAtLevel(order: GuideOrder, points: PointsAtLevel, isLast: boolean): TreeAtLevel {
  // The last checkpoint is the build's full tree, whatever the rules give at its level.
  const passiveCount = isLast
    ? order.passive.length
    : nodesForPoints(order.passive, Math.max(0, points.passive));
  const ascendancyCount = isLast
    ? order.ascendancy.length
    : nodesForPoints(order.ascendancy, Math.max(0, points.ascendancy));
  const taken = [...order.passive.slice(0, passiveCount), ...order.ascendancy.slice(0, ascendancyCount)];
  if (isLast) taken.push(...order.notOrdered);
  const byId = [...taken].sort((a, b) => a.id - b.id);
  const attributeChoices: Record<string, Attribute> = {};
  for (const node of byId)
    if (node.attribute !== undefined) attributeChoices[String(node.id)] = node.attribute;
  return {
    passiveCount,
    ascendancyCount,
    passivePoints: pointsOfNodes(order.passive, passiveCount),
    ascendancyPoints: pointsOfNodes(order.ascendancy, ascendancyCount),
    nodes: byId.map((n) => n.id),
    attributeChoices,
  };
}

/** What `guideRequests` needs: the input without the engine's answers and without the id they feed. */
export type GuideRequestInput = Pick<GuideInput, "order" | "checkpoints" | "points"> & {
  build: Pick<
    GuideBuild,
    | "className"
    | "ascendancyName"
    | "gearTier"
    | "exclude"
    | "companions"
    | "questChoices"
    | "needs"
    | "uniques"
  >;
  pack: { rules: Pick<GuideRules, "resistancePenalty"> };
  /** The stand-in skills by level; a checkpoint inside a span is asked with that skill as its main skill. */
  standIn?: readonly StandInSpan[];
};

/**
 * The requests for the pool, one per checkpoint, node ids ascending, each with the resistance penalty of its act
 * (`penaltyOf`). Empty for a build without assumed gear (an imported build with its own items has no numbers to ask for).
 */
export function guideRequests(input: GuideRequestInput): CheckpointRequest[] {
  const { build, order, checkpoints, points, pack } = input;
  if (build.gearTier === null) return [];
  const exclude = [...build.exclude].sort();
  const companions = build.companions
    ? { exclude: build.companions.exclude, ...(build.companions.use && { use: build.companions.use }) }
    : null;
  // the slots to upgrade first are measured only up to the end of the campaign: the measurement costs a quarter to a third more
  // on a checkpoint, and what a vendor or a drop decides is mostly met while levelling
  const campaignEnd = Math.max(0, ...checkpoints.filter((cp) => cp.act !== undefined).map((cp) => cp.level));
  return checkpoints.map((cp, i) => {
    const tree = treeAtLevel(order, points[i] as PointsAtLevel, i === checkpoints.length - 1);
    const penalty = penaltyOf(pack.rules, cp);
    const standIn = standInAt(input.standIn ?? [], cp.level);
    return fitRequest({
      className: build.className,
      ascendancyName: build.ascendancyName,
      level: cp.level,
      nodes: tree.nodes,
      attributeChoices: tree.attributeChoices,
      tier: build.gearTier as GearTier,
      exclude,
      companions,
      resistancePenalty: penalty?.penalty,
      slotUpgrades: cp.level <= campaignEnd || cp.standInStep === true,
      // the last step chooses the quest rewards itself, as the build on screen does; the others take the finished build's
      questChoices: i === checkpoints.length - 1 ? undefined : build.questChoices,
      skill: standIn?.id,
      uniques: standIn ? undefined : build.uniques,
      // a step calculated with a stand-in skill is not played with the main skill: it needs nothing
      needs:
        standIn || !build.needs
          ? undefined
          : {
              request: build.needs.request,
              excluded: build.needs.excluded,
              supportsExcluded: build.needs.supportsExcluded,
              gate: build.needs.gate,
            },
    });
  });
}

/** What the id of a guide's input depends on: the build's full tree, its skill and the choices the guide was made with. */
export type InputIdRequest = {
  className: string;
  ascendancyName: string;
  level: number;
  nodes: number[];
  attributeChoices: Record<string, Attribute>;
  skillId: string | null;
  tier: GearTier | null;
  exclude: string[];
  goal: string;
  /** Left out: helper skills off. Else the ids the player left out. */
  helpersExcluded?: string[] | null;
  /** The helper skills of the finished build in their order (`GuideBuild.companions.use`). */
  helpersUse?: string[] | null;
  /** The quest choices of the finished build (`GuideBuild.questChoices`); left out: every step chooses its own. */
  questChoices?: QuestChoice[] | null;
  /** What the main skill needs of another skill (`GuideBuild.needs`); left out: it needs none, and the text is as before. */
  needs?: {
    types: string[];
    verb: string;
    excluded: string[];
    supportsExcluded?: string[];
    gate: string[];
  } | null;
  /** The unique items the build wears (`GuideBuild.uniques`); left out or empty: none, and the text is as before. */
  uniques?: readonly { slot: string; name: string }[] | null;
};

/** The fixed text the id is hashed over. Every list is sorted here, so the caller's order does not matter. */
function inputIdText(r: InputIdRequest): string {
  const choices = Object.entries(r.attributeChoices)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([id, attribute]) => `${id}:${attribute}`);
  return [
    `class=${r.className}`,
    `ascendancy=${r.ascendancyName}`,
    `level=${r.level}`,
    `nodes=${[...r.nodes].sort((a, b) => a - b).join(",")}`,
    `attributes=${choices.join(",")}`,
    `skill=${r.skillId ?? ""}`,
    `tier=${r.tier ?? ""}`,
    `exclude=${[...r.exclude].sort().join(",")}`,
    `goal=${r.goal}`,
    `helpers=${r.helpersExcluded ? "on" : "off"}`,
    `helpersExcluded=${[...(r.helpersExcluded ?? [])].sort().join(",")}`,
    `helpersUse=${(r.helpersUse ?? []).join(",")}`,
    `quests=${r.questChoices ? r.questChoices.map((c) => `${c.key}:${c.option ?? ""}`).join(",") : "off"}`,
    ...(r.needs
      ? [
          `needs=${r.needs.verb}:${[...r.needs.types].sort().join(",")}`,
          `needsExcluded=${[...r.needs.excluded].sort().join(",")}`,
          ...(r.needs.supportsExcluded && r.needs.supportsExcluded.length > 0
            ? [`needsSupportsExcluded=${[...r.needs.supportsExcluded].sort().join(",")}`]
            : []),
          `needsGate=${[...r.needs.gate].sort().join(",")}`,
        ]
      : []),
    ...(r.uniques && r.uniques.length > 0
      ? [
          `uniques=${[...r.uniques]
            .sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0))
            .map((u) => `${u.slot}:${u.name}`)
            .join("|")}`,
        ]
      : []),
  ].join("\n");
}

/** The first 16 hex characters of the SHA-256 of the request's fixed text (same pattern as `rulesIdOf`). */
export async function inputIdOf(request: InputIdRequest): Promise<string> {
  return (await sha256Hex(new TextEncoder().encode(inputIdText(request)))).slice(0, 16);
}

/** The id request of a guide's input: the build's full tree is the last checkpoint's tree. */
export function inputRequestOf(input: Pick<GuideInput, "build" | "order" | "points">): InputIdRequest {
  const { build, order, points } = input;
  const last = points.at(-1) ?? { passive: 0, ascendancy: 0, assumed: [] };
  const tree = treeAtLevel(order, last, true);
  return {
    className: build.className,
    ascendancyName: build.ascendancyName,
    level: build.level,
    nodes: tree.nodes,
    attributeChoices: tree.attributeChoices,
    skillId: build.skill?.id ?? null,
    tier: build.gearTier,
    exclude: build.exclude,
    goal: build.goal,
    helpersExcluded: build.companions ? build.companions.exclude : null,
    helpersUse: build.companions?.use ?? null,
    questChoices: build.questChoices ?? null,
    needs: build.needs
      ? {
          types: build.needs.request.types,
          verb: build.needs.request.verb,
          excluded: build.needs.excluded,
          supportsExcluded: build.needs.supportsExcluded,
          gate: build.needs.gate,
        }
      : null,
    uniques: build.uniques ?? null,
  };
}

const byGemId = (a: ChosenSupport, b: ChosenSupport) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function supportDifference(now: ChosenSupport[], before: ChosenSupport[]) {
  const had = new Set(before.map((s) => s.id));
  const has = new Set(now.map((s) => s.id));
  return {
    added: now.filter((s) => !had.has(s.id)).sort(byGemId),
    removed: before.filter((s) => !has.has(s.id)).sort(byGemId),
  };
}

/**
 * A step's Support Gems in a steady order: the ones the step before listed, in its order, then the new ones as the engine
 * chose them. The engine lists by the order of its choice, which changes from step to step; the order has no effect in the
 * game, and a list that keeps its order shows at a glance what is new.
 */
export function steadySupports(now: ChosenSupport[], before: ChosenSupport[]): ChosenSupport[] {
  const byId = new Map(now.map((s) => [s.id, s]));
  const had = new Set(before.map((s) => s.id));
  const kept = before.flatMap((s) => {
    const same = byId.get(s.id);
    return same ? [same] : [];
  });
  return [...kept, ...now.filter((s) => !had.has(s.id))];
}

/** The act the penalty entry names ("Act 3" at the start of its label), or null when the label names none. */
function penaltyAct(label: string): number | null {
  const m = /^Act (\d+)/i.exec(label);
  return m ? Number(m[1]) : null;
}

/**
 * The elemental resistance penalty a checkpoint is calculated with: the entry of its act, and for a checkpoint after the
 * campaign the last entry of PoB2's list (the endgame penalty, PoB2's own default). Null when the rules hold no list or no
 * entry for the act.
 */
export function penaltyOf(
  rules: Pick<GuideRules, "resistancePenalty">,
  checkpoint: Pick<Checkpoint, "act" | "inAct">,
): { label: string; penalty: number } | null {
  const entries = rules.resistancePenalty?.entries ?? [];
  const act = checkpoint.act ?? checkpoint.inAct ?? null;
  const entry = act === null ? entries[entries.length - 1] : entries.find((e) => penaltyAct(e.label) === act);
  return entry ? { label: entry.label, penalty: entry.penalty } : null;
}

const afterCampaignSentence = (label: string) =>
  `Levels after the campaign are calculated with the last resistance penalty of the list: ${label}.`;

function gearSentence(tier: GearTier): string {
  return `The gear is assumed, not yours: the planner makes ${tier}-tier gear with elemental resistances for each level, fills the armour sockets with resistance runes up to the cap and chooses the Support Gems by calculation.`;
}

const IMPORTED_SENTENCE =
  "This build has its own items and the planner cannot re-make them at lower levels, so the guide gives the order of the points only, without numbers.";
const QUEST_SENTENCE = "Quest rewards count from the level of their area.";
const QUEST_CHOICE_SENTENCE =
  "Where a quest rewards a choice, the guide names the option that gives the finished build the most damage, or else the most survival; Path of Building calculated both.";

/** What the engine answered for the quest with this key at a step; nothing when it has no answer for it. */
function choiceAt(
  answer: CheckpointInfo | null,
  key: string | null | undefined,
  given: readonly QuestChoice[] | undefined,
): Pick<GuideQuestReward, "choice"> {
  const found = key ? answer?.questChoices?.find((c) => c.key === key) : undefined;
  if (!found) return {};
  // An answer without an option says "tried, and open" when the engine chose the quest itself, and when the choices it was
  // given name the quest (the finished build's own choice). A quest the given choices do not name was never tried.
  const open = found.option === null && (given === undefined || given.some((c) => c.key === key));
  return { choice: { option: found.option, why: found.why, ...(open && { open: true as const }) } };
}
const NO_CAMPAIGN_SENTENCE =
  "There are no campaign facts for this game version, so the checkpoints are every tenth level, not the ends of the acts.";

function countNotes(answer: CheckpointInfo, expectedPassive: number, expectedAscendancy: number): string[] {
  const notes: string[] = [];
  if (answer.counted.used !== expectedPassive)
    notes.push(
      `Path of Building counts ${answer.counted.used} passive points at this level; this guide's order spends ${expectedPassive}.`,
    );
  if (answer.counted.ascendancyUsed !== expectedAscendancy)
    notes.push(
      `Path of Building counts ${answer.counted.ascendancyUsed} ascendancy points at this level; this guide's order spends ${expectedAscendancy}.`,
    );
  if (answer.unknownNodes.length > 0)
    notes.push(
      `The engine does not know these nodes: ${[...answer.unknownNodes].sort((a, b) => a - b).join(", ")}.`,
    );
  return notes;
}

/**
 * The skills played while leveling: the stand-in spans, then the main skill from the level after the last span to the build's level.
 * With `standInSupports` each span before the main skill carries its Support Gems: the calculated ones, or those of the last step
 * inside it (`sections` are the steps so far, `rules` the engine's assumptions for the sockets).
 */
function skillSpans(
  spans: readonly StandInSpan[],
  build: Pick<GuideBuild, "skill" | "level">,
  gems?: {
    calculated: Readonly<Record<number, readonly SpanSupport[]>>;
    sections: readonly Pick<GuideSection, "level" | "answer">[];
    rules: unknown;
  },
): GuideSkillSpan[] {
  const last = spans[spans.length - 1] as StandInSpan;
  const main = build.skill as { id: string; name: string };
  return [
    ...spans.map((x, i) => {
      const base = { from: x.from, to: x.to, id: x.id, name: x.name };
      if (!gems) return base;
      const step = lastStepIn(
        x,
        gems.sections.map((c) => c.level),
      );
      const held = step === null ? undefined : gems.sections.find((c) => c.level === step)?.answer?.supports;
      const supports = step === null ? gems.calculated[i] : held;
      if (supports === undefined) return base;
      return {
        ...base,
        supports: supports.map((g) => ({ name: g.name, tier: g.tier })),
        supportSockets: supportSocketsAt(gems.rules, step ?? x.to),
      };
    }),
    { from: last.to + 1, to: Math.max(last.to + 1, build.level), id: main.id, name: main.name },
  ];
}

/** The one sentence where the damage figure of the guide includes damage over time. */
export const OVER_TIME_SENTENCE = "The damage figure includes damage over time.";

/** Builds the guide from everything the engine and the order already calculated. No engine call, no clock, no randomness. */
export function assembleGuide(input: GuideInput): Guide {
  const { pack, build, order, checkpoints, points, answers } = input;
  const imported = answers === null;

  // Each sentence once, in order of first appearance.
  const assumptions: string[] = [];
  const assume = (s: string) => {
    if (!assumptions.includes(s)) assumptions.push(s);
  };
  if (pack.campaign === null) assume(NO_CAMPAIGN_SENTENCE);
  if (imported) assume(IMPORTED_SENTENCE);
  else if (build.gearTier !== null) {
    assume(gearSentence(build.gearTier));
    assume(QUEST_SENTENCE);
    if (answers?.some((a) => (a.questChoices?.length ?? 0) > 0)) assume(QUEST_CHOICE_SENTENCE);
  }
  for (const p of points) for (const s of p.assumed) assume(s);
  const hitAnswer = answers?.find((a) => maxHitLine(a?.maxHit) !== null);
  if (hitAnswer?.maxHit) for (const s of maxHitAssumptions(hitAnswer.maxHit.enemy)) assume(s);

  const lastPoints = points.at(-1);
  const lastSpent = lastPoints && treeAtLevel(order, lastPoints, true).ascendancyPoints;
  const freeCount = lastPoints && lastSpent !== undefined ? lastPoints.ascendancy - lastSpent : 0;
  const freeAscendancy: FreeAscendancy | undefined =
    !imported && input.ascendancyLeft !== undefined && freeCount > 0
      ? { free: freeCount, nodes: input.ascendancyLeft.map((n) => ({ ...n, stats: [...n.stats] })) }
      : undefined;

  const sections: GuideSection[] = [];
  const withHelpers = Boolean(build.companions);
  let previous: {
    passive: number;
    ascendancy: number;
    level: number;
    supports: ChosenSupport[];
    helpers: GuideHelper[];
    /** The damage figure and the weapon base of the step before; null where it had none. */
    damage: number | null;
    weapon: string | null;
    trigger: string | null;
  } = {
    passive: 0,
    ascendancy: 0,
    level: 0,
    supports: [],
    helpers: [],
    damage: null,
    weapon: null,
    trigger: null,
  };
  let lastTrigger = null as GuideTrigger | null;
  let anyAnswer = false;
  let lastHelpers: GuideHelper[] = [];
  const standIns = input.standIn ?? [];
  let previousSkill: string | null = null;
  checkpoints.forEach((cp, i) => {
    const standIn = standInAt(standIns, cp.level);
    // the Support Gems start new when the skill changes: nothing of the old skill's gems is "gone"
    const skillChanged = i > 0 && (standIn?.id ?? null) !== previousSkill;
    const isLast = i === checkpoints.length - 1;
    const pts = points[i] as PointsAtLevel;
    const tree = treeAtLevel(order, pts, isLast);
    const answer = answers?.[i] ?? null;
    const notes: string[] = [];
    const spent = {
      passive: tree.passivePoints + (isLast ? order.notOrdered.length : 0),
      ascendancy: tree.ascendancyPoints,
    };
    if (isLast) {
      const fewer: string[] = [];
      if (spent.passive < pts.passive) fewer.push(`${spent.passive} of the ${pts.passive} passive points`);
      // a build the planner made says it in its own part ("Free ascendancy points"); a player's own tree keeps the note
      if (spent.ascendancy < pts.ascendancy && !freeAscendancy)
        fewer.push(`${spent.ascendancy} of the ${pts.ascendancy} ascendancy points`);
      if (fewer.length > 0)
        notes.push(`The build spends ${fewer.join(" and ")} the rules give at level ${cp.level}.`);
      const morePassive = spent.passive - pts.passive;
      const moreAscendancy = tree.ascendancyPoints - pts.ascendancy;
      if (morePassive > 0)
        notes.push(
          `The build has ${morePassive} passive points more than the rules give at level ${cp.level}.`,
        );
      if (moreAscendancy > 0)
        notes.push(
          `The build has ${moreAscendancy} ascendancy points more than the rules give at level ${cp.level}.`,
        );
    }
    let sectionAnswer: SectionAnswer | null = null;
    if (answer !== null) {
      // The last checkpoint is the full tree, which holds the nodes the order did not place.
      notes.push(
        ...countNotes(
          answer,
          tree.passivePoints + (isLast ? order.notOrdered.length : 0),
          tree.ascendancyPoints,
        ),
      );
      const damage = damageFigure(answer.stats).value;
      const usable =
        build.skill === null || (answer.skillDisabled === null && damage !== null && damage !== 0);
      if (!usable)
        notes.push(
          input.skillUsableFrom === null
            ? "The skill cannot be used at this level."
            : `The skill can be used from level ${input.skillUsableFrom}.`,
        );
      const supportsBefore = skillChanged ? [] : previous.supports;
      const supports = steadySupports(answer.supports, supportsBefore);
      const diff = supportDifference(supports, supportsBefore);
      const helpers: GuideHelper[] | null = withHelpers
        ? (answer.companions ?? []).map((c) => ({
            id: c.id,
            name: c.name,
            role: c.role,
            gemLevel: c.gemLevel,
            spirit: c.spirit,
          }))
        : null;
      const had = new Set(previous.helpers.map((h) => h.id));
      const has = new Set((helpers ?? []).map((h) => h.id));
      if (helpers !== null) lastHelpers = helpers;
      const weapon = answer.gear.find((g) => g.slot === "Weapon 1")?.base ?? null;
      if (
        !skillChanged &&
        usable &&
        damage !== null &&
        previous.damage !== null &&
        damage < previous.damage
      ) {
        // a fall is never hidden: one sentence names what changed besides the tree and the level
        const changed: string[] = [];
        if (previous.weapon !== null && weapon !== null && previous.weapon !== weapon)
          changed.push(`the weapon base changed from ${previous.weapon} to ${weapon}`);
        if (diff.added.length > 0)
          changed.push(`${diff.added.map((g) => g.name).join(", ")} joined the Support Gems`);
        if (diff.removed.length > 0)
          changed.push(`${diff.removed.map((g) => g.name).join(", ")} left the Support Gems`);
        for (const h of (helpers ?? []).filter((x) => !had.has(x.id)))
          changed.push(`${h.name} came in as a helper skill`);
        for (const h of previous.helpers.filter((x) => !has.has(x.id)))
          changed.push(`${h.name} was left out as a helper skill`);
        notes.push(
          `The damage is lower than at the step before (${formatWholeNumber(previous.damage)} to ${formatWholeNumber(damage)}): ${
            changed.length > 0
              ? changed.join("; ")
              : "no weapon base, Support Gem or helper skill changed, so the tree and the level did it"
          }.`,
        );
      }
      const look = stepGear(gearOf(answer), answer.slotUpgrades);
      // a step calculated with a stand-in skill asked for no trigger skill: the engine answers null, which says nothing here
      const asksTrigger = build.needs !== undefined && build.needs !== null && !standIn;
      const trigger: GuideTrigger | null | undefined = asksTrigger
        ? answer.trigger
          ? {
              id: answer.trigger.id,
              name: answer.trigger.name,
              gemLevel: answer.trigger.gemLevel,
              ...(answer.trigger.supports !== undefined && { supports: answer.trigger.supports }),
            }
          : null
        : undefined;
      if (trigger) lastTrigger = trigger;
      const triggerNew = anyAnswer && trigger != null && trigger.id !== previous.trigger;
      anyAnswer = true;
      sectionAnswer = {
        gemLevel: answer.gemLevel,
        skillUsable: usable,
        supports,
        supportsAdded: diff.added,
        supportsRemoved: diff.removed,
        helpers,
        helpersNew: (helpers ?? []).filter((h) => !had.has(h.id)),
        helpersGone: previous.helpers.filter((h) => !has.has(h.id)),
        helpersRefused: answer.companionsRefused ?? [],
        ...(trigger !== undefined && { trigger, ...(triggerNew && { triggerNew: true }) }),
        stats: answer.stats,
        gear: answer.gear,
        ...(look !== null && { gearLook: look }),
        ...(answer.maxHit !== undefined && { maxHit: answer.maxHit }),
      };
    }
    const newAssumed = pts.assumed.filter((x) => !(points[i - 1]?.assumed ?? []).includes(x));
    const penalty = penaltyOf(pack.rules, cp);
    if (penalty && (cp.act ?? cp.inAct ?? null) === null && !imported)
      assume(afterCampaignSentence(penalty.label));
    if (penalty && answer !== null && answer.resistancePenalty !== penalty.penalty)
      notes.push(
        `The engine calculated with a resistance penalty of ${answer.resistancePenalty}, this guide expects ${penalty.penalty}.`,
      );
    sections.push({
      label: cp.label,
      level: cp.level,
      points: { passive: pts.passive, ascendancy: pts.ascendancy },
      spent,
      passiveNodes: order.passive.slice(previous.passive, tree.passiveCount),
      ascendancyNodes: order.ascendancy.slice(previous.ascendancy, tree.ascendancyCount),
      answer: sectionAnswer,
      // sorted by area level; the sort is stable, so entries of one level keep PoB2's order
      questRewards: pack.rules.questRewards.entries
        .filter((e) => e.areaLevel > previous.level && e.areaLevel <= cp.level)
        .sort((a, b) => a.areaLevel - b.areaLevel)
        .map((e) => ({
          act: e.act,
          areaLevel: e.areaLevel,
          area: e.area ?? null,
          info: e.info ?? null,
          description: e.description ?? null,
          reward: e.reward ?? null,
          options: e.options ?? [],
          weaponSetPoints: e.weaponSetPoints,
          ...choiceAt(answer, e.key, isLast ? undefined : build.questChoices),
        })),
      resistancePenalty: penalty,
      notes,
      ...(newAssumed.length > 0 && { ascendancyAssumed: newAssumed }),
      ...(cp.maps && { maps: cp.maps }),
      ...(standIns.length > 0 && {
        standIn: standIn === null ? null : { id: standIn.id, name: standIn.name },
        mainFromHere: standIn === null && skillChanged,
      }),
    });
    previousSkill = standIn?.id ?? null;
    previous = {
      passive: Math.max(previous.passive, tree.passiveCount),
      ascendancy: Math.max(previous.ascendancy, tree.ascendancyCount),
      level: cp.level,
      supports: sectionAnswer?.supports ?? answer?.supports ?? [],
      helpers: sectionAnswer?.helpers ?? [],
      damage: answer !== null && sectionAnswer?.skillUsable ? damageFigure(answer.stats).value : null,
      weapon: answer?.gear.find((g) => g.slot === "Weapon 1")?.base ?? null,
      trigger: sectionAnswer?.trigger !== undefined ? (sectionAnswer.trigger?.id ?? null) : previous.trigger,
    };
  });

  let howToPlay: HowToPlayStep[] | null = null;
  const needs = build.needs && !imported ? build.needs : null;
  if ((withHelpers || needs !== null) && !imported) {
    const texts = input.skillTexts ?? {};
    const steps: HowToPlayStep[] = lastHelpers
      .map((h, i) => ({ h, i }))
      .sort((a, b) => playRank(a.h.role) - playRank(b.h.role) || a.i - b.i)
      .map(({ h }) => ({
        id: h.id,
        name: h.name,
        role: h.role,
        spirit: h.spirit,
        sentence: roleSentence(h.role),
        description: texts[h.id]?.description ?? null,
      }));
    // the skill that triggers the main skill is used just before it
    if (needs !== null && lastTrigger !== null) {
      steps.push({
        id: lastTrigger.id,
        name: lastTrigger.name,
        role: "trigger",
        spirit: 0,
        sentence: triggerSentence(
          { verb: needs.request.verb, statement: needs.statement },
          build.skill?.name ?? needs.skill,
        ),
        description: texts[lastTrigger.id]?.description ?? null,
      });
    }
    if (build.skill !== null) {
      const text = texts[build.skill.id];
      steps.push({
        id: build.skill.id,
        name: build.skill.name,
        role: "main",
        spirit: 0,
        sentence: roleSentence("main"),
        description: text?.description ?? null,
      });
      if (text?.role === "minion") assume(MINION_SENTENCE);
    }
    howToPlay = steps;
  }

  if (sections.some((s) => s.answer?.skillUsable && damageFigure(s.answer.stats).overTime))
    assume(OVER_TIME_SENTENCE);

  const gear = gearOf(answers?.at(-1) ?? null);
  const firstFact = pack.campaign?.facts.find((f) => f.id === "ascendancy.first")?.statement;
  const entranceFact = pack.campaign?.facts.find((f) => f.id === "ascendancy.sekhemasentrance")?.statement;
  const skillsWhileLeveling =
    standIns.length > 0 && build.skill !== null
      ? skillSpans(
          standIns,
          build,
          input.standInSupports && { calculated: input.standInSupports, sections, rules: pack.rules },
        )
      : null;
  return {
    header: {
      format: GUIDE_FORMAT,
      gameVersion: pack.gameVersion,
      pobCommit: pack.pobCommit,
      upstreamCommit: pack.upstreamCommit,
      rulesId: pack.rulesId,
      campaignId: pack.campaignId,
      appVersion: pack.appVersion,
      engineId: pack.engineId,
      inputId: input.inputId,
      className: build.className,
      ascendancyName: build.ascendancyName,
      skill: build.skill,
      level: build.level,
      gearTier: build.gearTier,
      excludedSupports: [...build.exclude].sort(),
      goal: build.goal,
      helpers: withHelpers,
      excludedHelpers: [...(build.companions?.exclude ?? [])].sort(),
      ...(pack.dataNote && { dataNote: pack.dataNote }),
    },
    assumptions,
    sections,
    notOrdered: order.notOrdered,
    howToPlay,
    ...(needs !== null && {
      needs: {
        skill: needs.skill,
        verb: needs.request.verb,
        types: [...needs.request.types],
        statement: needs.statement,
        ...(needs.supportsExcluded.length > 0 && { supportsLeftOut: true as const }),
      },
    }),
    ...(gear !== null && { gear }),
    ...(firstFact !== undefined && { ascendancyFacts: { first: firstFact, entrance: entranceFact ?? null } }),
    ...(freeAscendancy && { freeAscendancy }),
    ...(skillsWhileLeveling && { skillsWhileLeveling }),
    ...(input.pointsByLevel && {
      pointsByLevel: input.pointsByLevel.map((p) => ({ passive: p.passive, ascendancy: p.ascendancy })),
    }),
  };
}
