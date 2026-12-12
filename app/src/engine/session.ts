// The calculation engine as the user sees it: when it starts, which build it holds, the numbers it gave, and how the
// tree on screen is kept in step with it. No JSX here. The signals are read by StatsBar and ImportDialog.
//
// Every number comes from the engine (Path of Building 2); nothing is computed here.
import { batch, computed, effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import { fitRequest, penaltyEntryAtLevel } from "../guide/fit";
import { type CampaignFile, campaignPack } from "../rules/campaign";
import { type SkillFactsFile, skillFactsPack } from "../rules/skill-facts";
import {
  finishApply,
  recordImport,
  recordNewBuild,
  recordOpen,
  recordProblem,
  recordUsable,
} from "../timings";
import {
  type Attribute,
  allocateNodes,
  type BuildState,
  createBuild,
  points as pointsOfBuild,
  setAscendancy,
  setAttribute,
  setLevel,
} from "../tree/build";
import { createHistory, type History, record } from "../tree/history";
import type { TreeGraph } from "../tree/model";
import { type ExtraPoints, extraPointsOf, NO_EXTRA_POINTS } from "../tree/rules";
import { type SaveWays, saveGameFile } from "../ui/game-file";
import { skillGroupName } from "../ui/skill-name";
import { EngineError, type StepInfo } from "./client";
import {
  GUIDE_CODE_MAX,
  GUIDE_STARTING,
  GUIDE_XML_MAX,
  type GuideTrees,
  guideCodeRefusal,
  guideTrees,
} from "./guide-code";
import { type HeldNeeds, needsOf } from "./needs";
import { decodePobCode, encodePobCode } from "./pob-code";
import type { NewBuildCode, Outcome, RankMeasure, RankMeasureRequest, UniqueRanking } from "./pool";
import type {
  BuildInfo,
  CheckpointRequest,
  ChosenCompanion,
  ChosenSupport,
  ChosenTrigger,
  CreateBuildRequest,
  GameFile,
  GearCheckElement,
  GearFacts,
  GearPlanPiece,
  GearTier,
  ItemCheck,
  PointsInfo,
  QuestChoice,
  RejectedCompanion,
  SkillGroup,
  SkillInfo,
  SkillUse,
  Stats,
  TreeConversion,
  TreeResult,
  TreeSpec,
  UncountedLine,
  UniqueWear,
  WearSlot,
  WornUnique,
} from "./protocol";
import { WEAR_SLOTS } from "./protocol";
import { treeVersionOf } from "./rules-pack";

/** What the player is told when a build saved on an older tree was converted (`TreeConversion`). */
export function conversionSentence(c: TreeConversion): string {
  const head = `This build was saved on passive tree ${c.from ?? "another version"}; it was converted to tree ${c.to ?? "on screen"}, the way Path of Building 2 converts a tree.`;
  if (c.dropped.length === 0) return `${head} No passive point was lost.`;
  const n = c.dropped.length;
  const of = c.held > 0 ? ` of ${c.held}` : "";
  const shown = c.names.length > 0 ? ` (${c.names.join(", ")}${n > c.names.length ? ", ..." : ""})` : "";
  return `${head} ${n}${of} passive points could not be kept, because they do not exist on that tree${shown}. The numbers differ from the original build.`;
}

/** The part of EnginePool the session uses (a fake in tests). */
export interface PoolLike {
  loadBuild(xml: string): Promise<Outcome<BuildInfo>>;
  setTree(tree: TreeSpec): Promise<Outcome<TreeResult>>;
  setMainSkill(index: number): Promise<Outcome<Stats>>;
  exportBuild(): Promise<string>;
  /** The .build file for the game's build planner, for the build on screen. */
  exportGameFile?(): Promise<GameFile>;
  /** The skills to choose from for a new build (engines of older tests lack it). */
  listSkills?(): Promise<SkillInfo[]>;
  /** The numbers `setTree` gives for a tree, calculated beside the display (a helper); the display tree stays. */
  verifyTree?(tree: TreeSpec): Promise<Outcome<Stats>>;
  /** An item as the game copies it, measured in each place it fits in the build on screen; nothing is kept (`EnginePool.checkItem`). */
  checkItem?(text: string, slot?: WearSlot): Promise<Outcome<ItemCheck>>;
  /** A build's XML converted to the newest tree PoB2 knows (`EnginePool.convertBuildXml`); engines of older tests lack it. */
  convertBuildXml?(xml: string, to?: string): Promise<TreeConversion>;
  /** The numbers of another build, a guide's XML, calculated beside the display; nothing is kept (`EnginePool.compareGuide`). */
  compareGuide?(xml: string): Promise<BuildInfo>;
  /** The ids of the skills that give a damage figure. */
  usableSkills?(): Promise<string[]>;
  /** Calls `listener` with the step of the command the player waits for (create, gear change, fit), null when it ends. */
  onStep?(listener: (step: StepInfo | null) => void): () => void;
  /** One build from nothing per skill, measured on the helpers; the build on screen is not changed. */
  rankSkills?(
    request: RankMeasureRequest,
    options?: {
      signal?: AbortSignal;
      onMeasure?: (measure: RankMeasure, done: number, total: number) => void;
    },
  ): Promise<RankMeasure[]>;
  /** The unique items measured in the build on screen, with the estimate for the pre-selection; no build is changed (`EnginePool.rankUniques`). */
  rankUniques?(options: {
    key?: string;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    worn?: { level: number; tier: GearTier };
  }): Promise<Outcome<UniqueRanking>>;
  /** The rules PoB2 holds as the engine's JSON text; no change to the build. */
  rules?(): Promise<string>;
  /** The level and support rules of one skill as the engine's JSON text; no change to the build. */
  skillRules?(skill: string): Promise<string>;
  /** The ids of the passive nodes with stat lines of one PoB2 tree (folder name like "0_5") as the engine's JSON text; no change to the build. */
  treeNodeIds?(version: string): Promise<string>;
  /** The passive nodes of one PoB2 tree that change with the class, with the text of each option, as the engine's JSON text; no change to the build. */
  classVariants?(version: string): Promise<string>;
  /** The lines of the build on screen that PoB2 did not (fully) understand. */
  uncounted?(): Promise<Outcome<UncountedLine[]>>;
  /** A build made from nothing, as a PoB code. */
  createBuildCode?(request: CreateBuildRequest): Promise<Outcome<NewBuildCode>>;
  /** The build on screen with gear, Support Gems and helper skills chosen again for its tree (`checkpoint`), as a PoB code. */
  fitCode?(request: CheckpointRequest): Promise<Outcome<NewBuildCode>>;
  /** The same for a proposal's tree, calculated beside the display: the build on screen is not changed. */
  fitOnHelper?(request: CheckpointRequest): Promise<Outcome<NewBuildCode>>;
  /** The evaluation workers calculate on this build (a PoB code) instead of the build on screen until `null` (see `EnginePool.setFrame`). */
  setFrame?(code: string | null): Promise<void>;
}

/** What the fit of a proposal's tree gave, for the rounds of Optimise: the numbers, what it chose, and the build as a PoB code. */
export interface FitAnswer {
  stats: Stats;
  /** `choiceKey` of the fit: equal when two fits chose the same gems, helper skills and gear mods. */
  choice: string;
  code: string;
}

/** Progress while the engine starts: files downloaded, or "start" once they are all there. */
export type StartProgress = { done: number; total: number } | "start";

export type EngineState =
  | { kind: "idle" }
  | { kind: "starting"; done: number; total: number; stage: "download" | "start" }
  | { kind: "ready" }
  | { kind: "calculating" }
  | { kind: "error"; message: string };

export interface ImportMapping {
  state: BuildState;
  /**
   * Nodes the graph has and a person can see, but that connect to nothing in the build (jewels that allocate
   * passives in a radius): graph indices. Drawn as allocated, read-only, counted, sent along on every setTree.
   */
  detached: number[];
  /** PoB2 node ids the tree cannot show at all (unknown, or not walkable); sent along on every setTree. */
  hidden: number[];
  /** Number of start nodes the build lists; the app implies them. */
  implied: number;
  /** Things worth saying that are not nodes (an ascendancy the app does not know). */
  warnings: string[];
  /** Weapon sets as graph indices (nodes the app knows only). */
  weaponSets: ReadonlySet<number>[];
}

/**
 * Puts what PoB2 holds for a build onto the tree of the app: class and ascendancy by name, level, nodes by PoB2 id
 * (= `GraphNode.id`) and attribute choices. Ids the app cannot allocate (unknown, masteries, not connected) are
 * returned in `extra`, so that nothing is lost.
 */
export function mapBuildInfo(graph: TreeGraph, info: BuildInfo): ImportMapping | { error: string } {
  const classIndex = graph.classes.findIndex((c) => c.name === info.className);
  if (classIndex < 0) return { error: `The build's class "${info.className}" is not in the passive tree.` };
  const warnings: string[] = [];
  let state = createBuild(classIndex, info.level);
  if (info.ascendancyName !== "") {
    const asc = graph.ascendancies.findIndex(
      (a) => a.classIndex === classIndex && a.name === info.ascendancyName && a.released,
    );
    if (asc >= 0) state = setAscendancy(graph, state, asc);
    else warnings.push(`The ascendancy ${info.ascendancyName} is not available in this tree.`);
  }
  const candidates: number[] = [];
  const hidden: number[] = [];
  const detached: number[] = [];
  let implied = 0;
  for (const id of new Set(info.nodes)) {
    const i = graph.indexById.get(id);
    const node = i === undefined ? undefined : graph.nodes[i];
    if (i === undefined || !node) hidden.push(id);
    else if (node.kind === "classStart" || node.ascendancyStart) implied++;
    else candidates.push(i);
  }
  state = allocateNodes(graph, state, candidates);
  for (const i of candidates) {
    if (state.allocated.has(i)) continue;
    if (graph.nodes[i]?.walkable) detached.push(i);
    else hidden.push(graph.nodes[i]?.id ?? -1);
  }
  for (const [id, attribute] of Object.entries(info.attributeChoices)) {
    const i = graph.indexById.get(Number(id));
    if (i !== undefined) state = setAttribute(graph, state, i, attribute);
  }
  const weaponSets = Object.values(info.weaponSetNodes).map(
    (ids) => new Set(ids.flatMap((id) => graph.indexById.get(id) ?? [])),
  );
  return {
    state,
    detached: detached.sort((a, b) => a - b),
    hidden: hidden.sort((a, b) => a - b),
    implied,
    warnings,
    weaponSets,
  };
}

/** The tree to send to PoB2 for a build state, with the nodes the app cannot edit (`extra`, PoB2 ids) added. */
export function treeSpecOf(graph: TreeGraph, state: BuildState, extra: readonly number[]): TreeSpec {
  const nodes = [...state.allocated].map((i) => graph.nodes[i]?.id ?? -1).filter((id) => id >= 0);
  const attributeChoices: Record<string, Attribute> = {};
  for (const [i, attribute] of state.attributes) {
    const id = graph.nodes[i]?.id;
    if (id !== undefined) attributeChoices[String(id)] = attribute;
  }
  return {
    className: graph.classes[state.classIndex]?.name ?? "",
    ascendancyName: graph.ascendancies[state.ascendancyIndex]?.name ?? "",
    level: state.level,
    nodes: [...new Set([...nodes.sort((a, b) => a - b), ...extra])],
    attributeChoices,
  };
}

export interface SessionDeps {
  graph: ReadonlySignal<TreeGraph | null>;
  history: Signal<History<BuildState> | null>;
  /** Resolves when the point rules by level are known (or cannot be); an import waits for it so that its extra points are counted by them. */
  pointRules?: () => Promise<void>;
  /** The folder of PoB2's tree that belongs to the tree on screen ("1_0"); a build saved on another tree is converted to it. */
  treeFolder?: () => string | null;
  /** Downloads PoB2 and starts the workers. */
  startPool: (onProgress: (p: StartProgress) => void) => Promise<PoolLike>;
  /** The engine part of the open build (what the last import or "New build" left): read on start, written after an import. */
  engineKeep: () => EngineKeep;
  /**
   * Called when an import or a build made from nothing is ready to replace the build on screen, before it does: the
   * library saves the open build, makes the entry for the new one and opens it. Not called for a resume, a gear change or
   * opening a build of the library. An import that fails never gets here, so it leaves no entry.
   */
  newEntry?: (entry: NewEntry) => Promise<void>;
  /** Called when a build made by "New build" has its numbers (not after a pasted import or a resume). */
  onBuildCreated?: () => void;
  /** Called after an import replaced the build (selection, targets, camera). */
  onImported?: () => void;
  /** Weapon sets of the imported build, for the point counter. */
  weaponSets?: Signal<readonly ReadonlySet<number>[]>;
  /** Detached nodes of the imported build as graph indices, for the tree and the point counter. */
  detached?: Signal<ReadonlySet<number>>;
  /** False once a class change or Reset has dropped the detached nodes (and with them the hidden ones). */
  detachedActive?: ReadonlySignal<boolean>;
  /** Points the imported build holds beyond the maximum; set on every import and resume. */
  extraPoints?: Signal<ExtraPoints>;
  /** What PoB2's own point count needs, from the engine's latest answer. */
  points?: Signal<PointsInfo | null>;
  clipboard?: { writeText(text: string): Promise<void> } | undefined;
  /** The ways to hand the build file for the game to the player (see ui/game-file.ts). */
  saveWays?: SaveWays;
  /** Pause after the last change of the build before it is sent, ms. Default 60. */
  debounceMs?: number;
  /**
   * Asked before a guide is compared: the sentence why not (a search or the best-build rule changes or holds the build), or
   * null. Also where a measurement that may wait gives way, so that the comparison does not stand behind it.
   */
  compareBlocked?: () => string | null;
}

/** A guide's build as the engine calculated it, with what its code holds besides. */
export interface GuideComparison {
  build: BuildInfo;
  trees: GuideTrees;
}

export const COMPARE_EMPTY = "Paste the code of a guide's build first.";
export const COMPARE_LINK = "This is a link. Open it, copy the build's code there and paste the code here.";
export const COMPARE_TOO_LONG =
  "This code is longer than any build code. Check that only the code was copied.";

export interface EngineKeep {
  read(): Promise<unknown>;
  /** Stores the engine part of the open build; `skillName` is the name of its main skill, for the list of builds. */
  write(value: unknown, skillName?: string | null): Promise<void>;
}

/** A build that is about to become the open one of the library (an import or a build made from nothing). */
export interface NewEntry {
  origin: "import" | "new-build";
  /** The build as the engine holds it, mapped onto the tree. */
  state: BuildState;
  /** The engine part to store with it. */
  engine: unknown;
  /** The name of its main skill; null when it has none. */
  skillName: string | null;
  /** True for a working build of a run (the best-build rule): it keeps one entry of its own and never takes a build over. */
  scratch?: boolean;
  /**
   * False once another build has replaced this one in the session (an open of another build, `reopen`). The entry is then
   * not made: the import ends without placing its build, and a library entry made for it would leave the screen's build
   * writing into the wrong entry.
   */
  current?: () => boolean;
}
const COPIED_MS = 2000;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Text the engine's Lua code raised: it names a Lua file and line or carries a stack trace. */
const isLuaText = (text: string): boolean => text.includes("stack traceback") || /\.lua:\d+:/.test(text);

/**
 * What the screen shows for an error: the error's own text, unless that is Lua's; then `sentence` shows and the raw text
 * goes to the Debug panel.
 */
function shownText(what: string, e: unknown, sentence: string): string {
  const text = message(e);
  if (!isLuaText(text)) return text;
  recordProblem(what, text);
  return sentence;
}
/** What the build as imported holds beyond the maximum of each pool (by PoB2's own count where the engine gave it). */
function extraOfImport(graph: TreeGraph, mapped: ImportMapping, info: PointsInfo): ExtraPoints {
  const free = new Set(info.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
  const counted = pointsOfBuild(graph, mapped.state, mapped.weaponSets, new Set(mapped.detached), {
    extra: info.extra,
    free,
  });
  return extraPointsOf(counted);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Imported {
  xml: string;
  code: string;
  /** Set when the build was made by "New build": its numbers assume gear of a tier for this level. */
  assumed?: AssumedGear;
  /** The main skill (the engine's index) the player had chosen; applied after loading when the build still has it. */
  mainSkill?: number;
}

const GEAR_TIERS: readonly GearTier[] = ["starter", "typical", "strong"];

/** A stored tier, or "typical" for anything else (what builds saved before the tiers existed were made with). */
const tierOf = (value: unknown): GearTier => GEAR_TIERS.find((t) => t === value) ?? "typical";

/** A support gem the player left out. */
export interface ExcludedSupport {
  id: string;
  name: string;
}

/** An input of a made build that a fit replaces. */
export interface FitChange {
  tier?: GearTier;
  /** Support Gem ids left out. */
  exclude?: string[];
  /** Helper skill ids left out. */
  companionsExclude?: string[];
  /** The unique items worn, one per place (an empty list: none). */
  uniques?: UniqueWear[];
}

/** The assumed gear as the engine reported it: what the "View" dialog shows. */
export interface AssumedGearPlan {
  pieces: GearPlanPiece[];
  check: GearCheckElement[];
  facts: GearFacts | null;
}

/** The plan of an engine answer for an AssumedGear, or nothing when the answer has none. */
function planOfMade(made: NewBuildCode): { gear?: AssumedGearPlan } {
  if (!made.gearPlan || made.gearPlan.length === 0) return {};
  return { gear: { pieces: made.gearPlan, check: made.gearCheck ?? [], facts: made.gearFacts ?? null } };
}

/** A stored plan, checked as far as the dialog needs it; anything else gives nothing. */
function storedPlan(value: unknown): { gear?: AssumedGearPlan } {
  if (!isRecord(value) || !Array.isArray(value.pieces)) return {};
  const ok = value.pieces.every(
    (p: unknown) =>
      isRecord(p) &&
      isText(p.slot) &&
      isText(p.base) &&
      Array.isArray(p.mods) &&
      p.mods.every((m: unknown) => isRecord(m) && isText(m.text) && isText(m.kind)),
  );
  if (!ok || value.pieces.length === 0) return {};
  const facts = isRecord(value.facts) ? value.facts : null;
  return {
    gear: {
      pieces: value.pieces as GearPlanPiece[],
      check: Array.isArray(value.check) ? (value.check as GearCheckElement[]) : [],
      facts:
        facts !== null &&
        typeof facts.prefixes === "number" &&
        typeof facts.suffixes === "number" &&
        typeof facts.roll === "number"
          ? (facts as unknown as GearFacts)
          : null,
    },
  };
}

/** What a build made by "New build" assumes: gear of a tier for this level and the support gems the planner picked. */
export interface AssumedGear {
  level: number;
  tier: GearTier;
  supports: ChosenSupport[];
  /** Support gems the player left out; the planner chose without them. */
  excluded: ExcludedSupport[];
  /** The pieces of the assumed gear with their mods, tiers and requirements, as the engine made them; absent in a build saved before it was kept. */
  gear?: AssumedGearPlan;
  /** True after the planner picked the gems again for an optimised tree and they changed; gone with the next change. */
  repicked?: boolean;
  /** True when gear, gems and helper skills were chosen for the tree the build holds (the fit); builds saved earlier have none. */
  fitted?: boolean;
  /**
   * The helper skills the planner chose, in the order chosen. Absent for a build made without the option (or saved before it
   * existed): the interface shows no line. An empty list means none were chosen. The gain is null for a skill the engine read
   * from a saved build.
   */
  companions?: ChosenCompanion[];
  /** The helper skills that reached the threshold but were not chosen, best gain first, with the reason. */
  companionsRejected?: RejectedCompanion[];
  /** The helper skills the player left out; the planner chose without them. */
  companionsExcluded?: ExcludedSupport[];
  /**
   * The skill the planner chose to trigger the main skill (its fact has `needs`), or null when none was usable. Absent for a
   * main skill without `needs` and for a build saved before it existed.
   */
  trigger?: ChosenTrigger | null;
  /** True after the planner chose the helper skills again for an optimised tree and the list changed; gone with the next change. */
  companionsRepicked?: boolean;
  /**
   * The quest rewards with a choice that the fit took, in the rules' order (all quests; the fit is made at the build's level).
   * Absent for a build saved before they were kept: the guide's steps then choose their own.
   */
  questChoices?: QuestChoice[];
  /**
   * The unique items the build wears, one per place, sorted by place: an input of the fit like the tier. Absent: the planner's
   * rare gear everywhere. Part of the build's fingerprint (`guideFingerprint`).
   */
  uniques?: UniqueWear[];
  /** What the engine said of them at the last fit (whether each is worn at the build's level, what PoB2 does not calculate); absent before a fit. */
  wornUniques?: WornUnique[];
}

/** The places in the order requests keep, then by name: the form `AssumedGear.uniques` and the requests keep. */
export function sortedUniques(list: readonly UniqueWear[]): UniqueWear[] {
  return list
    .map((u) => ({ slot: u.slot, name: u.name }))
    .sort(
      (a, b) =>
        WEAR_SLOTS.indexOf(a.slot) - WEAR_SLOTS.indexOf(b.slot) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
}

const isText = (x: unknown): x is string => typeof x === "string";
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

/**
 * The helper-skill fields of a stored build, checked. All absent (a build saved before them, or made without the option)
 * gives nothing, and the interface shows no line.
 */
function storedCompanions(
  a: { companions?: unknown; companionsRejected?: unknown; companionsExcluded?: unknown } | undefined,
): Pick<AssumedGear, "companions" | "companionsRejected" | "companionsExcluded"> {
  if (!Array.isArray(a?.companions)) return {};
  const chosen: ChosenCompanion[] = a.companions.flatMap((c: unknown) =>
    isRecord(c) && isText(c.id) && c.id !== "" && isText(c.name)
      ? [
          {
            id: c.id,
            name: c.name,
            role: isText(c.role) ? c.role : "",
            gemLevel: typeof c.gemLevel === "number" ? c.gemLevel : 0,
            spirit: typeof c.spirit === "number" ? c.spirit : 0,
            gain: typeof c.gain === "number" ? c.gain : null,
          },
        ]
      : [],
  );
  const rejected: RejectedCompanion[] = (
    Array.isArray(a.companionsRejected) ? a.companionsRejected : []
  ).flatMap((c: unknown) =>
    isRecord(c) && isText(c.id) && c.id !== "" && isText(c.name)
      ? [
          {
            id: c.id,
            name: c.name,
            role: isText(c.role) ? c.role : "",
            gain: typeof c.gain === "number" ? c.gain : 0,
            reason: isText(c.reason) ? c.reason : "",
          },
        ]
      : [],
  );
  const excluded: ExcludedSupport[] = (
    Array.isArray(a.companionsExcluded) ? a.companionsExcluded : []
  ).flatMap((c: unknown) =>
    isRecord(c) && isText(c.id) && c.id !== "" && isText(c.name) ? [{ id: c.id, name: c.name }] : [],
  );
  return { companions: chosen, companionsRejected: rejected, companionsExcluded: excluded };
}

/** The stored unique items, checked (a known place and a name, one per place); anything else gives nothing. */
function storedUniques(value: unknown, worn: unknown): Pick<AssumedGear, "uniques" | "wornUniques"> {
  if (!Array.isArray(value)) return {};
  const seen = new Set<string>();
  const list: UniqueWear[] = [];
  for (const u of value) {
    const slot = isRecord(u) ? WEAR_SLOTS.find((s) => s === u.slot) : undefined;
    if (!slot || !isRecord(u) || !isText(u.name) || u.name === "" || seen.has(slot)) continue;
    seen.add(slot);
    list.push({ slot, name: u.name });
  }
  if (list.length === 0) return {};
  const answer = Array.isArray(worn)
    ? worn.filter(
        (w: unknown): w is WornUnique =>
          isRecord(w) &&
          isText(w.name) &&
          isText(w.slot) &&
          typeof w.worn === "boolean" &&
          Array.isArray(w.notCalculated),
      )
    : [];
  return { uniques: sortedUniques(list), ...(answer.length > 0 && { wornUniques: answer }) };
}

/** The stored trigger skill, checked; anything else gives nothing. */
function storedTrigger(value: unknown): Pick<AssumedGear, "trigger"> {
  if (value === null) return { trigger: null };
  if (!isRecord(value) || !isText(value.id) || value.id === "" || !isText(value.name)) return {};
  return {
    trigger: {
      id: value.id,
      name: value.name,
      gemLevel: typeof value.gemLevel === "number" ? value.gemLevel : 0,
      figure: typeof value.figure === "number" ? value.figure : 0,
      ...(Array.isArray(value.supports) && {
        supports: value.supports.flatMap((s: unknown): ChosenSupport[] =>
          isRecord(s) && isText(s.name) && isText(s.id) && typeof s.tier === "number"
            ? [{ id: s.id, name: s.name, tier: s.tier }]
            : [],
        ),
      }),
    },
  };
}

/** The stored quest choices, checked; anything else gives nothing. */
function storedQuestChoices(value: unknown): Pick<AssumedGear, "questChoices"> {
  if (!Array.isArray(value)) return {};
  const list = value.flatMap((c: unknown): QuestChoice[] =>
    isRecord(c) && isText(c.key) && c.key !== ""
      ? [
          {
            key: c.key,
            option: isText(c.option) ? c.option : null,
            why: c.why === "damage" || c.why === "survival" ? c.why : null,
          },
        ]
      : [],
  );
  return { questChoices: list };
}

/** What a build assumes after the engine chose its helper skills: the answer's lists, and the names of the skills left out. */
function withCompanions(assumed: AssumedGear, made: NewBuildCode, exclude: string[]): AssumedGear {
  const known = [
    ...(assumed.companions ?? []),
    ...(assumed.companionsRejected ?? []),
    ...(assumed.companionsExcluded ?? []),
  ];
  return {
    ...assumed,
    level: made.level ?? assumed.level,
    companions: made.companions ?? [],
    companionsRejected: made.companionsRejected ?? [],
    companionsExcluded:
      made.companionsExcluded ??
      exclude.map((id) => ({ id, name: known.find((k) => k.id === id)?.name ?? id })),
  };
}

export function createSession(deps: SessionDeps) {
  const debounceMs = deps.debounceMs ?? 60;
  const weaponSets = deps.weaponSets ?? signal<readonly ReadonlySet<number>[]>([]);

  const engine = signal<EngineState>({ kind: "idle" });
  /** The numbers of the engine for the build on screen; null until a build is calculated. */
  const stats = signal<Stats | null>(null);
  /** What the main skill needs and how it reaches enemies, as the engine said it for the loaded build; null when unknown. */
  const skillUse = signal<SkillUse | null>(null);
  const skillGroups = signal<readonly SkillGroup[]>([]);
  /** The lines of the build on screen that PoB2 did not count; empty until known, and when the engine cannot say. */
  const uncounted = signal<readonly UncountedLine[]>([]);
  const mainSkill = signal(0);
  /** PoB2 ids of the nodes held without a connection (shown, read-only) and of those that cannot be shown. */
  const detachedNodes = signal<readonly number[]>([]);
  const hiddenNodes = signal<readonly number[]>([]);
  const detachedSet = deps.detached ?? signal<ReadonlySet<number>>(new Set());
  /** Everything the tree cannot edit; sent along on every setTree. */
  const active = deps.detachedActive ?? signal(true);
  const extraPoints = deps.extraPoints ?? signal<ExtraPoints>(NO_EXTRA_POINTS);
  const pointsInfo = deps.points ?? signal<PointsInfo | null>(null);
  const extraNodes = computed(() => (active.value ? [...detachedNodes.value, ...hiddenNodes.value] : []));
  const unknownNodes = signal(0);
  const warnings = signal<readonly string[]>([]);
  /** Weapon-set points as the build has them (PoB2 ids), carried unchanged. */
  const weaponSetNodes = signal<Record<string, number[]>>({});
  const importOpen = signal(false);
  const newBuildOpen = signal(false);
  /** Set while the build on screen came from "New build"; null after a pasted import. */
  const assumedGear = signal<AssumedGear | null>(null);
  /** "copied" for two seconds after a copy; "fallback" when the clipboard refused and the code is shown. */
  const copyState = signal<"idle" | "copied" | "fallback">("idle");
  const fallbackCode = signal("");
  /** The game file: "saved" and "copied" say where it went; "failed" that it went nowhere. */
  const gameFileState = signal<"idle" | "working" | "saved" | "copied" | "failed">("idle");

  // What the engine holds as the build on screen.
  let pool: PoolLike | null = null;
  let poolStart: Promise<PoolLike> | null = null;
  let imported: Imported | null = null;
  /**
   * Whether `imported` is set, as a signal: what is computed from the build on screen (`specKey`) must be computed again
   * when a stored build has been loaded into a tree that was already there (a restart), although no other signal changes.
   */
  const hasImport = signal(false);
  const importedKey = signal("");
  const importedMain = signal(0);
  /** Key of the tree last sent (or imported); a change of the build with another key is sent. */
  let syncedKey = "";
  let seq = 0;
  /** Counts the builds put on screen (an import, a new build, an opened one): work begun for one build leaves the next alone. */
  let builds = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let retry: (() => void) | null = null;
  let flushing: Promise<void> = Promise.resolve();

  const hasBuild = computed(() => stats.value !== null);
  /** True while gear, gems and helper skills are being chosen (a fit); the strip says so. */
  const fitting = signal(false);
  /** The label of the resistance penalty (PoB2's list) the last make or fit counted, e.g. "Act 2 (-10%)"; null before one. */
  const penaltyLabel = signal<string | null>(null);
  /**
   * How many builds are in the making: from the start of "New build" or a remake until the fit that follows has ended. The
   * numbers show before that (the frame's), so "has numbers" does not say that the build is the one to work on.
   */
  const makingCount = signal(0);
  const making = computed(() => makingCount.value > 0);
  /** The step of the command the player waits for (create, gear change, fit) as the engine reports it; null when none runs. */
  const step = signal<StepInfo | null>(null);
  /** False when the engine in use cannot fit (an older engine): nothing is then offered or done about it. */
  const canFit = signal(true);
  /** Fits calculated for proposals (`verify`), by their request, until a proposal is applied. */
  const fits = new Map<string, NewBuildCode>();
  /** The tree (`specKey`) gear, gems and helper skills were last chosen for; null while that is not known. */
  const fittedFor = signal<string | null>(null);
  /** What the last fit chose (`choiceKey`) for the build on screen; null when the build came from elsewhere since. */
  let heldChoice: string | null = null;

  const specKey = computed(() => {
    const g = deps.graph.value;
    const h = deps.history.value;
    if (!g || !h || !hasImport.value) return "";
    return JSON.stringify(treeSpecOf(g, h.present, extraNodes.value));
  });
  /** Nothing changed since the import: tree, attribute choices, level and main skill. */
  const edited = computed(
    () => hasBuild.value && (specKey.value !== importedKey.value || mainSkill.value !== importedMain.value),
  );

  /**
   * True for a made build whose gear, Support Gems and helper skills were not chosen for the tree it holds now: the tree changed
   * since the last fit, or the build was saved before fits existed. "Choose again" fits it.
   */
  const notFitted = computed(() => {
    const a = assumedGear.value;
    return (
      canFit.value && a !== null && hasBuild.value && (a.fitted !== true || specKey.value !== fittedFor.value)
    );
  });

  /** One line under the strip, empty when there is nothing to say. */
  const notice = computed(() => {
    const parts: string[] = [];
    const detached = active.value ? detachedNodes.value.length : 0;
    if (detached > 0)
      parts.push(
        `${plural(detached, "node", "nodes")} ${detached === 1 ? "is" : "are"} allocated without a connection and cannot be edited yet.`,
      );
    const hidden = active.value ? hiddenNodes.value.length : 0;
    if (hidden > 0)
      parts.push(
        `${plural(hidden, "node", "nodes")} of this build ${hidden === 1 ? "is" : "are"} not shown on the tree.`,
      );
    const unknown = active.value ? unknownNodes.value : 0;
    if (unknown > 0)
      parts.push(
        `${plural(unknown, "node", "nodes")} ${unknown === 1 ? "is" : "are"} unknown to Path of Building 2.`,
      );
    parts.push(...warnings.value);
    const e = engine.value;
    if (e.kind === "error") parts.push(e.message);
    return parts.join(" ");
  });

  function fail(e: unknown, again: () => void): void {
    retry = again;
    engine.value = {
      kind: "error",
      message: shownText("engine", e, "The engine could not do that. Try again."),
    };
  }

  function ensurePool(): Promise<PoolLike> {
    if (pool) return Promise.resolve(pool);
    if (!poolStart) {
      engine.value = { kind: "starting", done: 0, total: 0, stage: "download" };
      let total = 0;
      poolStart = deps
        .startPool((p) => {
          // the count of the files stays known in the start phase (the stats bar keeps its width)
          if (p !== "start") total = p.total;
          engine.value =
            p === "start"
              ? { kind: "starting", done: total, total, stage: "start" }
              : { kind: "starting", done: p.done, total: p.total, stage: "download" };
        })
        .then((p) => {
          pool = p;
          canFit.value = p.fitCode !== undefined;
          p.onStep?.((s) => {
            step.value = s;
          });
          return p;
        })
        .catch((e) => {
          poolStart = null;
          throw e;
        });
    }
    return poolStart;
  }

  /** Stores the engine part of the build on screen: what was imported, the gear it assumes and the main skill chosen. */
  async function keepEngine(): Promise<void> {
    if (!imported) return;
    const main = skillGroups.peek().find((x) => x.index === mainSkill.peek());
    await deps
      .engineKeep()
      .write({ version: 1, ...imported, mainSkill: mainSkill.peek() }, main ? skillGroupName(main) : null)
      .catch(() => {});
  }

  /** Loads the XML into the engine and puts the build on the tree. `resume`: keep a build the user already has. */
  async function runImport(
    imported0: Imported,
    resume: boolean,
    /** When the player started it (`performance.now()`), and the level for a build made from nothing; for the Debug panel. */
    measure?: { t0: number; newBuildLevel?: number; gearSwitch?: boolean; open?: boolean },
    /** Set for an import or a new build: it gets an entry of its own in the library. */
    origin?: NewEntry["origin"],
    /** A working build of a run: see `NewEntry.scratch`. */
    scratch = false,
  ): Promise<void> {
    let next = imported0;
    const g = deps.graph.value;
    if (!g) return;
    const mine = ++seq;
    // another build replaces the one on screen; a gear switch keeps the build
    if (!measure?.gearSwitch) builds++;
    clearTimeout(timer);
    timer = undefined;
    heldChoice = null;
    try {
      const p = await ensurePool();
      engine.value = { kind: "calculating" };
      // A build saved on an older tree is converted to the newest one first, as PoB2's Tree tab does it: the engine holds a
      // build on its own tree, and the tree on screen is the newest, so a node only the new tree has would be unknown to it.
      let dropped: string | null = null;
      // The engine is asked only when the XML names another tree (a text read, no round trip for the usual import). A conversion
      // that fails leaves the build as it is: loading it then says what is wrong, as it did before.
      const folder = deps.treeFolder?.() ?? null;
      if (
        p.convertBuildXml &&
        folder !== null &&
        guideTrees(next.xml).versions.some((v) => v !== null && v !== folder)
      ) {
        const conversion = await p.convertBuildXml(next.xml, folder).catch(() => null);
        if (mine !== seq) return;
        if (conversion?.converted) {
          next = { ...next, xml: conversion.xml };
          dropped = conversionSentence(conversion);
        }
      }
      const outcome = await p.loadBuild(next.xml);
      if (outcome.status !== "ok" || mine !== seq) return;
      await deps.pointRules?.();
      if (mine !== seq) return;
      const info = outcome.value;
      const mapped = mapBuildInfo(g, info);
      if ("error" in mapped) throw new Error(mapped.error);

      if (origin) {
        const main = info.skillGroups.find((x) => x.index === info.mainSkillGroup);
        await deps.newEntry?.({
          origin,
          state: mapped.state,
          engine: { version: 1, ...next },
          skillName: main ? skillGroupName(main) : null,
          ...(scratch && { scratch: true }),
          current: () => mine === seq,
        });
        if (mine !== seq) return;
      }

      const detachedIds = mapped.detached.map((i) => g.nodes[i]?.id ?? -1);
      const keep = resume && (deps.history.peek()?.present.allocated.size ?? 0) > 0;
      // A build restored from the last session is the imported one only while class and ascendancy are the same;
      // otherwise the detached nodes were dropped by a class change and are not shown again.
      const now = deps.history.peek()?.present;
      const sameBuild =
        !keep ||
        (now?.classIndex === mapped.state.classIndex &&
          now?.ascendancyIndex === mapped.state.ascendancyIndex);
      importedKey.value = JSON.stringify(treeSpecOf(g, mapped.state, [...detachedIds, ...mapped.hidden]));
      syncedKey = importedKey.value;
      // an import or a stored build: its gear belongs to the tree it holds (a fit sets this itself, after its import)
      if (!measure?.gearSwitch) fittedFor.value = importedKey.value;
      imported = next;
      batch(() => {
        hasImport.value = true;
        detachedNodes.value = sameBuild ? detachedIds : [];
        hiddenNodes.value = sameBuild ? mapped.hidden : [];
        detachedSet.value = new Set(sameBuild ? mapped.detached : []);
        warnings.value = dropped ? [dropped, ...mapped.warnings] : mapped.warnings;
        unknownNodes.value = 0;
        weaponSetNodes.value = info.weaponSetNodes;
        weaponSets.value = mapped.weaponSets;
        skillGroups.value = info.skillGroups;
        if (!keep) uncounted.value = [];
        mainSkill.value = info.mainSkillGroup;
        importedMain.value = info.mainSkillGroup;
        stats.value = info.stats;
        skillUse.value = info.skillUse ?? null;
        pointsInfo.value = info.points;
        // a switch of the gear tier changes nothing about the points
        if (!measure?.gearSwitch)
          extraPoints.value =
            measure?.newBuildLevel === undefined ? extraOfImport(g, mapped, info.points) : NO_EXTRA_POINTS;
        assumedGear.value = next.assumed ?? null;
        if (!keep) deps.history.value = createHistory(mapped.state);
      });
      refreshUncounted();
      // the gear dialog names the penalty of this build's level, also when no fit follows
      if (next.assumed && !measure?.gearSwitch)
        void penaltyAtLevel(deps.history.peek()?.present.level ?? next.assumed.level).catch(() => {});
      if (!keep) deps.onImported?.();
      if (measure && !measure.gearSwitch) {
        if (measure.open) recordOpen(measure.t0);
        else if (measure.newBuildLevel === undefined) recordImport(measure.t0);
        else recordNewBuild(measure.t0, measure.newBuildLevel);
      }
      engine.value = { kind: "ready" };
      retry = null;
      // The player's choice of main skill comes back when the build still has that skill.
      const wanted = next.mainSkill;
      if (
        wanted !== undefined &&
        wanted !== info.mainSkillGroup &&
        info.skillGroups.some((x) => x.index === wanted)
      )
        await chooseMainSkill(wanted);
      await keepEngine();
      // A build restored from the last session may differ from the imported one: bring the engine to it.
      if (keep) schedule(0);
    } catch (e) {
      // the retry keeps the context: a gear switch, a new build's level, a working build of a run
      if (mine === seq)
        fail(
          e,
          () =>
            void runImport(next, resume, measure && { ...measure, t0: performance.now() }, origin, scratch),
        );
    }
  }

  /**
   * The tree to send to the engine for a state of the build on screen. setTree keeps the weapon set of nodes that stay in
   * the tree only: a node taken out and put back (an Undo) would come back without its set, so the sets of the import go
   * along every time, as long as the build still derives from it.
   */
  function specOf(g: TreeGraph, state: BuildState): TreeSpec {
    const sets = weaponSetNodes.peek();
    return {
      ...treeSpecOf(g, state, extraNodes.peek()),
      ...(active.peek() && Object.keys(sets).length > 0 && { weaponSetNodes: sets }),
    };
  }

  /** Asks the engine for the lines it did not count, for the build as it is now; a failure leaves the list empty. */
  function refreshUncounted(): void {
    const p = pool;
    if (!p?.uncounted) return;
    p.uncounted().then(
      (outcome) => {
        if (outcome.status === "ok" && pool === p) uncounted.value = outcome.value;
      },
      () => {},
    );
  }

  /**
   * The numbers the engine gives for a state of the build on screen, calculated beside the display; null without a pool. For
   * a made build that is the fit of the state (the guide's last-step request on a helper), so a proposal shows what applying
   * it gives; the fitted build is kept for `applyFit`. For a build with its own items it is `setTree`.
   */
  async function fitProposal(state: BuildState): Promise<FitAnswer | null> {
    const g = deps.graph.peek();
    if (!pool || !g || !assumedGear.peek() || !pool.fitOnHelper) return null;
    await needsForMain();
    const request = fitRequestFor(state, await penaltyAtLevel(state.level));
    if (!request) return null;
    const outcome = await pool.fitOnHelper(request);
    if (outcome.status !== "ok" || !outcome.value.stats) return null;
    fits.set(JSON.stringify(request), outcome.value);
    // the proposals of up to three rounds are held, a few each
    if (fits.size > 12) fits.delete(fits.keys().next().value as string);
    return { stats: outcome.value.stats, choice: outcome.value.choice ?? "", code: outcome.value.code };
  }

  /** What a pasted item does for the build on screen. Reads only: no write, no revision. Refused without a build. */
  async function checkItem(text: string, slotName?: WearSlot): Promise<Outcome<ItemCheck>> {
    if (!pool?.checkItem || stats.peek() === null) throw new EngineError("Make or import a build first.");
    return await pool.checkItem(text, slotName);
  }

  /**
   * The numbers of a guide's build: its code is checked here (nothing reaches the engine that Path of Building 2 would stop
   * on), then calculated on a helper. Reads nothing from the library and writes nothing; the build on screen stays.
   */
  async function compareGuide(code: string): Promise<GuideComparison> {
    const text = code.trim();
    if (text === "") throw new EngineError(COMPARE_EMPTY);
    if (text.length > GUIDE_CODE_MAX) throw new EngineError(COMPARE_TOO_LONG);
    if (/https?:|pobb\.in|poe\.ninja/i.test(text.slice(0, 2000))) throw new EngineError(COMPARE_LINK);
    if (!pool?.compareGuide || stats.peek() === null) throw new EngineError("Make or import a build first.");
    const xml = await decodePobCode(text, GUIDE_XML_MAX);
    const rules = await rulesText();
    if ("error" in rules) throw new EngineError(rules.error);
    let version: string | null = null;
    try {
      version = treeVersionOf(JSON.parse(rules.text));
    } catch {
      throw new EngineError(GUIDE_STARTING);
    }
    const refusal = guideCodeRefusal(xml, version);
    if (refusal !== null) throw new EngineError(refusal);
    // only a code that will reach the engine stops the unique-item measurement
    const blocked = deps.compareBlocked?.() ?? null;
    if (blocked !== null) throw new EngineError(blocked);
    const p = pool;
    // the engine may have been restarted while the rules were read
    if (!p?.compareGuide) throw new EngineError("Make or import a build first.");
    return { build: await p.compareGuide(xml), trees: guideTrees(xml) };
  }

  async function verify(state: BuildState): Promise<Stats | null> {
    const g = deps.graph.peek();
    if (!pool || !g) return null;
    const fitted = await fitProposal(state);
    if (fitted) return fitted.stats;
    if (!pool.verifyTree) return null;
    const outcome = await pool.verifyTree(specOf(g, state));
    return outcome.status === "ok" ? outcome.value : null;
  }

  /** Sends the build on screen to the engine unless it already has it. */
  function send(): Promise<void> {
    timer = undefined;
    const g = deps.graph.peek();
    const h = deps.history.peek();
    if (!pool || !imported || !g || !h) return Promise.resolve();
    const key = specKey.peek();
    if (key === syncedKey) return Promise.resolve();
    syncedKey = key;
    const mine = ++seq;
    const spec = specOf(g, h.present);
    engine.value = { kind: "calculating" };
    const p = pool;
    const run = (async () => {
      try {
        const outcome = await p.setTree(spec);
        if (outcome.status !== "ok") return;
        unknownNodes.value = outcome.value.unknownNodes.length;
        pointsInfo.value = outcome.value.points;
        if (mine !== seq) return;
        stats.value = outcome.value.stats;
        refreshUncounted();
        finishApply();
        engine.value = { kind: "ready" };
        retry = null;
      } catch (e) {
        if (mine !== seq) return;
        syncedKey = ""; // the engine may be behind: send again on retry and on the next change
        fail(e, () => void send());
      }
    })();
    flushing = run;
    return run;
  }

  function schedule(ms: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void send(), ms);
  }

  /** What went wrong the last time the planner picked the support gems again by itself; empty otherwise. */
  const repickError = signal("");
  /** The same for the helper skills; they have a line of their own. */
  const repickCompanionsError = signal("");

  // Every change of the build after an import goes to the engine; the newest one counts.
  const stopSync = effect(() => {
    const key = specKey.value;
    if (!pool || !imported || key === "" || key === syncedKey) return;
    // The marker "picked again" belongs to the tree it was picked for.
    const now = assumedGear.peek();
    if (now?.repicked || now?.companionsRepicked) {
      const { repicked: _gone, companionsRepicked: _gone2, ...rest } = now;
      assumedGear.value = rest;
    }
    repickError.value = "";
    repickCompanionsError.value = "";
    // What was said about the game file belongs to the build as it was.
    if (gameFileState.peek() !== "working") gameFileState.value = "idle";
    schedule(debounceMs);
  });

  async function importCode(code: string): Promise<{ error: string | null; done: Promise<void> }> {
    const t0 = performance.now();
    const trimmed = code.trim();
    if (trimmed === "") return { error: "Paste a Path of Building 2 code first.", done: Promise.resolve() };
    let xml: string;
    try {
      xml = await decodePobCode(trimmed);
    } catch (e) {
      return { error: message(e), done: Promise.resolve() };
    }
    if (!deps.graph.peek()) return { error: "The passive tree is not loaded yet.", done: Promise.resolve() };
    importOpen.value = false;
    return { error: null, done: runImport({ xml, code: trimmed }, false, { t0 }, "import") };
  }

  /** Brings the engine state back from "starting" after work that did not end in an import. */
  function settle(): void {
    if (engine.peek().kind === "starting")
      engine.value = hasBuild.peek() ? { kind: "ready" } : { kind: "idle" };
  }

  /** The skills a new build can have as its main skill. Starts the engine when it is not running. */
  async function skills(): Promise<{ skills: SkillInfo[] } | { error: string }> {
    try {
      const p = await ensurePool();
      settle();
      if (!p.listSkills) return { error: "This engine cannot list skills." };
      return { skills: await p.listSkills() };
    } catch (e) {
      settle();
      return {
        error: shownText("skills", e, "The skills of this build could not be read. Try importing it again."),
      };
    }
  }

  /** The rules of PoB2 as text, from the engine (started when it is not running); an error text when it cannot say. */
  async function rulesText(): Promise<{ text: string } | { error: string }> {
    try {
      const p = await ensurePool();
      settle();
      if (!p.rules) return { error: "This engine cannot say the rules." };
      return { text: await p.rules() };
    } catch (e) {
      settle();
      return { error: shownText("rules", e, "The rules could not be read from the engine.") };
    }
  }

  /** The rules of one skill as text, from the engine; an error text for an unknown skill or when it cannot say. */
  async function skillRulesText(skill: string): Promise<{ text: string } | { error: string }> {
    try {
      const p = await ensurePool();
      settle();
      if (!p.skillRules) return { error: "This engine cannot say the rules of a skill." };
      return { text: await p.skillRules(skill) };
    } catch (e) {
      settle();
      return {
        error: shownText("skill rules", e, "The rules of this skill could not be read from the engine."),
      };
    }
  }

  /** The ids of the skills that can be a main skill; an error text when the engine cannot say. */
  async function usableSkills(): Promise<{ ids: Set<string> } | { error: string }> {
    try {
      const p = await ensurePool();
      settle();
      if (!p.usableSkills) return { error: "This engine cannot say which skills are usable." };
      const t0 = performance.now();
      const ids = await p.usableSkills();
      const total = (await p.listSkills?.())?.length ?? ids.length;
      recordUsable((performance.now() - t0) / 1000, ids.length, total);
      return { ids: new Set(ids) };
    } catch (e) {
      settle();
      return { error: shownText("usable skills", e, "Could not check which skills give a damage figure.") };
    }
  }

  /** The engine's code for a build made from a request, and its XML; an error sentence when it cannot be made. */
  async function makeCode(
    request: CreateBuildRequest,
    /** The caller fits right after: the engine makes the frame only when it can fit (see `CreateBuildRequest.skeleton`). */
    fitsAfter = false,
  ): Promise<{ error: string } | { made: NewBuildCode; xml: string; skeleton: boolean }> {
    let made: Outcome<NewBuildCode>;
    let skeleton = false;
    try {
      const p = await ensurePool();
      if (!p.createBuildCode) {
        settle();
        return { error: "This engine cannot create builds." };
      }
      skeleton = fitsAfter && request.gear !== false && !!p.fitCode;
      // a build at a level counts the resistance penalty of the act that level lies in, like the guide's step of that level
      const penalty = request.resistancePenalty ?? (await penaltyAtLevel(request.level));
      const asked = penalty === undefined ? request : { ...request, resistancePenalty: penalty };
      made = await p.createBuildCode(skeleton ? { ...asked, skeleton: true } : asked);
    } catch (e) {
      settle();
      // the engine's errors carry a Lua stack trace; the first line is the reason
      const first = message(e).split("\n")[0] ?? "";
      if (!/\.lua:\d+:/.test(first)) return { error: first };
      recordProblem("new build", message(e));
      return { error: "The build could not be made. Try again." };
    }
    settle();
    if (made.status !== "ok") return { error: "Another build was requested meanwhile." };
    if (made.value.skillDisabled !== null)
      return { error: `This skill cannot be used: ${made.value.skillDisabled}` };
    try {
      return { made: made.value, xml: await decodePobCode(made.value.code), skeleton };
    } catch (e) {
      return { error: message(e) };
    }
  }

  /** What a build made from `request` assumes, from the engine's answer. */
  const assumedOf = (request: CreateBuildRequest, made: NewBuildCode): AssumedGear => ({
    level: request.level,
    tier: made.gearTier ?? "typical",
    supports: made.supports ?? [],
    excluded: [],
    ...planOfMade(made),
    ...(request.uniques && request.uniques.length > 0 && { uniques: sortedUniques(request.uniques) }),
    ...(made.uniques !== undefined &&
      request.uniques &&
      request.uniques.length > 0 && { wornUniques: made.uniques }),
    // the line exists for a build made with the option when the engine answered, whatever it chose
    ...(request.companions &&
      made.companions !== undefined && {
        companions: made.companions,
        companionsRejected: made.companionsRejected ?? [],
        companionsExcluded: made.companionsExcluded ?? [],
      }),
    ...(made.trigger !== undefined && { trigger: made.trigger }),
  });

  /** The full build for a request whose frame could not be fitted: made and imported like a build made without a frame. */
  async function keepFull(request: CreateBuildRequest, scratch: boolean, t0: number): Promise<void> {
    const code = await makeCode(request);
    if ("error" in code) return;
    await runImport(
      { xml: code.xml, code: code.made.code, assumed: assumedOf(request, code.made) },
      false,
      { t0, newBuildLevel: request.level },
      "new-build",
      scratch,
    );
  }

  /** The skills the engine lists and the skill facts of the game version, read once (both are fixed for the pinned data). */
  let needsSources: Promise<{
    facts: SkillFactsFile | null;
    skills: readonly SkillInfo[];
  } | null> | null = null;
  function readNeedsSources(): Promise<{
    facts: SkillFactsFile | null;
    skills: readonly SkillInfo[];
  } | null> {
    needsSources ??= (async () => {
      const rules = await rulesText();
      const list = await skills();
      if ("error" in rules || "error" in list) return null;
      try {
        const pack = await skillFactsPack(treeVersionOf(JSON.parse(rules.text)));
        return { facts: pack?.file ?? null, skills: list.skills };
      } catch {
        return null;
      }
    })();
    const reading = needsSources;
    // an answer that could not be read is read again next time
    void reading.then((x) => {
      if (x === null && needsSources === reading) needsSources = null;
    });
    return reading;
  }

  /** The skill facts of the game version the rules name; null when there is no file for it or the rules cannot be read. */
  async function skillFacts(): Promise<SkillFactsFile | null> {
    return (await readNeedsSources())?.facts ?? null;
  }

  /** What the main skill needs (the `needs` of its fact), by the skill's name; null when nothing, or when the facts cannot be read. */
  async function needsOfSkillName(name: string | null): Promise<HeldNeeds | null> {
    if (name === null) return null;
    const sources = await readNeedsSources();
    return sources === null ? null : needsOf(sources.facts, name, sources.skills);
  }

  /** The `needs` of the build on screen's main skill, as last read by `needsForMain`; `fitRequestFor` takes it from here. */
  let needsHeld: HeldNeeds | null = null;

  /** Reads what the main skill of the build on screen needs and keeps it for `fitRequestFor`. */
  async function needsForMain(): Promise<HeldNeeds | null> {
    const main = skillGroups.peek().find((x) => x.index === mainSkill.peek());
    needsHeld = await needsOfSkillName(main ? skillGroupName(main) : null);
    return needsHeld;
  }

  /** The request with the `needs` of its skill, when the skill's fact has them. */
  async function withNeeds(request: CreateBuildRequest): Promise<CreateBuildRequest> {
    const sources = await readNeedsSources();
    const name = sources?.skills.find((s) => s.id === request.skill)?.name ?? null;
    const held = await needsOfSkillName(name);
    return held
      ? {
          ...request,
          needs: held.request,
          needsExcluded: held.excluded,
          needsSupportsExcluded: held.supportsExcluded,
          needsGate: held.gate,
        }
      : request;
  }

  /** Makes a build from nothing in the engine and imports it like a pasted one. */
  async function createBuild(
    given: CreateBuildRequest,
    /** `scratch`: a working build of the best-build rule (one entry reused for every build of the run). */
    options: { scratch?: boolean } = {},
  ): Promise<{ error: string | null; done: Promise<void> }> {
    const t0 = performance.now();
    const failed = (error: string) => ({ error, done: Promise.resolve() });
    if (!deps.graph.peek()) return failed("The passive tree is not loaded yet.");
    makingCount.value++;
    const made = () => {
      makingCount.value--;
    };
    // a main skill that needs another skill gets it chosen: the request names what it needs
    const request = await withNeeds(given).catch((e) => {
      made();
      throw e;
    });
    // the fit right after chooses gear, Support Gems and helper skills from the request alone, so the engine makes the frame
    // only; what the frame says about them is left out here, the fit's answer replaces it
    const code = await makeCode(request, true).catch((e) => {
      made();
      throw e;
    });
    if ("error" in code) {
      made();
      return failed(code.error);
    }
    if (options.scratch !== true) newBuildOpen.value = false;
    const assumed = assumedOf(request, code.skeleton ? { ...code.made, gearPlan: undefined } : code.made);
    // the fit that follows the import starts a moment after the build shows: the gear controls stay disabled in between
    const holdFirst = pool?.fitCode ? holdFitting() : () => {};
    const loading = runImport(
      { xml: code.xml, code: code.made.code, assumed },
      false,
      {
        t0,
        newBuildLevel: request.level,
      },
      "new-build",
      options.scratch === true,
    );
    // runImport counted this build before its first await: another build opened meanwhile gets no fit and no Optimise of this one
    const owner = builds;
    return {
      error: null,
      done: loading.then(
        async () => {
          if (owner !== builds) {
            holdFirst();
            made();
            return;
          }
          try {
            // the gear the engine made on the empty tree is chosen again the way every fit chooses it
            if (assumedGear.peek() !== null && engine.peek().kind === "ready" && pool?.fitCode) {
              const fit = await fitBuild();
              // a frame whose fit failed is no build to keep: make the full one as before
              if (fit.error !== null && code.skeleton) await keepFull(request, options.scratch === true, t0);
            }
          } finally {
            holdFirst();
          }
          made();
          if (assumedGear.peek() !== null && engine.peek().kind === "ready") deps.onBuildCreated?.();
        },
        (e) => {
          holdFirst();
          made();
          throw e;
        },
      ),
    };
  }

  /**
   * Makes the build on screen again for another character level and/or main skill (`skillId`), in place: the same library
   * entry, the tree kept as far as the engine accepts it (the engine's answer to the tree decides, as for any change), the
   * gear tier and the helper skills as they were, the support gems left out stay left out. Only builds made by "New build".
   */
  async function remake(change: { level?: number; skillId?: string }): Promise<{ error: string | null }> {
    makingCount.value++;
    try {
      return await remakeNow(change);
    } finally {
      makingCount.value--;
    }
  }

  async function remakeNow(change: { level?: number; skillId?: string }): Promise<{ error: string | null }> {
    const assumed = assumedGear.peek();
    const g = deps.graph.peek();
    const h = deps.history.peek();
    if (!assumed || !imported || !g || !h)
      return { error: "Only a build made by the planner (New build) can change its level or main skill." };
    // another build opened meanwhile is left alone
    const owner = builds;
    const state = h.present;
    let skillId = change.skillId;
    if (skillId === undefined) {
      const list = await skills();
      if ("error" in list) return { error: list.error };
      const main = skillGroups.peek().find((x) => x.index === mainSkill.peek());
      const name = main ? skillGroupName(main) : "";
      skillId = list.skills.find((s) => s.name === name)?.id;
      if (skillId === undefined)
        return { error: "The main skill of this build is not one the engine can make a build for." };
    }
    const level = change.level ?? assumed.level;
    const ascendancyName = g.ascendancies[state.ascendancyIndex]?.name;
    const request: CreateBuildRequest = await withNeeds({
      className: g.classes[state.classIndex]?.name ?? "",
      ...(ascendancyName ? { ascendancyName } : {}),
      level,
      skill: skillId,
      gear: assumed.tier,
      ...(assumed.companions !== undefined && {
        companions: { exclude: (assumed.companionsExcluded ?? []).map((x) => x.id) },
      }),
      // the unique items stay; another main skill may not use a weapon, so the weapons go with it
      ...(assumed.uniques &&
        (() => {
          const kept = assumed.uniques.filter(
            (u) => change.skillId === undefined || !u.slot.startsWith("Weapon"),
          );
          return kept.length > 0 ? { uniques: kept } : {};
        })()),
    });
    // a tree change waiting for its turn goes to the engine first
    if (timer !== undefined) {
      clearTimeout(timer);
      await send();
    } else await flushing;
    if (owner !== builds) return { error: null };
    const t0 = performance.now();
    const before = engine.peek();
    engine.value = { kind: "calculating" };
    const code = await makeCode(request, true);
    if (owner !== builds) return { error: null };
    if ("error" in code) {
      engine.value = before;
      return { error: code.error };
    }
    const leftOut = assumed.excluded.map((x) => x.id);
    // from the history as it is now: a tree change made while the build was made stays, with its undo step
    const cur = deps.history.peek();
    if (change.level !== undefined && cur) deps.history.value = record(cur, setLevel(cur.present, level));
    const shown = (c: { made: NewBuildCode; skeleton: boolean }) =>
      assumedOf(request, c.skeleton ? { ...c.made, gearPlan: undefined } : c.made);
    // the fit that follows the import starts a moment after the build shows: the gear controls stay disabled in between
    const holdFirst = pool?.fitCode ? holdFitting() : () => {};
    try {
      await runImport({ xml: code.xml, code: code.made.code, assumed: shown(code) }, true, {
        t0,
        gearSwitch: true,
      });
      if (owner !== builds) return { error: null };
      const now = engine.peek();
      if (now.kind === "error") return { error: now.message };
      if (!pool?.fitCode) return { error: null };
      const fit = await fitBuild({ exclude: leftOut });
      if (fit.error === null || !code.skeleton) return fit;
      // a frame whose fit failed is no build to keep: the full one, as before
      const full = await makeCode(request);
      if (!("error" in full) && owner === builds)
        await runImport({ xml: full.xml, code: full.made.code, assumed: shown(full) }, true, {
          t0,
          gearSwitch: true,
        });
      return fit;
    } finally {
      holdFirst();
    }
  }

  /**
   * Asks the engine to change what a build made by "New build" assumes. The engine answers with the build on screen as a PoB
   * code; it is imported like a pasted one, with the tree and the undo history kept. `next` gives what the build assumes
   * afterwards; its level is the one the engine made the gear and supports for.
   */
  async function changeAssumed(
    what: { problem: string; unsupported: string; failed: string; disabled: string },
    ask: (p: PoolLike) => (() => Promise<Outcome<NewBuildCode>>) | undefined,
    next: (made: NewBuildCode, assumed: AssumedGear) => AssumedGear,
    /** True when the answer changes nothing: it is not imported and the numbers stay as they are. */
    unchanged?: (made: NewBuildCode) => boolean,
  ): Promise<{ error: string | null }> {
    const assumed = assumedGear.peek();
    if (!assumed || !imported) return { error: "This build has no assumed gear to change." };
    // another build opened meanwhile is left alone: its engine part is not written with this one
    const owner = builds;
    const t0 = performance.now();
    let before = engine.peek();
    let made: Outcome<NewBuildCode>;
    try {
      const p = await ensurePool();
      const asking = ask(p);
      if (!asking) {
        settle();
        return { error: what.unsupported };
      }
      // a tree change waiting for its turn goes to the engine first, so that the change is made on the tree on screen
      if (timer !== undefined) {
        clearTimeout(timer);
        await send();
      } else await flushing;
      if (owner !== builds) return { error: null };
      // the state to return to is the one after that tree change, not the one before it
      before = engine.peek();
      engine.value = { kind: "calculating" };
      made = await asking();
    } catch (e) {
      settle();
      if (owner !== builds) return { error: null };
      engine.value = before;
      const first = message(e).split("\n")[0] ?? "";
      if (!/\.lua:\d+:/.test(first)) return { error: first };
      recordProblem(what.problem, message(e));
      return { error: what.failed };
    }
    settle();
    if (made.status !== "ok" || owner !== builds) return { error: null };
    if (made.value.skillDisabled !== null) {
      engine.value = before;
      return { error: `${what.disabled}: ${made.value.skillDisabled}` };
    }
    if (unchanged?.(made.value)) {
      engine.value = before;
      return { error: null };
    }
    let xml: string;
    try {
      xml = await decodePobCode(made.value.code);
    } catch (e) {
      engine.value = before;
      return { error: message(e) };
    }
    if (owner !== builds) return { error: null };
    // the marker "picked again" is set by the re-pick alone and gone with every other change
    const { repicked: _old, companionsRepicked: _old2, ...base } = assumed;
    const after = next(made.value, base);
    await runImport({ xml, code: made.value.code, assumed: after }, true, {
      t0,
      gearSwitch: true,
    });
    return { error: null };
  }

  /** The campaign facts and the rules text the penalties come from, read once; null when the rules cannot be read. */
  let penaltySources: Promise<{ text: string; campaign: CampaignFile | null } | null> | null = null;
  /**
   * The resistance penalty a made build is calculated with at a level: the act's entry of the engine's list, the endgame penalty
   * after the campaign (the guide's step of that level uses the same number). Undefined when the rules cannot be read.
   */
  async function penaltyAtLevel(level: number): Promise<number | undefined> {
    penaltySources ??= (async () => {
      const answer = await rulesText();
      if (!("text" in answer)) return null;
      try {
        const pack = await campaignPack(treeVersionOf(JSON.parse(answer.text)));
        return { text: answer.text, campaign: pack?.campaign ?? null };
      } catch {
        return { text: answer.text, campaign: null };
      }
    })();
    const sources = await penaltySources;
    if (sources === null) {
      penaltySources = null;
      return undefined;
    }
    const entry = penaltyEntryAtLevel(sources.text, sources.campaign, level);
    // the build on screen is made and fitted for this level: the gear dialog names the penalty its numbers count
    if (entry) penaltyLabel.value = entry.label === "" ? null : entry.label;
    return entry?.penalty;
  }

  /**
   * The request that fits a made build to a tree: the one the guide sends for its last step (`fitRequest`), for the build's
   * own level, tier, left-out gems and helper skills, with `change` replacing one of them. Null for a build without assumed gear.
   */
  function fitRequestFor(
    state: BuildState,
    penalty: number | undefined,
    change: FitChange = {},
  ): CheckpointRequest | null {
    const g = deps.graph.peek();
    const a = assumedGear.peek();
    if (!g || !a) return null;
    const sets = weaponSetNodes.peek();
    const spec = treeSpecOf(g, state, [...extraNodes.peek(), ...Object.values(sets).flat()]);
    const present = new Set(spec.nodes);
    return fitRequest({
      className: spec.className,
      ascendancyName: spec.ascendancyName,
      level: state.level,
      nodes: spec.nodes,
      attributeChoices: spec.attributeChoices,
      tier: change.tier ?? a.tier,
      exclude: change.exclude ?? a.excluded.map((x) => x.id),
      uniques: change.uniques ?? a.uniques,
      needs: needsHeld
        ? {
            request: needsHeld.request,
            excluded: needsHeld.excluded,
            supportsExcluded: needsHeld.supportsExcluded,
            gate: needsHeld.gate,
          }
        : undefined,
      companions:
        a.companions === undefined
          ? null
          : { exclude: change.companionsExclude ?? (a.companionsExcluded ?? []).map((x) => x.id) },
      resistancePenalty: penalty,
      weaponSetNodes: Object.fromEntries(
        Object.entries(sets).map(([key, ids]) => [key, ids.filter((id) => present.has(id))]),
      ),
    });
  }

  /** What a build assumes after a fit: the inputs (with `change` applied) and the engine's choices. */
  function assumedAfterFit(made: NewBuildCode, base: AssumedGear, change: FitChange): AssumedGear {
    const exclude = change.exclude ?? base.excluded.map((x) => x.id);
    const known = [...base.supports, ...base.excluded];
    // the unique items: the request's, or the build's own; the engine's say-so of them comes with the answer
    const { uniques: _held, wornUniques: _heldAnswer, ...baseRest } = base;
    const wearing = sortedUniques(change.uniques ?? base.uniques ?? []);
    const next: AssumedGear = {
      ...baseRest,
      ...(wearing.length > 0 && { uniques: wearing }),
      ...(wearing.length > 0 && made.uniques !== undefined && { wornUniques: made.uniques }),
      tier: change.tier ?? base.tier,
      level: made.level ?? base.level,
      supports: made.supports ?? [],
      excluded: exclude.map((id) => ({ id, name: known.find((k) => k.id === id)?.name ?? id })),
      fitted: true,
      ...planOfMade(made),
      ...(made.questChoices !== undefined && { questChoices: made.questChoices }),
      ...(made.trigger !== undefined && { trigger: made.trigger }),
    };
    return base.companions === undefined
      ? next
      : withCompanions(
          next,
          made,
          change.companionsExclude ?? (base.companionsExcluded ?? []).map((x) => x.id),
        );
  }

  /**
   * Chooses gear, Support Gems and helper skills of a made build again for the tree on screen: the engine's `checkpoint` with
   * the guide's last-step request, so the numbers are those of the guide's last step. The state of a made build is a function of
   * its inputs: class, skill, level, tier, tree, the gems and helper skills left out. `change` replaces one of the inputs. The
   * tree and the undo history stay.
   */
  async function fitBuild(change: FitChange = {}, use?: NewBuildCode): Promise<{ error: string | null }> {
    if (!assumedGear.peek() || !imported) return { error: "This build has no assumed gear to change." };
    // `fitting` is true from this call on, not from the engine's request: a tap in between finds the controls disabled
    const release = holdFitting();
    // a fit asked for one build is not made on another opened while it waited
    const owner = builds;
    // fits run one after another: a call waits for the earlier ones and fits on what they left (its change on top)
    const run = fitQueue.then(() => fitNow(change, use, owner));
    fitQueue = run.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await run;
    } finally {
      release();
    }
  }

  /** How many fits run, wait or are held (a made build whose first fit has not begun); `fitting` is true while any. */
  let fitHolds = 0;
  let fitQueue: Promise<void> = Promise.resolve();
  function holdFitting(): () => void {
    fitHolds++;
    fitting.value = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--fitHolds === 0) fitting.value = false;
    };
  }

  async function fitNow(
    change: FitChange,
    use: NewBuildCode | undefined,
    owner: number,
  ): Promise<{ error: string | null }> {
    if (owner !== builds) return { error: null };
    if (!assumedGear.peek() || !imported) return { error: "This build has no assumed gear to change." };
    const penalty = await penaltyAtLevel(deps.history.peek()?.present.level ?? 0);
    await needsForMain();
    if (owner !== builds) return { error: null };
    let key = "";
    let chose: string | null = null;
    const result = await changeAssumed(
      {
        problem: "gear and gems",
        unsupported: "This engine cannot choose gear and gems.",
        failed: "The gear and gems could not be chosen. Try again.",
        disabled: "This skill cannot be used with that gear and those gems",
      },
      (p) =>
        p.fitCode &&
        (() => {
          const h = deps.history.peek();
          const request = h && fitRequestFor(h.present, penalty, change);
          if (!request) throw new Error("There is no build to fit.");
          key = specKey.peek();
          // a fit calculated for a proposal is taken over without calculating again
          if (use) return Promise.resolve({ status: "ok", value: use } as const);
          return (p.fitCode as NonNullable<PoolLike["fitCode"]>)(request);
        }),
      (made, base) => {
        chose = made.choice ?? null;
        return assumedAfterFit(made, base, change);
      },
    );
    if (result.error === null && key !== "" && owner === builds) {
      fittedFor.value = key;
      // set after the import, which forgets the choice of the build it replaces
      heldChoice = chose;
    }
    return result;
  }

  /**
   * After a proposal was applied (its tree is the build on screen now): puts the fit that was calculated for that tree on
   * screen, or fits when there is none (the player changed the proposal, or the engine could not say).
   */
  async function applyFit(): Promise<{ error: string | null }> {
    if (!assumedGear.peek()) return { error: null };
    const h = deps.history.peek();
    await needsForMain();
    const request = h && fitRequestFor(h.present, await penaltyAtLevel(h.present.level));
    const found = request ? fits.get(JSON.stringify(request)) : undefined;
    fits.clear();
    return fitBuild({}, found);
  }

  /** The gear of another tier: sets the tier, then fits. */
  async function setGearTier(tier: GearTier): Promise<{ error: string | null }> {
    if (assumedGear.peek()?.tier === tier) return { error: null };
    return fitBuild({ tier });
  }

  /**
   * Wears a unique item in a place, or takes it off (`name` null): sets the input, then fits (the same path, refusals and progress
   * as `setGearTier`). The place keeps at most one item; the engine refuses a name that does not fit it.
   */
  async function setUnique(slot: UniqueWear["slot"], name: string | null): Promise<{ error: string | null }> {
    const held = assumedGear.peek()?.uniques ?? [];
    const now = held.find((u) => u.slot === slot)?.name ?? null;
    if (now === name) return { error: null };
    const rest = held.filter((u) => u.slot !== slot);
    return fitBuild({ uniques: sortedUniques(name === null ? rest : [...rest, { slot, name }]) });
  }

  /** Support Gems left out (ids): sets the input, then fits. */
  function setSupports(exclude: string[]): Promise<{ error: string | null }> {
    return fitBuild({ exclude });
  }

  /** Helper skills left out (ids): sets the input, then fits. */
  async function setCompanions(exclude: string[]): Promise<{ error: string | null }> {
    if (assumedGear.peek()?.companions === undefined)
      return { error: "This build has no helper skills to change." };
    return fitBuild({ companionsExclude: exclude });
  }

  /** On app start: start the engine in the background and reload the last imported build. */
  async function resume(): Promise<void> {
    if (imported || engine.peek().kind !== "idle") return;
    await loadStored();
  }

  /**
   * Leaves the state of a session that has not imported anything: no build, no numbers, nothing assumed. The pool keeps
   * what it holds, but nothing reads it while there are no numbers and the next import replaces it.
   */
  function forgetBuild(): void {
    ++seq;
    builds++;
    clearTimeout(timer);
    timer = undefined;
    retry = null;
    imported = null;
    hasImport.value = false;
    importedKey.value = "";
    importedMain.value = 0;
    syncedKey = "";
    flushing = Promise.resolve();
    batch(() => {
      stats.value = null;
      skillUse.value = null;
      skillGroups.value = [];
      uncounted.value = [];
      mainSkill.value = 0;
      detachedNodes.value = [];
      hiddenNodes.value = [];
      detachedSet.value = new Set();
      weaponSets.value = [];
      weaponSetNodes.value = {};
      unknownNodes.value = 0;
      warnings.value = [];
      pointsInfo.value = null;
      extraPoints.value = NO_EXTRA_POINTS;
      assumedGear.value = null;
      repickError.value = "";
      gameFileState.value = "idle";
      penaltyLabel.value = null;
      engine.value = { kind: "idle" };
    });
  }

  /**
   * Opens another build of the library in place: the tree on screen is already the build's own, and the engine now loads its
   * engine part the way it does on start; a build without one ends in the state of a start without a stored import.
   * `t0` is when the player asked, for the Debug panel.
   */
  async function reopen(t0: number): Promise<void> {
    forgetBuild();
    await loadStored(t0);
  }

  async function loadStored(t0?: number): Promise<void> {
    let last: unknown;
    try {
      last = await deps.engineKeep().read();
    } catch {
      return;
    }
    const v = last as
      | {
          xml?: unknown;
          code?: unknown;
          assumed?: {
            level?: unknown;
            tier?: unknown;
            supports?: unknown;
            excluded?: unknown;
            companions?: unknown;
            companionsRejected?: unknown;
            companionsExcluded?: unknown;
            questChoices?: unknown;
            trigger?: unknown;
            uniques?: unknown;
            wornUniques?: unknown;
            fitted?: unknown;
            gear?: unknown;
          };
          mainSkill?: unknown;
        }
      | undefined;
    if (!v || typeof v.xml !== "string" || typeof v.code !== "string") return;
    const level = v.assumed?.level;
    const named = (list: unknown): Array<{ id: string; name: string; tier?: number }> =>
      (Array.isArray(list) ? list : []).flatMap((s: unknown) => {
        if (typeof s !== "object" || s === null || typeof (s as ChosenSupport).name !== "string") return [];
        const x = s as { id?: unknown; name: string; tier?: number };
        // a build saved before the ids were sent has none; its gems cannot be left out
        return [{ ...x, id: typeof x.id === "string" ? x.id : "" }];
      });
    const supports = named(v.assumed?.supports) as ChosenSupport[];
    const excluded = named(v.assumed?.excluded).filter((x) => x.id !== "");
    await runImport(
      {
        xml: v.xml,
        code: v.code,
        // builds saved before the tiers existed were made with typical gear
        ...(typeof level === "number" && {
          assumed: {
            level,
            tier: tierOf(v.assumed?.tier),
            supports,
            excluded,
            ...storedCompanions(v.assumed),
            ...storedQuestChoices(v.assumed?.questChoices),
            ...storedTrigger(v.assumed?.trigger),
            ...storedPlan(v.assumed?.gear),
            ...storedUniques(v.assumed?.uniques, v.assumed?.wornUniques),
            ...(v.assumed?.fitted === true && { fitted: true }),
          },
        }),
        ...(typeof v.mainSkill === "number" && { mainSkill: v.mainSkill }),
      },
      true,
      t0 === undefined ? undefined : { t0, open: true },
    );
  }

  async function chooseMainSkill(index: number): Promise<void> {
    if (!pool || !imported || index === mainSkill.peek()) return;
    const mine = ++seq;
    const p = pool;
    const owner = builds;
    const was = imported;
    const before = mainSkill.peek();
    // The choice shows at once; the numbers are dimmed until the engine answers; an error brings the old choice back.
    mainSkill.value = index;
    engine.value = { kind: "calculating" };
    try {
      const outcome = await p.setMainSkill(index);
      if (outcome.status !== "ok") return;
      if (mine !== seq) {
        // a tree change sent meanwhile brings the numbers; the choice still holds for the same build
        if (owner === builds && imported === was && mainSkill.peek() === index) {
          skillUse.value = null;
          await keepEngine();
        }
        return;
      }
      stats.value = outcome.value;
      // the engine answers only the numbers of another main skill; what that skill needs is not known until the next load
      skillUse.value = null;
      engine.value = { kind: "ready" };
      retry = null;
      await keepEngine();
    } catch (e) {
      if (mine !== seq) return;
      mainSkill.value = before;
      fail(e, () => void chooseMainSkill(index));
    }
  }

  function showCopied(): void {
    copyState.value = "copied";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copyState.peek() === "copied") copyState.value = "idle";
    }, COPIED_MS);
  }

  /** Copies the build as a PoB code: the original when nothing changed, otherwise what the engine exports. */
  async function copyCode(): Promise<void> {
    if (!pool || !imported) return;
    try {
      let code: string;
      if (!edited.peek()) code = imported.code;
      else {
        if (timer !== undefined) {
          clearTimeout(timer);
          await send();
        } else await flushing;
        code = await encodePobCode(await pool.exportBuild());
      }
      try {
        const clipboard = deps.clipboard;
        if (!clipboard) throw new Error("no clipboard");
        await clipboard.writeText(code);
        fallbackCode.value = "";
        showCopied();
      } catch {
        fallbackCode.value = code;
        copyState.value = "fallback";
      }
    } catch (e) {
      fail(e, () => void copyCode());
    }
  }

  /** Makes the .build file for the game's build planner from the build on screen and hands it to the player. */
  async function exportForGame(): Promise<void> {
    if (!pool?.exportGameFile || !imported || gameFileState.peek() === "working") return;
    gameFileState.value = "working";
    try {
      if (timer !== undefined) {
        clearTimeout(timer);
        await send();
      } else await flushing;
      const file = await pool.exportGameFile();
      const clipboard = deps.clipboard;
      const ways: SaveWays = deps.saveWays ?? (clipboard ? { copy: (t) => clipboard.writeText(t) } : {});
      const outcome = await saveGameFile(file, ways);
      gameFileState.value = outcome === "cancelled" ? "idle" : outcome;
    } catch {
      gameFileState.value = "failed";
    }
  }

  function closeFallback(): void {
    fallbackCode.value = "";
    copyState.value = "idle";
  }

  function retryLast(): void {
    const again = retry;
    if (again) again();
  }

  function dispose(): void {
    stopSync();
    clearTimeout(timer);
    clearTimeout(copyTimer);
  }

  return {
    engine,
    stats,
    skillUse,
    skillGroups,
    uncounted,
    mainSkill,
    extraNodes,
    detachedNodes,
    hiddenNodes,
    unknownNodes,
    weaponSetNodes,
    importOpen,
    newBuildOpen,
    assumedGear,
    copyState,
    fallbackCode,
    gameFileState,
    exportForGame,
    hasBuild,
    edited,
    notice,
    importCode,
    skills,
    usableSkills,
    skillFacts,
    rulesText,
    skillRulesText,
    createBuild,
    remake,
    /** Resolves when the build on screen and the engine agree: a waiting tree change is sent and its answer is in. */
    sync: async (): Promise<void> => {
      if (timer !== undefined) {
        clearTimeout(timer);
        await send();
      } else await flushing;
    },
    setGearTier,
    setUnique,
    setSupports,
    setCompanions,
    fit: fitBuild,
    fitting,
    penaltyLabel,
    making,
    step,
    applyFit,
    fitRequestFor,
    needsForMain,
    needsOfSkillName,
    penaltyAtLevel,
    notFitted,
    repickError,
    repickCompanionsError,
    resume,
    reopen,
    chooseMainSkill,
    copyCode,
    closeFallback,
    retryLast,
    dispose,
    /** The started pool, null before the engine has started; for work beside the display (node power). */
    evaluationPool: (): PoolLike | null => pool,
    verify,
    checkItem,
    compareGuide,
    fitProposal,
    /** What the fit that made the gear, gems and helper skills on screen chose; null when that is not known. */
    screenChoice: (): string | null => (assumedGear.peek() ? heldChoice : null),
    /** The evaluation workers calculate on this build until `null`; no effect when the pool cannot. */
    setFrame: async (code: string | null): Promise<void> => {
      await pool?.setFrame?.(code);
    },
    /** Resolves when the newest request to the engine is done (tests). */
    settled: () => flushing,
  };
}
