// Invented tree, numbers and dependencies for the tests of the tools. Nothing here is game data.
import { computed, signal } from "@preact/signals";
import { makeTree } from "../../tests/helpers/make-tree";
import type { BestRequest } from "../best/run";
import type { BestState } from "../best/session";
import type { GuideTrees } from "../engine/guide-code";
import type { GuideState } from "../engine/guide-session";
import type { ItemCheck, ItemCheckSlot, SkillUse, Stats, UniqueWear } from "../engine/protocol";
import { type RankRequest, type RankState, rankKey } from "../engine/rank-session";
import type { RulesPack } from "../engine/rules-pack";
import type { UniqueFindings } from "../engine/unique-find";
import type { UniqueState } from "../engine/unique-session";
import { statsOf } from "../optimizer/fake";
import { allocateNodes, type BuildState, createBuild } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { computeReach } from "../tree/path";
import { pointsOf } from "../tree/rules";
import type { CompareInput } from "../ui/guide-compare-view";
import type { OptimisePhase, Proposal } from "../ui/optimise";
import { nodeInfo } from "../ui/state";
import type {
  AssistantChange,
  AssistantDeps,
  AssistantEntry,
  BestHandle,
  GuideHandle,
  OptimiseHandle,
  RankHandle,
  ToolDeps,
  UniqueHandle,
  WornEntry,
} from "./types";

/**
 * Start 1, an arm 101 - 102 (notable Alpha) - 103 - 104 (keystone Omega), a second arm 201 - 202 (notable Beta), and an
 * attribute node 301 off the start.
 */
export function toolGraph(): TreeGraph {
  return buildGraph(
    makeTree({
      classes: [{ name: "Tester", ascendancies: [{ id: "Ascender", name: "Ascender" }] }],
      nodes: [
        { id: 1, start: [0], name: "START" },
        { id: 101, name: "Small One", stats: ["+5 to [Strength|Strength]"] },
        { id: 102, name: "Alpha", kind: "notable", stats: ["10% increased damage"] },
        { id: 103, name: "Small Two", stats: ["+10 to maximum Life"] },
        { id: 104, name: "Omega", kind: "keystone", stats: ["Cannot be frozen"] },
        { id: 201, name: "Small Three", stats: ["+20 to maximum Mana"] },
        { id: 202, name: "Beta", kind: "notable", stats: ["Alpha-like increased damage"] },
        { id: 301, name: "Attribute", attribute: true },
        { id: 401, name: "Island", stats: ["Nowhere"] },
      ],
      edges: [
        [1, 101],
        [101, 102],
        [102, 103],
        [103, 104],
        [1, 201],
        [201, 202],
        [1, 301],
      ],
    }),
  );
}

export const idx = (g: TreeGraph, id: number): number => {
  const i = g.indexById.get(id);
  if (i === undefined) throw new Error(`no node ${id}`);
  return i;
};

export const baseNumbers = (): Stats =>
  statsOf({ TotalDPS: 1000, Life: 500, Mana: 100, TotalEHP: 2000, Armour: 300, FireResist: 75 });

/** One block of a checked item with invented names: the build as it is, and with the item there instead. */
export const fakeCheckSlot = (over: Partial<ItemCheckSlot> = {}): ItemCheckSlot => ({
  slot: "Ring 1",
  replaces: { name: "Tester's Band", assumed: false },
  before: statsOf({ TotalDPS: 1000, TotalEHP: 2000 }),
  after: statsOf({ TotalDPS: 1100, TotalEHP: 2000 }),
  resistancesBefore: [{ element: "Fire", total: 75, cap: 75 }],
  resistancesAfter: [{ element: "Fire", total: 75, cap: 75 }],
  levelRequirement: 30,
  characterLevel: 40,
  unmetAttributes: [],
  notCalculated: [],
  grantsSkill: null,
  twoHandedOffhand: false,
  quiverOff: false,
  ...over,
});

/** The answer of the engine for a checked item, with invented names. */
export const fakeItemCheck = (over: Partial<ItemCheck> = {}): ItemCheck => ({
  item: { name: "Tester's Find", base: "Test Ring", rarity: "RARE" },
  ownItems: false,
  slots: [fakeCheckSlot(), fakeCheckSlot({ slot: "Ring 2" })],
  ...over,
});

/** The two sides of a comparison with invented names; the guide's skill name can be set. */
export const fakeCompare = (
  over: { skill?: string; trees?: GuideTrees | null; guideStats?: Partial<Stats> } = {},
): CompareInput => ({
  mine: {
    className: "Tester",
    ascendancyName: "",
    level: 40,
    mainSkill: "Known Skill",
    stats: statsOf({ TotalDPS: 1000, Life: 500, TotalEHP: 2000, FireResist: 75 }),
  },
  guide: {
    className: "Tester",
    ascendancyName: "Test Wing",
    level: 90,
    mainSkill: over.skill ?? "Guide Skill",
    // statsOf keeps the number keys only; the kind fields travel beside them
    stats: { ...statsOf({ TotalDPS: 9000, Life: 900, TotalEHP: 5000, FireResist: 75 }), ...over.guideStats },
  },
  assumed: null,
  trees: over.trees === undefined ? { count: 1, versions: ["0_5"], selectedTitle: null } : over.trees,
});

export interface FakeSetup {
  graph?: TreeGraph;
  build?: BuildState;
  stats?: Stats | null;
  engineOn?: boolean;
  engineKind?: ToolDeps["engineKind"] extends () => infer K ? K : never;
  evaluate?: (add: number[], remove: number[]) => Promise<Stats | null>;
  evaluator?: ToolDeps["evaluator"];
  optimise?: OptimiseHandle;
  guide?: GuideHandle;
  rank?: RankHandle;
  uniques?: UniqueHandle;
  best?: BestHandle;
  optimiseAvailable?: boolean;
  buildSettled?: ToolDeps["buildSettled"];
  checkItem?: ToolDeps["checkItem"];
  compareGuide?: ToolDeps["compareGuide"];
  searchWaitMs?: number;
  sleep?: ToolDeps["sleep"];
  rules?: ToolDeps["rules"];
  skillRules?: ToolDeps["skillRules"];
  made?: ToolDeps["made"] extends () => infer M ? M : never;
  skillUse?: () => SkillUse | null;
  /** The manifest's warning about the data (an invented sentence in tests). */
  dataNote?: string;
  appVersion?: string;
  engineId?: () => string | null;
  /** The writing tools' access; absent: none. Made by `fakeAssistant`, which also changes the build `fakeDeps` holds. */
  assistant?: ReturnType<typeof fakeAssistant>;
}

const FAKE_PIN = {
  commit: "0123456789abcdef0123456789abcdef01234567",
  base: "89abcdef0123456789abcdef0123456789abcdef",
};

/** Invented rules; the real ones come from the engine. */
export const fakeRulesPack = (): { pack: RulesPack } => ({
  pack: {
    pob: { commit: FAKE_PIN.commit, baseCommit: FAKE_PIN.base },
    rules: { levels: { source: "Test.lua", maxLevel: 7 }, questRewards: { source: "Test.lua", entries: [] } },
    rulesId: "0011223344556677",
    campaign: null,
    campaignId: null,
    campaignNote: "No campaign facts are stored for tree version unknown.",
  },
});

/** Invented rules of a skill: the one named "Known" (or its id "known") exists. */
export const fakeSkillRules: ToolDeps["skillRules"] = async (skill) =>
  skill === "known" || skill === "Known"
    ? {
        pack: {
          pob: { commit: FAKE_PIN.commit, baseCommit: FAKE_PIN.base },
          skillRules: { skill: "known", levels: [{ gemLevel: 1, characterLevel: 1 }], supports: [] },
        },
      }
    : { error: `unknown skill gem: ${skill}.` };

/** Dependencies over the invented tree: the build holds 101 and 102. */
export function fakeDeps(setup: FakeSetup = {}): ToolDeps {
  const graph = setup.graph ?? toolGraph();
  let build = setup.build ?? allocateNodes(graph, createBuild(0, 40), [idx(graph, 101), idx(graph, 102)]);
  if (setup.assistant) setup.assistant.hooks.applied = (state) => (build = state);
  const stats = setup.stats === undefined ? baseNumbers() : setup.stats;
  return {
    graph: () => graph,
    build: () => build,
    points: () => pointsOf(graph, build),
    stats: () => stats,
    engineOn: () => setup.engineOn ?? true,
    engineKind: () => setup.engineKind ?? "ready",
    mainSkill: () => "Test Skill",
    made: () => setup.made ?? null,
    skillUse: setup.skillUse ?? (() => null),
    treeVersion: () => "9.9.9",
    pobCommit: "0123456789abcdef0123456789abcdef01234567",
    ...(setup.dataNote && { dataNote: setup.dataNote }),
    ...(setup.appVersion && { appVersion: setup.appVersion }),
    ...(setup.engineId && { engineId: setup.engineId }),
    search: (query) => {
      const q = query.toLowerCase();
      return graph.nodes.filter((n) => n.name.toLowerCase().includes(q)).map((n) => n.index);
    },
    describe: (i) => nodeInfo(graph, build, computeReach(graph, build), i),
    evaluator:
      setup.evaluator ??
      (() =>
        setup.evaluate
          ? async (c) =>
              setup.evaluate?.(
                c.add.map((i) => graph.nodes[i]?.id ?? -1),
                c.remove.map((i) => graph.nodes[i]?.id ?? -1),
              ) ?? null
          : null),
    optimiseAvailable: () => setup.optimiseAvailable ?? true,
    ...(setup.buildSettled && { buildSettled: setup.buildSettled }),
    ...(setup.checkItem && { checkItem: setup.checkItem }),
    ...(setup.compareGuide && { compareGuide: setup.compareGuide }),
    optimise: setup.optimise ?? fakeOptimise().handle,
    guide: setup.guide ?? fakeGuide().handle,
    rank: setup.rank ?? fakeRank().handle,
    uniques: setup.uniques ?? fakeUniques().handle,
    best: setup.best ?? fakeBest().handle,
    rules: setup.rules ?? (async () => fakeRulesPack()),
    skillRules: setup.skillRules ?? fakeSkillRules,
    ...(setup.searchWaitMs !== undefined && { searchWaitMs: setup.searchWaitMs }),
    ...(setup.sleep && { sleep: setup.sleep }),
    ...(setup.assistant && { assistant: setup.assistant.handle }),
  };
}

const fakeEntry = (id: string, name: string, open: boolean): AssistantEntry => ({
  id,
  name,
  className: "Tester",
  ascendancy: "",
  level: 40,
  skill: "Test Skill",
  gameVersion: "9.9.9",
  open,
  changedByAssistant: false,
});

/** The library and session as the writing tools see them, in memory: every call is written to `calls`. */
export function fakeAssistant() {
  const calls: string[] = [];
  const entries: AssistantEntry[] = [
    fakeEntry("b1", "Test build", true),
    fakeEntry("b2", "Other build", false),
  ];
  const versions: { id: string; n: number }[] = [];
  const notices: AssistantChange[] = [];
  const requests: unknown[] = [];
  const hooks: {
    busy: string | null;
    ready: boolean;
    /** A sentence the next engine part (level, skill, gear, gems, helpers) refuses with. */
    refuse: string | null;
    /** The engine refuses the next tree with this sentence. */
    verifyError: string | null;
    makeError: string | null;
    numbers: boolean;
    applied: (state: Parameters<AssistantDeps["applyTree"]>[0]) => void;
  } = {
    busy: null,
    ready: true,
    refuse: null,
    verifyError: null,
    makeError: null,
    numbers: true,
    applied: () => {},
  };
  let nextVersion = 1;
  const engine = async (what: string): Promise<{ error: string | null }> => {
    calls.push(what);
    return { error: hooks.refuse };
  };
  const handle: AssistantDeps = {
    entries: () => entries.map((e) => ({ ...e })),
    openId: () => entries.find((e) => e.open)?.id ?? null,
    ready: () => hooks.ready,
    busy: () => hooks.busy,
    choices: async () => ({
      classes: ["Tester"],
      ascendancies: [{ className: "Tester", name: "Ascender" }],
    }),
    skills: async () => [
      { id: "known", name: "Known Skill" },
      { id: "other", name: "Other Skill" },
    ],
    saveVersion: async (id) => {
      calls.push(`save:${id}`);
      const n = nextVersion++;
      versions.push({ id, n });
      return n;
    },
    open: async (id) => {
      calls.push(`open:${id}`);
      for (const e of entries) e.open = e.id === id;
      return { numbers: hooks.numbers };
    },
    make: async (request) => {
      calls.push("make");
      requests.push(request);
      if (hooks.makeError) return { error: hooks.makeError };
      const previousId = entries.find((e) => e.open)?.id ?? null;
      for (const e of entries) e.open = false;
      entries.push(fakeEntry("b3", `${request.className}, ${request.skillId}`, true));
      return { id: "b3", name: `${request.className}, ${request.skillId}`, previousId, rev: null };
    },
    copy: async (id, name) => {
      calls.push(`copy:${id}`);
      const from = entries.find((e) => e.id === id);
      const copyName = name ?? `${from?.name} (copy)`;
      entries.push(fakeEntry("b4", copyName, false));
      return { id: "b4", name: copyName };
    },
    rename: async (id, name) => {
      calls.push(`rename:${id}`);
      const e = entries.find((x) => x.id === id);
      if (e) e.name = name.trim();
      return e !== undefined;
    },
    applyTree: (state) => {
      calls.push("applyTree");
      hooks.applied(state);
    },
    verify: async () => {
      calls.push("verify");
      if (hooks.verifyError) throw new Error(hooks.verifyError);
      return null;
    },
    settle: async () => {
      calls.push("settle");
    },
    setLevel: (level) => engine(`setLevel:${level}`),
    setSkill: (id) => engine(`setSkill:${id}`),
    setGearTier: (tier) => engine(`setGearTier:${tier}`),
    setSupports: (exclude) => engine(`setSupports:${exclude.join(",")}`),
    setCompanions: (exclude) => engine(`setCompanions:${exclude.join(",")}`),
    setUnique: (slot: UniqueWear["slot"], name) => engine(`setUnique:${slot}:${name ?? "off"}`),
    announce: async (change) => {
      calls.push(`announce:${change.kind}`);
      notices.push(change);
    },
  };
  return { handle, calls, entries, versions, notices, requests, hooks };
}

/** An optimiser whose Start does what a script says: `onStart` runs when the search starts. */
export function fakeOptimise(initial: OptimisePhase = "closed") {
  const phase = signal<OptimisePhase>(initial);
  const run = signal<{ kind: string }>({ kind: "idle" });
  const round = signal<{ at: number; of: number } | null>(null);
  const goal = signal<"damage" | "defence" | "balanced">("damage");
  const proposal = signal<Proposal | null>(null);
  const notice = signal("");
  const candidates = signal<OptimiseHandle["candidates"]["value"]>(null);
  const chosenKind = signal<OptimiseHandle["chosenKind"]["value"]>(null);
  const choosing = signal(false);
  /** Set to show another composed tree or other nodes than the proposal's own (switches turned off). */
  const composedOverride = signal<OptimiseHandle["composed"]["value"] | undefined>(undefined);
  const shownOverride = signal<OptimiseHandle["shown"]["value"] | undefined>(undefined);
  const rejected = signal<ReadonlySet<string>>(new Set());
  const composed = computed(() =>
    composedOverride.value !== undefined ? composedOverride.value : (proposal.value?.result.state ?? null),
  );
  const shown = computed(
    () =>
      shownOverride.value ?? {
        added: proposal.value?.added ?? [],
        removed: proposal.value?.removed ?? [],
      },
  );
  const calls: string[] = [];
  const hooks: { onStart: () => void; onApply: () => void } = { onStart: () => {}, onApply: () => {} };
  const handle = {
    phase,
    run,
    round,
    goal,
    proposal,
    notice,
    candidates,
    chosenKind,
    choosing,
    rejected,
    composed,
    shown,
    chooseCandidate: (kind: string) => {
      calls.push(`choose:${kind}`);
      if (choosing.peek()) return;
      chosenKind.value = kind as never;
    },
    applyProposal: () => {
      calls.push("apply");
      phase.value = "closed";
      hooks.onApply();
    },
    open: () => {
      calls.push("open");
      proposal.value = null;
      phase.value = "setup";
    },
    start: () => {
      calls.push(`start:${goal.peek()}`);
      phase.value = "running";
      hooks.onStart();
    },
    cancel: () => {
      calls.push("cancel");
      phase.value = "setup";
    },
  } as unknown as OptimiseHandle;
  return {
    handle,
    phase,
    run,
    round,
    goal,
    proposal,
    notice,
    candidates,
    chosenKind,
    choosing,
    composedOverride,
    shownOverride,
    calls,
    hooks,
  };
}

/** A guide handle whose `make` does what a script says: `onMake` runs when a run starts. */
export function fakeGuide(initial: GuideState = { kind: "idle" }) {
  const state = signal<GuideState>(initial);
  const stale = signal(false);
  const calls: string[] = [];
  const hooks: { onMake: () => void } = { onMake: () => {} };
  const handle: GuideHandle = {
    state,
    stale,
    make: async () => {
      calls.push("make");
      state.value = { kind: "running", phase: "order", done: 0, total: 0 };
      hooks.onMake();
    },
    cancel: () => calls.push("cancel"),
    forgetOutcome: () => {
      calls.push("forget");
      if (state.value.kind === "superseded" || state.value.kind === "failed") state.value = { kind: "idle" };
    },
  };
  return { handle, state, stale, calls, hooks };
}

/**
 * A skill ranking handle whose `start` does what a script says: `onStart` runs after the state went to running; `busy` makes
 * the next start answer "busy". `requests` holds what was asked.
 */
export function fakeRank(initial: RankState = { kind: "idle" }) {
  const state = signal<RankState>(initial);
  const calls: string[] = [];
  const requests: RankRequest[] = [];
  const hooks: { onStart: (request: RankRequest, key: string) => void; busy: boolean } = {
    onStart: () => {},
    busy: false,
  };
  const handle: RankHandle = {
    state,
    start: async (request) => {
      calls.push("start");
      requests.push(request);
      if (hooks.busy) return "busy";
      const key = rankKey(FAKE_PIN.commit, request);
      state.value = {
        kind: "running",
        key,
        className: request.className,
        level: request.level,
        done: 0,
        total: 3,
      };
      hooks.onStart(request, key);
      return "started";
    },
    cancel: () => calls.push("cancel"),
    forgetOutcome: () => {
      calls.push("forget");
      if (state.value.kind === "failed") state.value = { kind: "idle" };
    },
  };
  return { handle, state, calls, requests, hooks };
}

/**
 * A unique-item handle whose `start` does what a script says: `onStart` runs after the state went to running; `refuse` makes
 * the next start answer with that sentence and `busy` with "busy". `worn` is what the build wears.
 */
export function fakeUniques(initial: UniqueState = { kind: "idle" }) {
  const state = signal<UniqueState>(initial);
  const stale = signal(false);
  const calls: string[] = [];
  const worn: WornEntry[] = [];
  const hooks: { onStart: () => void; busy: boolean; refuse: string | null } = {
    onStart: () => {},
    busy: false,
    refuse: null,
  };
  const handle: UniqueHandle = {
    state,
    stale,
    start: async () => {
      calls.push("start");
      if (hooks.busy) return "busy";
      if (hooks.refuse !== null) return { refused: hooks.refuse };
      if (state.value.kind === "ready" && !stale.value) return "started";
      state.value = { kind: "running", fingerprint: "fp", phase: "measuring", done: 0, total: 10 };
      hooks.onStart();
      return "started";
    },
    cancel: () => calls.push("cancel"),
    forgetOutcome: () => {
      calls.push("forget");
      const k = state.value.kind;
      if (k === "failed" || k === "superseded") state.value = { kind: "idle" };
    },
    wears: () => worn.map((w) => ({ ...w })),
  };
  return { handle, state, stale, calls, hooks, worn };
}

/** Invented findings for the tests: three rows of the three verdicts and one failed fit. */
export function fakeFindings(over: Partial<UniqueFindings> = {}): UniqueFindings {
  const row = (
    name: string,
    verdict: "better" | "trade" | "no",
    damageChange: number | null,
    survivalChange: number | null,
    extra: Partial<UniqueFindings["rows"][number]> = {},
  ): UniqueFindings["rows"][number] => ({
    slot: "Helmet",
    name,
    base: "Test Base",
    levelRequirement: 10,
    verdict,
    damageChange,
    survivalChange,
    numbers:
      damageChange === null
        ? null
        : { damage: 1000 * (1 + damageChange), life: 500, totalEhp: 2000 * (1 + (survivalChange ?? 0)) },
    resistances: [{ element: "fire", resist: 75, cap: 75, atCap: true }],
    unmetAttributes: [],
    notCalculated: [],
    grantsSkill: null,
    ...extra,
  });
  return {
    fingerprint: "fp",
    level: 40,
    tier: "typical",
    header: { damage: 1000, totalEhp: 2000 },
    candidates: 80,
    measured: 4,
    rows: [
      row("Item A", "better", 0.1, 0.02, { notCalculated: ["An invented line."] }),
      row("Item B", "trade", 0.3, -0.2, { slot: "Gloves", grantsSkill: "Invented Skill" }),
      row("Item C", "no", -0.1, 0.0, { slot: "Boots" }),
      { ...row("Item D", "no", null, null, { slot: "Belt" }), error: "The engine could not fit it." },
    ],
    ...over,
  };
}

/**
 * A best-build handle whose `start` does what a script says: `onStart` runs after the state went to running; `busy` makes the
 * next start answer "busy". `requests` holds what was asked.
 */
export function fakeBest(initial: BestState = { kind: "idle" }) {
  const state = signal<BestState>(initial);
  const calls: string[] = [];
  const requests: BestRequest[] = [];
  const hooks: { onStart: (request: BestRequest) => void; busy: string | null } = {
    onStart: () => {},
    busy: null,
  };
  const handle: BestHandle = {
    state,
    start: (request) => {
      calls.push("start");
      requests.push(request);
      if (hooks.busy !== null) return "busy";
      state.value = { kind: "running", request, progress: null };
      hooks.onStart(request);
      return "started";
    },
    busyReason: () => hooks.busy ?? "",
    cancel: () => calls.push("cancel"),
    forgetOutcome: () => {
      calls.push("forget");
      if (state.value.kind === "failed" || state.value.kind === "ready") state.value = { kind: "idle" };
    },
  };
  return { handle, state, calls, requests, hooks };
}
