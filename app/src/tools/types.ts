import type { ReadonlySignal } from "@preact/signals";
import type { GuideState } from "../engine/guide-session";
import type { Stats } from "../engine/protocol";
import type { RulesPack, SkillRulesPack } from "../engine/rules-pack";
import type { Candidate } from "../optimizer/types";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import type { Points } from "../tree/rules";
import type { createOptimise } from "../ui/optimise";
import type { NodeInfo } from "../ui/state";
import type { JsonSchema, JsonValue, ToolInfo } from "./schema";

/** The answer of every tool: a JSON value, or one plain sentence. */
export type ToolAnswer = { ok: true; result: JsonValue } | { ok: false; error: string };

/** The part of the optimiser the `optimise` tool drives: the same one the Optimise button drives. */
export type OptimiseHandle = Pick<
  ReturnType<typeof createOptimise>,
  "phase" | "goal" | "proposal" | "notice" | "open" | "start" | "cancel"
>;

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
  companionsRejected: { name: string; role: string; gain: number; reason: string }[];
  companionsExcluded: { name: string }[];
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
  /** The game version of the tree in use. */
  treeVersion(): string;
  /** The pinned commit of Path of Building 2. */
  pobCommit: string;
  /** Matching nodes (graph indices) in the order the search box steps through them. */
  search(query: string): readonly number[];
  /** What the interface knows of a node: its stat lines, whether it is in the build and what connecting it costs. */
  describe(index: number): NodeInfo | null;
  /** The engine's candidate evaluation on the build on screen; null when the engine cannot evaluate. Rejects on errors. */
  evaluator(): ((candidate: Candidate) => Promise<Stats | null>) | null;
  /** True when a build with numbers is loaded and the optimiser can search. */
  optimiseAvailable(): boolean;
  optimise: OptimiseHandle;
  guide: GuideHandle;
  /** The rules of the pinned PoB2 commit with their id (starts the engine when it is not running); an error sentence when it cannot. */
  rules(): Promise<{ pack: RulesPack } | { error: string }>;
  /** The level and support rules of one skill (a gem id or an exact name); an error sentence for an unknown skill. */
  skillRules(skill: string): Promise<{ pack: SkillRulesPack } | { error: string }>;
  /** Longest wait for a search to end, in ms. Default 120 000. */
  searchWaitMs?: number;
}

/** One tool: what a model is told, and what it does. `input` has passed the schema check when `run` gets it. */
export interface Tool extends ToolInfo {
  run(input: Record<string, unknown>): Promise<JsonValue>;
}

/** A tool that cannot give its answer says why in one sentence; `callTool` turns this into `ok: false`. */
export class ToolError extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = "ToolError";
  }
}

export type { JsonSchema, JsonValue };
