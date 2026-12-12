// Messages between the main thread and an engine worker. Every request carries an id; the reply repeats it.

/** The numbers every command returns, in this order. The same list is in app/engine/lua/report.lua (`stats`). */
export const STAT_KEYS = [
  "TotalDPS",
  "CombinedDPS",
  "AverageDamage",
  "Life",
  "Mana",
  "EnergyShield",
  "Spirit",
  "TotalEHP",
  "Armour",
  "Evasion",
  "FireResist",
  "ColdResist",
  "LightningResist",
  "ChaosResist",
  "Str",
  "Dex",
  "Int",
  "Ward",
  "ReqStr",
  "ReqDex",
  "ReqInt",
  "SpiritUnreserved",
] as const;

export type StatKey = (typeof STAT_KEYS)[number];

/** What the damage figure (TotalDPS and CombinedDPS) is: one hit's damage per second, damage over time, or one minion's. */
export type DamageKind = "hit" | "damage over time" | "per minion";

/**
 * PoB2 output values; null where PoB2 gave none. `DamageKind` and `MinionLimit` come from the engine beside the numbers
 * (absent in an answer of an older cache): the kind of the damage figure, and for a minion skill PoB2's `ActiveMinionLimit`.
 */
export interface Stats extends Record<StatKey, number | null> {
  DamageKind?: DamageKind | null;
  MinionLimit?: number | null;
  /** The highest value of each resistance (the capped value plus what is missing to it, both from PoB2); absent in an older answer. */
  FireResistMax?: number | null;
  ColdResistMax?: number | null;
  LightningResistMax?: number | null;
  ChaosResistMax?: number | null;
}

/**
 * What the main skill needs and how it reaches enemies (api.lua `skillUse`, report.lua `skillUse`), read from Path of Building
 * 2's skill data at run time. `needs` is in the planner's own words ("corpse", "consumes freeze", "requires charges",
 * "channel", ...), `reach` is a sorted list of "area", "chain", "projectile"; `description` is PoB2's text, null when it has none.
 */
export interface SkillUse {
  /** Seconds for one use as PoB2 calculated it; null when there is none. */
  castTime: number | null;
  /** Seconds, only for a skill with a cooldown. */
  cooldown: number | null;
  reach: string[];
  needs: string[];
  description: string | null;
}

export type Attribute = "strength" | "dexterity" | "intelligence";

/** A skill group of the build as PoB2 lists it. `index` is 1-based and is what setMainSkill takes. */
export interface SkillGroup {
  index: number;
  label: string;
  enabled: boolean;
  skills: string[];
  /** What the group's active skill is for (curse, mark, offering, buff, minion, damage, ...), from PoB2's skill types. */
  role?: string | null;
  /** The gem level of the group's active skill. */
  gemLevel?: number | null;
  /** The support gems of the group. */
  supports?: ChosenSupport[];
  /** The Spirit the group's skills reserve in the last full calculation. */
  spirit?: number;
  /** The role it was chosen for when the planner chose it as a helper skill, else null. */
  companion?: string | null;
}

/**
 * What PoB2's own point count needs besides the tree (api.lua `points`): the points that mods grant ("Grants N Passive
 * Skill Points", `mainOutput.ExtraPoints`) and the allocated nodes that cost nothing (`isFreeAllocate`: free passives and
 * passives granted by items), sorted. The passive maximum is 99 + quest points + `extra`.
 */
export interface PointsInfo {
  extra: number;
  freeNodes: number[];
}

/** What `convertBuildXml` answers: `xml` is the converted build, or the request's own text when `converted` is false. */
export interface TreeConversion {
  converted: boolean;
  from: string | null;
  to: string | null;
  /** PoB2's ids of the nodes the new tree does not hold of the old build. */
  dropped: number[];
  /** How many points (without the class start) the build had before. */
  held: number;
  /** Names of the first of them (at most 12). */
  names: string[];
  xml: string;
}

/** What PoB2 holds for a build (answer of loadBuild). Node ids are PoB2's. */
export interface BuildInfo {
  className: string;
  /** Empty without an ascendancy. */
  ascendancyName: string;
  level: number;
  nodes: number[];
  /** Passive points per weapon set, keyed "1" and "2"; empty when the build uses none. */
  weaponSetNodes: Record<string, number[]>;
  attributeChoices: Record<string, Attribute>;
  skillGroups: SkillGroup[];
  mainSkillGroup: number;
  stats: Stats;
  points: PointsInfo;
  /** The main skill's use; null when the build has no main skill (absent in an answer of an older cache). */
  skillUse?: SkillUse | null;
}

/** A skill gem a player can choose as the main skill (answer of listSkills; `id` is the key of PoB2's gem table). */
export interface SkillInfo {
  id: string;
  name: string;
  gemType: string | null;
  tags: string[];
  /** Weapon types the skill needs ("None": it also works unarmed); empty when it has no restriction. */
  weaponTypes: string[];
  /** The character level the gem's first level needs. */
  minLevel: number;
  /** The gem's main attribute, or null. */
  attribute: "str" | "dex" | "int" | null;
  /** Every attribute that ties for the gem's largest requirement; empty when it needs none; absent in an answer of an older engine. */
  attributes?: ("str" | "dex" | "int")[];
}

/** How good the gear assumed for a build made from nothing is: found while levelling, decent for the level, well-rolled. All three carry elemental resistances. */
export type GearTier = "starter" | "typical" | "strong";

/** A build to make from nothing (createBuild). `gear` defaults to true, the "typical" tier; false puts on no gear. */
export interface CreateBuildRequest {
  className: string;
  ascendancyName?: string;
  level: number;
  skill: string;
  /** How many support gems to choose by calculation (absent: the number for the level; 0: none), or the gem ids to use. */
  supports?: number | string[];
  gear?: boolean | GearTier;
  /**
   * Choose helper skills (curse, mark, persistent buff, offering) for the main skill by calculation. Absent or false: none;
   * an object chooses without the skills in `exclude` (gem ids; unknown ids are refused).
   */
  companions?: boolean | CompanionOptions;
  /** The main skill needs another skill the player uses: the engine chooses it (`trigger` in the answer). Absent: no step. */
  needs?: NeedsRequest;
  /** Gem ids that are never the trigger skill (the skills that have a fact of their own). */
  needsExcluded?: string[];
  /** Names of Support Gems that are never a Support Gem of the trigger skill (the ones the planner holds a fact about); unknown names are ignored. */
  needsSupportsExcluded?: string[];
  /** Codes of what a skill needs (`skillUse.needs`) that keep it from being the trigger skill: a corpse, charges, a combo... */
  needsGate?: string[];
  /**
   * Ask for `allMinions` in the answer: for a per-minion main skill with a limit, PoB2's own Full DPS with the group's count
   * set to the limit (the engine sets the count, reads the figure and puts the count back); null for any other skill.
   */
  allMinions?: boolean;
  /**
   * Make only the frame of a made build (tree, main skill's gem, the weapons of the tier; no other piece, no Support Gems, no
   * helper skills) for a caller that fits right after: the fit chooses all of that again from its request alone, so it
   * comes out the same as after a full build, and the time of choosing once is saved. Needs gear.
   */
  skeleton?: boolean;
  /**
   * Unique items to wear, at most one per place (a ring may go to `Ring 1` and `Ring 2`): each takes its place before the other
   * pieces are chosen and the cap step and the runes leave it alone. Absent or empty: the planner's rare gear everywhere. Needs
   * gear; an unknown name, a name that does not fit the place or a weapon the main skill cannot use is an error. A character
   * below the item's level requirement keeps the rare piece (the answer says so). Sorted by place by the caller.
   */
  uniques?: UniqueWear[];
  /** One of the penalties of PoB2's list (`rules`) the build is calculated with; left out: PoB2's default, the endgame penalty. */
  resistancePenalty?: number;
}

/** Which helper skills may not be chosen. */
export interface CompanionOptions {
  exclude: string[];
  /**
   * The helper skills of the finished build in its order: the engine places the ones the level allows (gem level, attributes,
   * Spirit) instead of choosing; the ones it cannot place come back as `companionsRefused`.
   */
  use?: string[];
}

/** A helper skill of a `use` list that the engine could not place; `reason` is "level", "attributes", "spirit" or PoB2's own. */
export interface RefusedCompanion {
  id: string;
  name: string;
  reason: string;
}

/**
 * What a main skill needs of another skill the player uses (a fact of the skill, see `SkillNeeds`): the engine chooses the
 * trigger skill among the active skills that carry every type, by measurement.
 */
export interface NeedsRequest {
  /** PoB2 skill type names the trigger skill must all carry. */
  types: string[];
  verb: "cast" | "use";
}

/** The skill the engine chose to trigger a main skill that has `needs`: put into the build as its own group. */
export interface ChosenTrigger {
  id: string;
  name: string;
  gemLevel: number;
  /** The damage figure of the skill alone (as the main skill, without Support Gems). */
  figure: number;
  /** Its own Support Gems, in the group's order; optional: an engine of an earlier version says nothing. */
  supports?: ChosenSupport[];
}

/** A helper skill createBuild chose: its own socket group without support gems. `gain` is a fraction of the damage figure. */
export interface ChosenCompanion {
  id: string;
  name: string;
  role: string;
  gemLevel: number;
  /** The Spirit it reserves; 0 when none. */
  spirit: number;
  /** A fraction of the damage figure; null for a helper skill read from a build that was saved and loaded (the gain is not kept). */
  gain: number | null;
}

/** A helper skill that reached the threshold in the first round but was not chosen, and why (limit, spirit, gain, count). `gain` is the one of the last round it was calculated in. */
export interface RejectedCompanion {
  id: string;
  name: string;
  role: string;
  gain: number;
  reason: string;
}

/** An item createBuild put into a slot. */
export interface GearItem {
  slot: string;
  name: string;
  base: string;
  mods: string[];
}

/** Why a mod is on a piece of the assumed gear: the tier's resistance suffixes, the best group for the damage figure, the best for the total effective hit points, or the template's. */
export type GearModWhy = "resistance" | "damage" | "defence" | "template";

/** One mod of a piece in the order of the choice, with its measured worth: the gain of the piece over the same piece without the mod, as a ratio minus one (0.25 is 25 per cent more). `null` for a piece that was not measured (a build loaded after it was made). */
export interface GearPlanMod {
  id: string;
  /** PoB2's item text for the mod at the tier's roll. */
  text: string;
  kind: "prefix" | "suffix";
  why: GearModWhy;
  damage: number | null;
  ehp: number | null;
  /** Which tier of its group the mod is: 1 is the highest the base can spawn. Optional: a guide or build saved earlier has none. */
  tier?: number | null;
  /** How many tiers the mod's group has for this base and kind (prefix or suffix). */
  tiers?: number | null;
  /** The item level from which the mod exists (the mod's own level). */
  itemLevel?: number | null;
}

/** What the base of a piece asks of the character (as PoB2 says for the made item); a value is null when PoB2 gave none. */
export interface GearRequirements {
  level: number | null;
  str: number | null;
  dex: number | null;
  int: number | null;
}

/** A mod group measured alone on a piece (with only its resistance suffixes): its gains as ratios minus one. */
export interface GearRankingEntry {
  id: string;
  text: string;
  kind: "prefix" | "suffix";
  damage: number;
  ehp: number;
}

/** What one piece of the assumed gear carries and is worth: the gain of the whole piece over its base without mods, in the damage figure and in the total effective hit points (ratio minus one). */
export interface GearPlanPiece {
  slot: string;
  base: string;
  mods: GearPlanMod[];
  /** The groups that gain at least the rules' pickMin alone, by damage gain, then hit points gain, then id; at most rankingMax. The same for every tier. */
  ranking?: GearRankingEntry[];
  damage: number | null;
  ehp: number | null;
  /** What the base requires (optional: a guide or build saved earlier has none). */
  requires?: GearRequirements;
  /** How many rune sockets the piece is assumed to have (optional: a guide or build saved earlier has none). */
  sockets?: number;
  /** The runes in them, in the order of the sockets; an empty socket is not listed. */
  runes?: GearPlanRune[];
  /** True for a unique item the planner wears: `mods` is empty (the item's own lines are not the planner's choice). Absent otherwise. */
  unique?: boolean;
}

/** A rune in an armour socket: its name and its mod line as PoB2 gives it. */
export interface GearPlanRune {
  name: string;
  text: string;
}

/** The facts of the gear tier the plan was made at, as the engine says them (optional where saved earlier). */
export interface GearFacts {
  /** The most prefixes and suffixes on a piece. */
  prefixes: number;
  suffixes: number;
  /** The roll of every stat as a share of its range (0.5 is the middle). */
  roll: number;
  /** How many tiers below the best the level allows an ordinary stat is (optional: saved earlier). */
  below?: number;
  /** The same for the stats chosen by measurement. */
  belowPicked?: number;
  /** Resistance suffixes per armour and jewellery piece. */
  resists?: number;
  /** How many places on a piece the choice by measurement fills. */
  picks?: number;
  /** Rune sockets on the helmet, gloves and boots, and on the body armour (optional: saved earlier). */
  sockets?: number;
  socketsBody?: number;
  /** How many places below the best rune the level allows the assumed resistance runes are. */
  runeBelow?: number;
}

/** One elemental resistance of the build, the cap PoB2 gives it and whether it stands at the cap. */
export interface GearCheckElement {
  element: "fire" | "cold" | "lightning";
  resist: number;
  cap: number;
  atCap: boolean;
}

/** The build as a file for the game's build planner: the JSON text and the file name PoB2 suggests (no directory). */
export interface GameFile {
  json: string;
  fileName: string;
}

/** A line of the build that Path of Building 2 did not count (fully), as api.lua `uncounted` reports it. */
export interface UncountedLine {
  /** Where the line comes from: a passive node, an equipped item or a gem. */
  source: "node" | "item" | "gem";
  /** The name of the node or item. */
  name: string;
  line: string;
  /** The piece of the line left over when PoB2 understood only part of it. */
  part?: string;
}

/** A support gem createBuild chose. */
export interface ChosenSupport {
  /** The gem's id; empty in a build saved before the ids were sent (it cannot be left out). */
  id: string;
  name: string;
  tier: number;
  /** What the gem adds with the others in place, as a fraction of the damage figure (0.18 is 18 %); only when the request asked for `reasons`. */
  adds?: number;
}

/** The largest hit of each damage type the character survives at full life, and the enemy setting PoB2 calculated against. A value PoB2 gives no finite number for is null. */
export interface MaxHit {
  physical: number | null;
  fire: number | null;
  cold: number | null;
  lightning: number | null;
  chaos: number | null;
  enemy: string | null;
}

/** What createBuild answers: the build as loadBuild says it, and what was made for it. */
export interface NewBuildInfo extends BuildInfo {
  gear: GearItem[];
  /** The tier of the gear, or null when the build has none. */
  gearTier: GearTier | null;
  /** The tier's number of elemental resistance suffixes per armour and jewellery piece; the last pieces carry one more so that the three elements come out even. 0 without gear. */
  gearResists?: number;
  /** The mods chosen by measurement per piece, in the order the pieces are chosen (optional: a build saved earlier has none). */
  gearPlan?: GearPlanPiece[];
  /** The three elemental resistances and their caps (optional: a build saved earlier has none). */
  gearCheck?: GearCheckElement[];
  /** The largest hit survived per damage type (optional: an older engine says nothing). */
  maxHit?: MaxHit;
  /** The facts of the tier the gear was made at (optional: a build saved earlier has none). */
  gearFacts?: GearFacts | null;
  /** The support gems chosen by calculation, in the order chosen; empty when none were asked for or none raised the damage. */
  supports: ChosenSupport[];
  /** Helper skills in the order chosen; empty without the `companions` option (optional: a build saved earlier has none). */
  companions?: ChosenCompanion[];
  /** Candidates that reached the threshold in the first round but were not chosen, best gain first. */
  companionsRejected?: RejectedCompanion[];
  /** Only in an answer to a request with `companions.use`: the skills of the list that could not be placed here. */
  companionsRefused?: RefusedCompanion[];
  /** The skills the request left out, in the order of the request. */
  companionsExcluded?: { id: string; name: string }[];
  /** The skill chosen to trigger the main skill (request `needs`), or null when none was asked for or none was usable; optional: an engine of an earlier version says nothing. */
  trigger?: ChosenTrigger | null;
  /** How many skills were measured for the choice of the trigger skill. */
  triggerTried?: number;
  /** PoB2's reason when the main skill cannot be used (for example no fitting weapon), else null. */
  skillDisabled: string | null;
  /** Only in the answer of setSupports with onlyIfBetter: whether the support gems changed. */
  changed?: boolean;
  /** Base types of the gear that got no explicit modifiers because PoB2 has no template for them. */
  untemplated: string[];
  /** Only in the answer of a request with `uniques`: one entry per requested item, in the order of the request. */
  uniques?: WornUnique[];
  /** Only in the answer of a request with `allMinions`: PoB2's Full DPS with all minions out, or null (not a minion skill with a limit). */
  allMinions?: number | null;
}

/**
 * What the engine decided for one quest reward with a choice (`checkpoint`): the key of its entry in the rules' `questRewards`,
 * the option taken (null: the quest stays open), and why ("damage": more damage, "survival": more total effective hit points;
 * null when open). In a request the same shape names the choices to apply (`why` only travels on).
 */
export interface QuestChoice {
  key: string;
  option: string | null;
  why: "damage" | "survival" | null;
}

/** PoB2's own point count of a build: what CountAllocNodes gives, plus the extra points and the most it may spend. */
export interface CountedPoints {
  used: number;
  ascendancyUsed: number;
  weaponSet1: number;
  weaponSet2: number;
  extra: number;
  max: number;
}

/** A made build as it would be at a character level with a partial tree (answer of api.lua `checkpoint`). */
export interface CheckpointInfo extends NewBuildInfo {
  /** The gem level the main skill got at the character level. */
  gemLevel: number;
  /** Node ids of the tree that PoB2's tree does not have. */
  unknownNodes: number[];
  counted: CountedPoints;
  /** The elemental resistance penalty the calculation used (read from PoB2's state). */
  resistancePenalty: number;
  /** Only when the request had `questsUpTo`: how many quest rewards of PoB2's configuration count, and how many come later. */
  quests?: { counted: number; later: number };
  /** The quest rewards with a choice within the level, in the rules' order: chosen by measurement, or as the request named them. */
  questChoices?: QuestChoice[];
  /** Only when the request asked (`slotUpgrades`): per piece of the planner's gear the gain of the same piece one tier higher, in `GEAR_PIECE_ORDER` order; empty for the best tier. */
  slotUpgrades?: SlotUpgrade[];
}

/** What a piece of the assumed gear would bring one tier higher, everything else unchanged: ratios minus one of the damage figure and of the total effective hit points. */
export interface SlotUpgrade {
  /** PoB2's slot name ("Weapon 1", "Body Armour", "Ring 2"). */
  slot: string;
  damage: number;
  ehp: number;
}

/** The request of `checkpoint`: the tree is what `setTree` takes; its own level is replaced by `level`. */
export interface CheckpointRequest {
  level: number;
  /** Also measure what each chosen Support Gem adds with the others in place (`adds` of `ChosenSupport`); the fit always asks. */
  reasons?: boolean;
  tree: TreeSpec;
  tier: GearTier;
  /** Support gem ids that are never chosen. */
  exclude: string[];
  /** One of the penalties of PoB2's list (`rules`); left out: PoB2's default, the endgame penalty. The caller picks it from the act. */
  resistancePenalty?: number;
  /** Count only the quest rewards whose area level is at most this (a level, at least 1); left out: all of them, as PoB2 does. */
  questsUpTo?: number;
  /**
   * The quest rewards with a choice: absent, the engine chooses them by measurement (for the quests within `questsUpTo`); a list
   * (may be empty) applies exactly these and chooses nothing, the other quests stay open.
   */
  questChoices?: QuestChoice[];
  /** Choose helper skills on this tree and level (as createBuild does); absent or false: none. */
  companions?: boolean | CompanionOptions;
  /** As in `CreateBuildRequest`. */
  needs?: NeedsRequest;
  needsExcluded?: string[];
  /** Names of Support Gems that are never a Support Gem of the trigger skill (the ones the planner holds a fact about); unknown names are ignored. */
  needsSupportsExcluded?: string[];
  needsGate?: string[];
  /** Gem id of an active skill to calculate with instead of the build's own main skill (a stand-in); left out: the build's own. */
  skill?: string;
  /** As in `CreateBuildRequest`: unique items to wear. */
  uniques?: UniqueWear[];
  /** Also measure what each piece of the planner's gear would bring one gear tier higher (`slotUpgrades` of the answer); left out: not measured (it costs about as much as the gear choice itself). */
  slotUpgrades?: boolean;
}

/** The passive tree to put into the loaded build (items, skills and configuration stay). */
export interface TreeSpec {
  className: string;
  ascendancyName: string;
  level: number;
  nodes: number[];
  attributeChoices: Record<string, Attribute>;
  /** Left out: points of nodes still in `nodes` stay in the weapon set they were in. */
  weaponSetNodes?: Record<string, number[]>;
}

export interface TreeResult {
  stats: Stats;
  /** Node ids of the request that PoB2's tree does not have (they are ignored). */
  unknownNodes: number[];
  points: PointsInfo;
}

/**
 * A tree to calculate as a difference to the tree the worker holds (the display tree: the pool brings a helper to it first; node ids are PoB2's, as in `BuildInfo.nodes`). `remove` must be
 * complete: PoB2 does not take away nodes that only hang on a removed one, so the caller lists them too. The build is not
 * changed by evaluating.
 */
export interface NodeChange {
  add: number[];
  remove: number[];
  /** The choice of each attribute node in `add`, keyed by node id. An added attribute node without one is refused. */
  attributes?: Record<string, Attribute>;
}

/** Why a candidate of `evaluateMany` has no numbers. `index` is its position in the request. */
export interface EvaluationError {
  index: number;
  message: string;
}

/** The value of a stat key for nodePower; "FullDPS" is the roll-up over all skills. */
export type PowerStat = StatKey | "FullDPS";

/** The places a unique item is measured in, in the order the answers keep (api.lua `UNIQUE_SLOTS`; a ring is measured in Ring 1). */
export const UNIQUE_SLOTS = [
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Amulet",
  "Ring 1",
  "Belt",
  "Weapon 1",
  "Weapon 2",
] as const;
export type UniqueSlot = (typeof UNIQUE_SLOTS)[number];

/** The places a unique item can be worn in, in the order requests keep: the ranking's places and the second ring (the same rings as `Ring 1`). */
export const WEAR_SLOTS = [
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Amulet",
  "Ring 1",
  "Ring 2",
  "Belt",
  "Weapon 1",
  "Weapon 2",
] as const;
export type WearSlot = (typeof WEAR_SLOTS)[number];

/** A unique item a made build wears (request field `uniques` of `createBuild` and `checkpoint`): at most one per place. */
export interface UniqueWear {
  slot: WearSlot;
  /** The item's name as `rankUniques` answers it. */
  name: string;
}

/** What the engine says of one requested unique item (answer field `uniques`). */
export interface WornUnique {
  slot: WearSlot;
  name: string;
  base: string;
  levelRequirement: number;
  /** False when the character level is below the requirement: the place keeps the planner's rare piece. */
  worn: boolean;
  /** The text of each line PoB2 does not calculate (at the middle of its range). */
  notCalculated: string[];
  /** The first skill the item grants, or null. */
  grantsSkill: string | null;
  /** Attributes the build lacks for the item as it is built now. */
  unmetAttributes: Array<{ attribute: "str" | "dex" | "int"; required: number; have: number }>;
}

/** One candidate worn, as `measureWorn` calculated it: the changes are ratios minus one against the build as held. */
export interface WornMeasure {
  slot: WearSlot;
  name: string;
  damageChange: number;
  survivalChange: number;
  /** The three elemental resistances with the item worn and the other pieces taking over (as `gearCheck`). */
  resistances: GearCheckElement[];
}

/** One elemental resistance as a calculation has it: what counts, and the cap. */
export interface ItemCheckResistance {
  element: "Fire" | "Cold" | "Lightning";
  total: number;
  cap: number;
}

/** What a pasted item does in one place (api.lua `checkItem`): the build as it is, and with the item there instead. */
export interface ItemCheckSlot {
  slot: WearSlot;
  /** What the place holds now; null for an empty place. `assumed` is true only for the planner's own rare piece. */
  replaces: { name: string; assumed: boolean } | null;
  before: Stats;
  after: Stats;
  resistancesBefore: ItemCheckResistance[];
  resistancesAfter: ItemCheckResistance[];
  levelRequirement: number;
  characterLevel: number;
  unmetAttributes: Array<{ attribute: "str" | "dex" | "int"; required: number; have: number }>;
  /** The text of each line PoB2 does not calculate. */
  notCalculated: string[];
  /** A skill the item grants that the item in the place does not, or null. */
  grantsSkill: string | null;
  /** A two-handed weapon in Weapon 1: the item in Weapon 2 comes off. */
  twoHandedOffhand: boolean;
  /** A weapon that is not a bow in Weapon 1: the quiver in Weapon 2 comes off. */
  quiverOff: boolean;
}

/** The answer of `checkItem`: blocks by damage change descending, then the fixed order of the places. */
export interface ItemCheck {
  item: { name: string; base: string; rarity: string };
  /** False when the build wears only the planner's own pieces. */
  ownItems: boolean;
  slots: ItemCheckSlot[];
}

/** How many unique items fit each place of the build the worker holds (api.lua `listUniques`); nothing is calculated. */
export interface UniqueCounts {
  total: number;
  slots: Array<{ slot: UniqueSlot; count: number }>;
  /** Items left out: not released, from the race list, or restricted to another class. */
  skipped: { unreleased: number; race: number; classRestricted: number };
}

/** One unique item put in its place in the build as it stands, as the engine calculated it (api.lua `rankUniques`). */
export interface UniqueCandidate {
  name: string;
  base: string;
  slot: UniqueSlot;
  levelRequirement: number;
  /** Damage figure with the item against the build as it is, as a ratio minus one. */
  damageChange: number;
  /** Total effective hit points likewise. */
  survivalChange: number;
  /** Attributes the build would lack for the item, with the item worn. */
  unmetAttributes: Array<{ attribute: "str" | "dex" | "int"; required: number; have: number }>;
  /** The text of each line PoB2 does not calculate (at the middle of its range). */
  notCalculated: string[];
  /** The first skill the item grants that the item held in the place does not; the numbers leave out what it does. */
  grantsSkill: string | null;
  /** The swap lowers the total effective hit points. */
  costsSurvival: boolean;
  /** The league the item is tied to in PoB2's data, or null. */
  league: string | null;
  /** The variant PoB2 chose, or null when the item has none. */
  variant: string | null;
  /** Only in the pool's ranking, for the candidates of its pre-selection: the numbers with the item worn (`measureWorn`). */
  worn?: { damageChange: number; survivalChange: number };
}

/** A part of the ranking: `limit` items from `offset` in the order `listUniques` counts them, by place, damage descending, name. */
export interface UniqueChunk {
  total: number;
  offset: number;
  limit: number;
  candidates: UniqueCandidate[];
}

export interface RequestMap {
  /** Starts PoB2. `files` are the manifest's files, path relative to the PoB2 root, loaded by files.ts. */
  init: { files: Array<[string, Uint8Array]> };
  /** Loads a build (PoB2 XML) and calculates it. */
  loadBuild: { xml: string };
  /** The skills to choose from; no change to the build. */
  listSkills: Record<string, never>;
  /** The ids (default: all of listSkills) of the skills that give a damage figure. Leaves the worker without the build it held. */
  usableSkills: { ids?: string[] };
  /** No calculation: how many unique items fit each place (api.lua `listUniques`). `slots` limits it to some places. */
  listUniques: { slots?: UniqueSlot[] };
  /** A part of the unique items measured in the build as it stands (api.lua `rankUniques`); the build is not changed. */
  rankUniques: { slots?: UniqueSlot[]; offset?: number; limit?: number };
  /** Unique items worn in the build as held, with the other pieces taking over their resistances (api.lua `measureWorn`); the build is not changed. */
  measureWorn: { candidates: UniqueWear[]; tier?: GearTier };
  /** An item as the game copies it, measured in each place it fits (api.lua `checkItem`); the build is not changed. */
  checkItem: { text: string; slot?: WearSlot };
  /** The rules PoB2 holds, as JSON text (api.lua `rules`); the same text every time. No change to the build. */
  rules: Record<string, never>;
  /** The ids of the passive nodes with stat lines of one PoB2 tree (api.lua `treeNodeIds`; `version` is a folder name like "0_5", default the newest). No change to the build. */
  treeNodeIds: { version?: string };
  /** The passive nodes of one PoB2 tree that change with the class, with the name and stat lines of each option (api.lua `classVariants`; `version` as in `treeNodeIds`). No change to the build. */
  classVariants: { version?: string };
  /** A build's XML converted to a tree PoB2 knows (`to`, a folder like "1_0"; default the newest), the way the Tree tab's Convert does (api.lua `convertBuildXml`); the worker holds the loaded build afterwards. */
  convertBuildXml: { xml: string; to?: string };
  /** The level and support rules of one skill (api.lua `skillRules`), with its `role` (api.lua `roleOf`) and its `description` text (null when PoB2 has none). No change to the build. */
  skillRules: { skill: string };
  /** Replaces the build in the worker by a new one made from the request. */
  createBuild: CreateBuildRequest;
  /** Replaces the gear that createBuild made by the gear of another tier; tree, skills and support gems stay. */
  setGearTier: { tier: GearTier };
  /** Chooses the support gems of a made build again, without the gems (ids) left out. */
  setSupports: { exclude: string[]; onlyIfBetter?: boolean; supportsExcluded?: string[] };
  /** Chooses the helper skills again without the skills in `exclude`; the Support Gems of the main skill stay. */
  setCompanions: CompanionOptions;
  /** The made build at a character level with a partial tree; the worker's build is changed. */
  checkpoint: CheckpointRequest;
  setTree: { tree: TreeSpec };
  setMainSkill: { index: number };
  exportBuild: Record<string, never>;
  /** No calculation: the lines of the allocated nodes and equipped items that PoB2 did not (fully) understand. */
  uncounted: Record<string, never>;
  /** No calculation: the .build file for the game's build planner, from PoB2's own exporter. */
  exportGameFile: { name?: string };
  evaluate: NodeChange;
  evaluateMany: { candidates: NodeChange[] };
  /** Default node list: every unallocated node of the normal tree and of the build's own ascendancy. */
  nodePower: { stat: PowerStat; nodeIds?: number[]; attributes?: boolean };
  /** No calculation: the nodes `nodePower` calculates by default, grouped by equal effect. */
  powerGroups: Record<string, never>;
}

/** Time and memory of the request, taken in the worker. */
export interface Measure {
  /** Time the request took inside the worker, ms. */
  calcMs: number;
  memoryBytes: number;
  luaKb: number;
  /** Only on the first loadBuild of a worker: what it spent in translating and compiling files it loaded then. */
  compile?: { translateMs: number; compileMs: number; files: number; translated: number };
}

export interface ResultMap {
  init: {
    /** Time to load and start the WebAssembly module, ms. */
    instantiateMs: number;
    /** From the first byte written to the file system until PoB2 is ready, ms. */
    startupMs: number;
    /** Writing the shims and the files of PoB2 into the in-memory file system, ms. */
    writeMs: number;
    /** Time PoB2's own start-up took inside Lua, ms (it holds translateMs, compileMs and the rest). */
    luaStartMs: number;
    /** Of luaStartMs: translating the syntax of PoB2's files (dialect.lua), summed over the files, ms. */
    translateMs: number;
    /** Of luaStartMs: compiling the translated files with `load`, summed, ms. */
    compileMs: number;
    /** How many Lua files were translated and compiled during the start-up. */
    luaFiles: number;
    /** Of luaFiles: how many went through the tokenizer, and their size in bytes. */
    luaTranslated: number;
    luaTranslatedBytes: number;
    /** Size of the WebAssembly memory, bytes. */
    memoryBytes: number;
    luaKb: number;
  };
  loadBuild: Measure & { build: BuildInfo };
  listSkills: Measure & { skills: SkillInfo[] };
  usableSkills: Measure & { ids: string[] };
  listUniques: Measure & UniqueCounts;
  rankUniques: Measure & UniqueChunk;
  measureWorn: Measure & { candidates: WornMeasure[] };
  checkItem: Measure & { check: ItemCheck };
  rules: Measure & { text: string };
  /** JSON text: version, ids (sorted numerically). */
  treeNodeIds: Measure & { text: string };
  /** JSON text: version, nodes (id and options with key, name, stats). */
  classVariants: Measure & { text: string };
  convertBuildXml: Measure & { conversion: TreeConversion };
  /** JSON text: skill, name, role, description (string or null), naturalMaxLevel, levels, supports. */
  skillRules: Measure & { text: string };
  createBuild: Measure & { build: NewBuildInfo };
  setGearTier: Measure & { build: NewBuildInfo };
  setSupports: Measure & { build: NewBuildInfo };
  setCompanions: Measure & { build: NewBuildInfo };
  checkpoint: Measure & { build: CheckpointInfo };
  setTree: Measure & TreeResult;
  setMainSkill: Measure & { stats: Stats };
  exportBuild: Measure & { xml: string };
  uncounted: Measure & { lines: UncountedLine[] };
  exportGameFile: Measure & GameFile;
  evaluate: Measure & { stats: Stats };
  /** `results[i]` is null where `errors` has an entry with `index` i. */
  evaluateMany: Measure & { results: (Stats | null)[]; errors: EvaluationError[] };
  /**
   * `power[id]` = the stat with that one node added minus the stat of `base` (as PoB2's heat map reads it). Nodes PoB2
   * gives no power (no mods, already allocated, granted) have no entry; a value is null where PoB2's number was not finite.
   */
  /** Groups of node ids with the same mods (so the same power), ids ascending, groups by first id. */
  powerGroups: Measure & { groups: number[][] };
  nodePower: Measure & {
    base: Stats;
    power: Record<string, number | null>;
    /** The power of taking one attribute node with each choice; null when no attribute node is free. */
    attributes: Record<Attribute, number | null> | null;
  };
}

export type RequestType = keyof RequestMap;

export type Request = { [K in RequestType]: { id: number; type: K } & RequestMap[K] }[RequestType];

export type Reply =
  | { [K in RequestType]: { id: number; ok: true; type: K; result: ResultMap[K] } }[RequestType]
  | { id: number; ok: false; type: RequestType; error: string };

/**
 * A sign of life: posted by the worker from inside a running command (a few times a second while Lua works), so the page
 * can tell an engine that is slow from one that hangs. It carries no id and answers no request.
 */
export interface AliveMessage {
  type: "alive";
  /** The engine moved on in what it loads (a file compiled, a stage of the start done), not only that it runs. */
  progress?: true;
}

/** The steps the engine reports (app/engine/lua/prelude.lua, section 10); a closed list, the texts live in the interface. */
export type StepKey = "gear" | "supports" | "helpers" | "quests" | "numbers";

/** One step of a running command: `done` of `total` parts of the step `key`. Carries no id and answers no request. */
export interface StepMessage {
  type: "step";
  key: StepKey;
  done: number;
  total: number;
}

/** Everything a worker posts to the page. */
export type WorkerMessage = Reply | AliveMessage | StepMessage;
