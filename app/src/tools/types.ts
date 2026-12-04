import type { ReadonlySignal } from "@preact/signals";
import type { BestRequest } from "../best/run";
import type { BestState } from "../best/session";
import type { GuideState } from "../engine/guide-session";
import type { GearTier, ItemCheck, SkillUse, Stats, UniqueWear, WearSlot } from "../engine/protocol";
import type { RankRequest, RankState } from "../engine/rank-session";
import type { RulesPack, SkillRulesPack } from "../engine/rules-pack";
import type { UniqueSession, UniqueState } from "../engine/unique-session";
import type { Candidate } from "../optimizer/types";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import type { Points } from "../tree/rules";
import type { CompareInput } from "../ui/guide-compare-view";
import type { createOptimise } from "../ui/optimise";
import type { NodeInfo } from "../ui/state";
import type { JsonSchema, JsonValue, ToolInfo } from "./schema";

/** The answer of every tool: a JSON value, or one plain sentence. */
export type ToolAnswer = { ok: true; result: JsonValue } | { ok: false; error: string };

/** The part of the optimiser the tools drive: the same one the Optimise button drives. */
export type OptimiseHandle = Pick<
  ReturnType<typeof createOptimise>,
  | "phase"
  | "run"
  | "round"
  | "goal"
  | "proposal"
  | "notice"
  | "open"
  | "start"
  | "cancel"
  | "candidates"
  | "chosenKind"
  | "choosing"
  | "chooseCandidate"
  | "shown"
  | "composed"
  | "applyProposal"
>;

/** One build of the library as the tools tell it. */
export interface AssistantEntry {
  id: string;
  name: string;
  className: string;
  ascendancy: string;
  level: number;
  skill: string | null;
  gameVersion: string;
  open: boolean;
  /** True when an assistant changed it and the player can still restore the version before. */
  changedByAssistant: boolean;
}

/** What `create_build` asks for; names are the ones the interface shows. */
export interface MakeRequest {
  className: string;
  ascendancy: string | null;
  level: number;
  /** The id of the skill. */
  skillId: string;
  gearTier: GearTier;
  helperSkills: boolean;
}

/** What the choices of "New build" are, for error sentences that list the valid names. */
export interface MakeChoices {
  classes: string[];
  ascendancies: { className: string; name: string }[];
}

/** A change an assistant made, for the notice and the list; `parts` are plain words ("12 nodes added"). */
export type AssistantChange =
  | { kind: "made"; id: string; name: string; previousId: string | null; rev: number | null }
  | { kind: "changed"; id: string; name: string; rev: number; parts: string[] };

/** What the writing tools need of the app. The unit tests pass an in-memory fake. */
export interface AssistantDeps {
  entries(): AssistantEntry[];
  /** The open build of the game version on screen. */
  openId(): string | null;
  /** True when the engine holds the open build and has numbers for it. */
  ready(): boolean;
  /** A sentence while a search or the leveling guide of the player runs; null otherwise. */
  busy(): string | null;
  choices(): Promise<MakeChoices | { error: string }>;
  /** The skills the engine can make builds for (id and name). */
  skills(): Promise<{ id: string; name: string }[] | { error: string }>;
  /** Writes what the build holds to the library and saves it as a version; null when that is not possible. */
  saveVersion(id: string): Promise<number | null>;
  /** Opens a build and waits for its numbers; `numbers` is false for a build that has none. Error sentence on failure. */
  open(id: string): Promise<{ error: string } | { numbers: boolean }>;
  /** Makes a new build and opens it. `previousId` is the build that was open, `rev` the version of it saved when it was taken over. */
  make(
    request: MakeRequest,
  ): Promise<{ error: string } | { id: string; name: string; previousId: string | null; rev: number | null }>;
  copy(id: string, name: string | null): Promise<{ error: string } | { id: string; name: string }>;
  rename(id: string, name: string): Promise<boolean>;
  /** Puts a changed tree on screen as one step of the history. */
  applyTree(state: BuildState): void;
  /** The numbers the engine gives for a tree (setTree on a helper); null when it cannot say; rejects when it refuses. */
  verify(state: BuildState): Promise<Stats | null>;
  /** Resolves when the build on screen and the engine agree again (also after a re-pick of gems and helper skills). */
  settle(): Promise<void>;
  /** Level of the character; for a made build the engine makes gear and gems again for it. */
  setLevel(level: number): Promise<{ error: string | null }>;
  /** Main skill by id; only for a made build. */
  setSkill(skillId: string): Promise<{ error: string | null }>;
  setGearTier(tier: GearTier): Promise<{ error: string | null }>;
  setSupports(exclude: string[]): Promise<{ error: string | null }>;
  setCompanions(exclude: string[]): Promise<{ error: string | null }>;
  /** Wears a unique item in a place (`name` null: takes the one there off) and fits the build again; only for a made build. */
  setUnique(slot: UniqueWear["slot"], name: string | null): Promise<{ error: string | null }>;
  /** Shows the notice and marks the list. */
  announce(change: AssistantChange): Promise<void>;
}

/** What the `get_guide` tool needs of the app's guide: it reads the state and starts or stops a run; it cannot change the build. */
export interface GuideHandle {
  state: ReadonlySignal<GuideState>;
  /** True when the guide in `state` is not for the build on screen any more. */
  stale: ReadonlySignal<boolean>;
  make(): Promise<void>;
  cancel(): void;
  /** After a superseded or failed answer was given: back to idle. */
  forgetOutcome(): void;
}

/** What the `rank_skills` tool needs of the app's skill ranking: it reads the state and starts or stops a run; it cannot change a build. */
export interface RankHandle {
  state: ReadonlySignal<RankState>;
  /** "busy" while Optimise or the guide runs or a ranking for another request runs. */
  start(request: RankRequest): Promise<"started" | "busy">;
  cancel(): void;
  /** After a failed answer was given: back to idle. */
  forgetOutcome(): void;
}

/** A unique item the build wears, as the engine said it at the last fit. */
export interface WornEntry {
  slot: WearSlot;
  name: string;
  base: string | null;
  levelRequirement: number | null;
  /** False when the character level is below the requirement: the place keeps the planner's rare piece. */
  worn: boolean | null;
  notCalculated: string[];
  grantsSkill: string | null;
}

/** What the `get_uniques` tool needs of the app's unique-item job: it reads the state and starts or stops a run; it cannot change a build. */
export interface UniqueHandle {
  state: ReadonlySignal<UniqueState>;
  /** True when findings are ready for another build than the one on screen. */
  stale: ReadonlySignal<boolean>;
  start: UniqueSession["start"];
  cancel(): void;
  /** After a failed or superseded answer was given: back to idle. */
  forgetOutcome(): void;
  /** The unique items the build on screen wears now. */
  wears(): WornEntry[];
}

/** What the `best_build` tool needs of the app's best-build rule: it reads the state and starts or stops the run. */
export interface BestHandle {
  state: ReadonlySignal<BestState>;
  /** "busy" while Optimise, the guide or a ranking runs, or a run for another request runs. */
  start(request: BestRequest): "started" | "busy";
  /** Why the last `start` answered "busy". */
  busyReason(): string;
  cancel(): void;
  /** After a failed answer was given: back to idle. */
  forgetOutcome(): void;
}

/** What the engine is doing, as far as a tool must tell. */
export type EngineKind = "idle" | "starting" | "ready" | "calculating" | "error";

/** What `get_build` says of a build made by "New build": gear tier, the main skill's gems and the helper skills. */
export interface MadeBuild {
  gearTier: string;
  /** The gem level of the main skill; null when the engine did not say. */
  gemLevel: number | null;
  /** The support gems of the main skill; null when the engine did not say. */
  supports: { name: string; tier: number }[] | null;
  /** The helper skills; null for a build made without them. `gain` is a fraction of the damage figure, null after a reload. */
  companions: { name: string; role: string; gemLevel: number; spirit: number; gain: number | null }[] | null;
  /** The skill the planner chose to trigger the main skill (its fact says it needs one); null when none was asked for or none was usable. */
  trigger?: {
    name: string;
    gemLevel: number;
    figure: number;
    supports?: Array<{ name: string; tier: number }>;
  } | null;
  companionsRejected: { name: string; role: string; gain: number; reason: string }[];
  companionsExcluded: { name: string }[];
  /** The quest rewards with a choice and what the planner took (the option, null: left open; why: damage or survival); null for a build saved before they were kept. */
  questChoices?: { key: string; option: string | null; why: "damage" | "survival" | null }[] | null;
  /** The support gems the planner chose or the player left out, with ids; empty when the engine did not say. */
  supportChoices?: { id: string; name: string; leftOut: boolean }[];
  /** The helper skills chosen, rejected or left out, with ids; null for a build made without helper skills. */
  helperChoices?: { id: string; name: string; leftOut: boolean }[] | null;
}

/** Everything the tools read from the app; the unit tests pass fakes. */
export interface ToolDeps {
  /** The passive tree; null while it loads. */
  graph(): TreeGraph | null;
  /** The build on screen. */
  build(): BuildState | null;
  /** Points used and the most the build may spend, per pool. */
  points(): Points | null;
  /** The numbers of the engine for the build on screen; null until a build is calculated. */
  stats(): Stats | null;
  /** False when the game version has no engine (tree mode). */
  engineOn(): boolean;
  engineKind(): EngineKind;
  /** Name of the main skill, null when the build has none. */
  mainSkill(): string | null;
  /** What the planner chose for a build made by "New build"; null for any other build. */
  made(): MadeBuild | null;
  /** What the main skill needs and how it reaches enemies (`BuildInfo.skillUse` of the last answer); absent or null when unknown. */
  skillUse?(): SkillUse | null;
  /** The game version of the tree in use. */
  treeVersion(): string;
  /** The pinned commit of Path of Building 2. */
  pobCommit: string;
  /** The version of the app (package.json). */
  appVersion?: string;
  /** The id of the engine code (our own Lua files) once it is computed; null before. */
  engineId?(): string | null;
  /** The warning about the pinned data that ships with the app; absent when there is none. */
  dataNote?: string;
  /**
   * The level the player's character has, kept per build of the library. `get` is the open build's (null: none); `set` stores
   * one for the build with that id (null removes it). Absent: no level is kept.
   */
  playerLevel?: {
    get(): number | null;
    set(entryId: string, level: number | null): Promise<void>;
  };
  /** Matching nodes (graph indices) in the order the search box steps through them. */
  search(query: string): readonly number[];
  /** What the interface knows of a node: its stat lines, whether it is in the build and what connecting it costs. */
  describe(index: number): NodeInfo | null;
  /** The engine's candidate evaluation on the build on screen; null when the engine cannot evaluate. Rejects on errors. */
  evaluator(): ((candidate: Candidate) => Promise<Stats | null>) | null;
  /** True when a build with numbers is loaded and the optimiser can search. */
  optimiseAvailable(): boolean;
  /**
   * Waits until no build is in the making and no gear is being chosen (a build shows numbers before its fit has ended);
   * false when that took longer than a tool may wait. Absent: nothing to wait for.
   */
  buildSettled?(): Promise<boolean>;
  /**
   * What an item the player pasted does for the build on screen (`session.checkItem`): null when the build changed meanwhile;
   * rejects with the engine's own sentence when it cannot be measured. Absent: nothing can be checked.
   */
  checkItem?(text: string, slot?: WearSlot): Promise<ItemCheck | null>;
  /**
   * A guide's PoB2 code calculated beside the build on screen (`session.compareGuide`), as the two sides the dialog shows; null
   * when there is no build to compare with. Rejects with the session's own sentence. Absent: nothing can be compared.
   */
  compareGuide?(code: string): Promise<CompareInput | null>;
  optimise: OptimiseHandle;
  guide: GuideHandle;
  rank: RankHandle;
  uniques: UniqueHandle;
  best: BestHandle;
  /** The writing tools' access to the library and the engine; absent: the tools that write answer with a sentence. */
  assistant?: AssistantDeps;
  /** The rules of the pinned PoB2 commit with their id (starts the engine when it is not running); an error sentence when it cannot. */
  rules(): Promise<{ pack: RulesPack } | { error: string }>;
  /** The level and support rules of one skill (a gem id or an exact name); an error sentence for an unknown skill. */
  skillRules(skill: string): Promise<{ pack: SkillRulesPack } | { error: string }>;
  /** Longest wait for a search to end, in ms. Default 120 000. */
  searchWaitMs?: number;
  /** Resolves after the given time in ms; `get_guide` waits with it (default: a timer). Tests pass a fake clock. */
  sleep?(ms: number): Promise<void>;
}

/** One tool: what a model is told, and what it does. `input` has passed the schema check when `run` gets it. */
export interface Tool extends ToolInfo {
  run(input: Record<string, unknown>): Promise<JsonValue>;
  /**
   * Its own limit of characters per answer instead of `MAX_ANSWER_CHARS`: for a tool without input, whose caller
   * cannot ask for less.
   */
  maxAnswerChars?: number;
}

/** A tool that cannot give its answer says why in one sentence; `callTool` turns this into `ok: false`. */
export class ToolError extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = "ToolError";
  }
}

export type { JsonSchema, JsonValue };
