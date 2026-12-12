import { computed, effect, signal } from "@preact/signals";
import { appStore } from "../data/kv";
import { type DataState, loadTree } from "../data/loader";
import { TREE_SOURCE, TREE_SOURCES, type TreeSource } from "../data/sources";
import { countTree, type TreeCounts, type TreeExport } from "../data/tree-format";
import { engineKnowsTree, pickSource, pobTreeFolder, VERSION_CHOICE_KEY } from "../data/tree-version";
import { POB_MANIFEST } from "../engine/manifest";
import type { PointsInfo } from "../engine/protocol";
import type { PobPin } from "../engine/rules-pack";
import { appLibrary, openAppLibrary } from "../library/app-library";
import { publishIndex } from "../library/library-state";
import {
  type Attribute,
  allocate,
  allocateNodes,
  type BuildState,
  createBuild,
  deallocate,
  deallocationPreview,
  defaultAttribute,
  setAscendancy,
  setAttribute,
  setClass,
  setLevel,
} from "../tree/build";
import { type ClassVariants, withClassVariants } from "../tree/class-variants";
import { ExactSolver } from "../tree/connect-client";
import { canRedo, canUndo, createHistory, type History, record, redo, undo } from "../tree/history";
import { buildGraph, type TreeGraph } from "../tree/model";
import { type Connection, computeReach, pathTo, type Reach, UNREACHED } from "../tree/path";
import { computeLooks, type Looks, NO_PREVIEW, type Preview } from "../tree/render/states";
import {
  type ExtraPoints,
  MAX_LEVEL,
  NO_EXTRA_POINTS,
  nodeCost,
  type Points,
  pointsOf,
  poolOf,
} from "../tree/rules";
import { createSearchIndex, type SearchResult, searchNodes } from "../tree/search";
import {
  approximatePlan,
  exactApplies,
  improvePlan,
  type Plan,
  pendingTargets,
  requestFor,
} from "../tree/targets";
import { compareTreeIds, joinNotes, type TreeComparison, treeDifferenceSentence } from "../tree/tree-check";
import { TREE_NOTICE_TEXT, treeNotice } from "./assistant-notice";
import { computeStepLooks, stepView } from "./guide-step-view";
import { newBuildClasses } from "./newbuild-skills";
import { applyPin, NO_PINS, type PinAction, pinAction, pins, prune } from "./pins";
import { restoreBuild, restoreLosesNodes, restorePins, type SavedBuild, saveBuild } from "./saved-build";

export type Status =
  | { kind: "loading" }
  | {
      kind: "ready";
      counts: TreeCounts;
      data: DataState;
      graph: TreeGraph;
      /** Skill ids of nodes whose connections are not drawn. */
      hiddenIds: ReadonlySet<number>;
      /** The export as read, for what needs the text ids of nodes (the game file in tree mode). */
      tree?: TreeExport;
      /** What the reader ignored or replaced in the export (see `TreeExport.warnings`). */
      notes?: readonly string[];
    }
  | { kind: "error"; message: string };

export const status = signal<Status>({ kind: "loading" });
export const history = signal<History<BuildState> | null>(null);
/** Node under the mouse, -1 for none. */
export const hovered = signal(-1);
/** Node chosen by a tap (touch), -1 for none. */
export const selected = signal(-1);
/** Mouse position over the canvas, for the tooltip. */
export const pointer = signal({ x: 0, y: 0 });

declare global {
  interface Window {
    /** Test hook: replaces the list of tree exports the app offers (the e2e specs add an invented one). */
    __plannerSources?: readonly TreeSource[];
    /** Test hook: replaces the note about the data that the manifest carries (the committed manifest has none). */
    __plannerDataNote?: string;
    /** Output for tests: the result of the tree-against-tree check for the tree on screen; undefined until it ran. */
    __plannerTreeCheck?: TreeComparison;
  }
}

/** The tree exports on offer, newest first. */
export const availableSources = (): readonly TreeSource[] => window.__plannerSources ?? TREE_SOURCES;

/** The warning about the pinned data that ships with the app (the manifest's `dataNote`); undefined when there is none. */
export const manifestNote = (): string | undefined => window.__plannerDataNote ?? POB_MANIFEST.dataNote;

/** The export in use: the one the player chose, else the newest. */
export const source = signal<TreeSource>(TREE_SOURCE);

/** False in tree mode: Path of Building does not know this tree yet, so the app starts no engine and shows no numbers. */
export const engineOn = computed(() => engineKnowsTree(source.value, POB_MANIFEST));

/** A version on offer that has numbers, for the way out of tree mode; null when none has. */
export const numbersSource = computed(() => {
  if (engineOn.value) return null;
  return availableSources().find((s) => engineKnowsTree(s, POB_MANIFEST)) ?? null;
});

export const graph = computed(() => {
  const s = status.value;
  return s.kind === "ready" ? s.graph : null;
});

/** What the engine's tree holds (ids of its passive nodes with stat lines), for one PoB2 tree folder; null before the engine answered. */
export const engineTreeIds = signal<{ folder: string; ids: readonly number[] } | null>(null);

/** The nodes of PoB2's tree that change with the class, with each option's text, for one PoB2 tree folder; null before the engine answered. */
export const engineClassVariants = signal<{ folder: string; variants: ClassVariants } | null>(null);

const screenClassName = computed(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? (g.classes[b.classIndex]?.name ?? "") : "";
});
const screenAscendancyName = computed(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? (g.ascendancies[b.ascendancyIndex]?.name ?? "") : "";
});

/**
 * The graph with the text of the class on screen: a node that changes with the class shows its option's name and stat lines, as
 * PoB2 calculates it. Same indices as `graph`, so it serves everything that shows or writes a node's text (node panel, search,
 * guide, tools); the tree drawing and the calculations keep `graph`. Without an answer of the engine for this tree it is `graph`.
 */
export const textGraph = computed(() => {
  const g = graph.value;
  const held = engineClassVariants.value;
  if (!g || !held || held.folder !== pobTreeFolder(source.value.version)) return g;
  return withClassVariants(g, held.variants, screenClassName.value, screenAscendancyName.value);
});

/**
 * The export on screen against the tree PoB2 calculates with, once the engine has answered for this tree. Null before that,
 * in tree mode (PoB2 does not know the tree) and while no export is loaded.
 */
export const treeComparison = computed<TreeComparison | null>(() => {
  const held = engineTreeIds.value;
  const g = graph.value;
  if (!held || !g || !engineOn.value || held.folder !== pobTreeFolder(source.value.version)) return null;
  const withStats = g.nodes.filter((n) => n.stats.length > 0).map((n) => n.id);
  const placeholders = new Set(g.nodes.filter((n) => n.name === "").map((n) => n.id));
  return compareTreeIds(withStats, held.ids, placeholders);
});

effect(() => {
  const result = treeComparison.value ?? undefined;
  if (typeof window !== "undefined") window.__plannerTreeCheck = result;
});

/** The sentence about a tree that differs from the one PoB2 calculates with; undefined when equal or not checked. */
export const treeDifferenceNote = (): string | undefined => {
  const c = treeComparison.value;
  return c ? treeDifferenceSentence(c) : undefined;
};

/** The warning on every output: the manifest's note, then the tree difference; undefined when there is neither. */
export const dataNoteText = (): string | undefined => joinNotes(manifestNote(), treeDifferenceNote());

/** The pinned PoB2 commit as a pack names it; its `dataNote` is read when asked, so it carries the tree difference once known. */
export const pobPin: PobPin = {
  commit: POB_MANIFEST.commit,
  upstream: POB_MANIFEST.upstream,
  get dataNote() {
    return dataNoteText();
  },
};

export const build = computed(() => history.value?.present ?? null);

export const reach = computed<Reach | null>(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? computeReach(g, b) : null;
});

/** Graph indices of the nodes in each weapon set of the imported build (set by the engine session). */
export const weaponSetIndices = signal<readonly ReadonlySet<number>[]>([]);

/** Graph indices of the nodes the imported build holds without a connection to the tree (jewel effects). */
export const importedDetached = signal<ReadonlySet<number>>(new Set());

/** The state a class change or Reset produced, and with it dropped the detached nodes; null while they stand. */
const detachedClearedTo = signal<BuildState | null>(null);

/** True once the cleared state fell out of the history's reach: no Undo can bring the detached nodes back. */
const detachedDropped = signal(false);

/**
 * The detached nodes belong to the imported build and to what is derived from it. A class change or Reset discards
 * the allocation, and with it these nodes; Undo of that step (the state before it is the present again) brings them back.
 */
export const detachedActive = computed(() => {
  if (detachedDropped.value) return false;
  const cleared = detachedClearedTo.value;
  const h = history.value;
  return !(cleared && h && (h.present === cleared || h.past.includes(cleared)));
});

const NO_INDICES: ReadonlySet<number> = new Set();
/** The detached nodes in effect: those of the import, until the build is no longer derived from it. */
export const detachedIndices = computed(() => (detachedActive.value ? importedDetached.value : NO_INDICES));

/** A new import starts a new history, so the detached nodes of the earlier one are not an issue any more. */
export function forgetDetachedClear(): void {
  detachedClearedTo.value = null;
  detachedDropped.value = false;
}

/** What PoB2's own point count needs besides the tree, from the last answer of the engine; null before the first. */
export const enginePoints = signal<PointsInfo | null>(null);

/** Runs a change that discards the allocation and drops the detached nodes with it. */
function discardingAllocation(act: () => void): void {
  const before = history.peek()?.present;
  act();
  const after = history.peek()?.present;
  if (after && after !== before && detachedActive.peek()) detachedClearedTo.value = after;
}

/** Points the imported build holds beyond the maximum; kept through level and class changes, replaced by the next import. */
export const extraPoints = signal<ExtraPoints>(NO_EXTRA_POINTS);

export const points = computed<Points | null>(() => {
  const g = graph.value;
  const b = build.value;
  const info = enginePoints.value;
  const engine =
    g && info
      ? { extra: info.extra, free: new Set(info.freeNodes.flatMap((id) => g.indexById.get(id) ?? [])) }
      : undefined;
  return g && b
    ? pointsOf(g, b, weaponSetIndices.value, detachedIndices.value, engine, extraPoints.value)
    : null;
});

/** Nodes marked as targets, in the order they were marked. Targets that join the build drop out of `pending`. */
export const targets = signal<readonly number[]>([]);
const targetSet = computed<ReadonlySet<number>>(() => new Set(targets.value));

/** Targets that are not in the build yet. */
export const pending = computed<readonly number[]>(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? pendingTargets(g, b, targets.value) : [];
});

/** The cheapest connection of all pending targets found so far; null when there is none to show. */
export const plan = computed<Plan | null>(() => {
  const g = graph.value;
  const b = build.value;
  const open = pending.value;
  if (!g || !b || open.length === 0) return null;
  const approx = approximatePlan(g, b, open);
  const exact = exactResult.value;
  if (!approx || exact === null || exact.token !== solveToken.value) return approx;
  return improvePlan(g, approx, exact.result);
});

/** True when at least one pending target cannot be connected to the build. */
export const planBlocked = computed(() => pending.value.length > 0 && plan.value === null);

/** Result of the exact search for the targets and build of request `token`. */
const exactResult = signal<{ token: number; result: Connection | null } | null>(null);
/** Number of the latest request for an exact search; older answers are ignored. */
const solveToken = signal(0);
let solver: { graph: TreeGraph; solver: ExactSolver } | null = null;
let requests = 0;

function solverFor(g: TreeGraph): ExactSolver {
  if (solver?.graph !== g) {
    solver?.solver.dispose();
    solver = { graph: g, solver: new ExactSolver(g) };
  }
  return solver.solver;
}

/** Starts the exact search in the worker whenever the build or the targets change. */
effect(() => {
  const g = graph.value;
  const b = build.value;
  const open = pending.value;
  const token = ++requests;
  solveToken.value = token;
  exactResult.value = null;
  if (!g || !b || !exactApplies(open.length)) return;
  solverFor(g)
    .solve(requestFor(token, b, open))
    .then((result) => {
      if (token === requests) exactResult.value = { token, result };
    })
    .catch(() => {});
});

/** The node the preview is about: the selection wins over the hover. */
export const focusNode = computed(() => (selected.value >= 0 ? selected.value : hovered.value));

export interface NodeInfo {
  readonly index: number;
  readonly id: number;
  readonly name: string;
  readonly kind: string;
  readonly stats: readonly string[];
  readonly allocated: boolean;
  /** Start nodes and nodes that cannot be connected cannot be changed. */
  readonly action: "allocate" | "remove" | "none";
  /** Nodes that would be added (allocate) or removed (remove). */
  readonly nodes: readonly number[];
  /** Points the path costs, for allocate. */
  readonly cost: number;
  readonly pool: "passive" | "ascendancy";
  readonly reason: string | null;
  /** Attribute nodes only: the chosen attribute, and whether it can be changed (the node is allocated). */
  readonly attribute: { readonly chosen: Attribute; readonly changeable: boolean } | null;
  /** Marked as a target to connect. */
  readonly target: boolean;
  /** A target can be marked (or, if it is one, unmarked). */
  readonly canTarget: boolean;
}

export const DETACHED_REASON = "Allocated without a connection (jewel effect); it cannot be edited yet";

const NO_TARGETS: ReadonlySet<number> = new Set();

const KIND_LABEL: Record<string, string> = {
  classStart: "Class start",
  small: "Passive",
  notable: "Notable",
  keystone: "Keystone",
  jewelSocket: "Jewel socket",
  mastery: "Mastery",
};

export function nodeInfo(
  g: TreeGraph,
  b: BuildState,
  r: Reach | null,
  i: number,
  marked: ReadonlySet<number> = NO_TARGETS,
  detached: ReadonlySet<number> = NO_TARGETS,
): NodeInfo | null {
  const node = g.nodes[i];
  if (!node) return null;
  let kind = KIND_LABEL[node.kind] ?? node.kind;
  if (node.attribute) kind = "Attribute";
  if (node.ascendancyStart) kind = "Ascendancy start";
  else if (node.ascendancy >= 0) kind = `Ascendancy ${kind.toLowerCase()}`;
  const base = {
    index: i,
    id: node.id,
    name: node.name,
    kind,
    stats: node.stats,
    pool: poolOf(g, i),
    attribute: node.attribute
      ? { chosen: b.attributes.get(i) ?? defaultAttribute(g, b.classIndex), changeable: b.allocated.has(i) }
      : null,
    target: marked.has(i),
  };
  const isRoot =
    g.classes[b.classIndex]?.startNode === i || g.ascendancies[b.ascendancyIndex]?.startNode === i;
  if (isRoot) {
    return {
      ...base,
      allocated: true,
      action: "none",
      nodes: [],
      cost: 0,
      reason: "Start of the build",
      canTarget: false,
    };
  }
  if (detached.has(i) && !b.allocated.has(i)) {
    return {
      ...base,
      allocated: true,
      action: "none",
      nodes: [],
      cost: 0,
      reason: DETACHED_REASON,
      canTarget: false,
    };
  }
  if (b.allocated.has(i)) {
    const removed = [...deallocationPreview(g, b, i)];
    return {
      ...base,
      allocated: true,
      action: "remove",
      nodes: removed,
      cost: 0,
      reason: null,
      canTarget: false,
    };
  }
  const path = r && (r.cost[i] ?? UNREACHED) !== UNREACHED ? pathTo(r, i) : null;
  if (!path || path.length === 0) {
    let reason = "Cannot be connected to this build";
    if (node.ascendancy >= 0 && node.ascendancy !== b.ascendancyIndex)
      reason = "Belongs to another ascendancy";
    if (node.kind === "classStart" || node.ascendancyStart) reason = "Start of another class or ascendancy";
    return { ...base, allocated: false, action: "none", nodes: [], cost: 0, reason, canTarget: base.target };
  }
  const cost = path.reduce((sum, n) => sum + nodeCost(g, n), 0);
  return { ...base, allocated: false, action: "allocate", nodes: path, cost, reason: null, canTarget: true };
}

export const focusInfo = computed(() => {
  const g = textGraph.value;
  const b = build.value;
  const i = focusNode.value;
  return g && b && i >= 0 ? nodeInfo(g, b, reach.value, i, targetSet.value, detachedIndices.value) : null;
});

/** The nodes an optimiser proposal adds and removes; while it is set it is what the tree shows as preview. */
export const proposalPreview = signal<Preview | null>(null);

export const preview = computed<Preview>(() => {
  const proposed = proposalPreview.value;
  if (proposed) return proposed;
  const info = focusInfo.value;
  const planned = plan.value?.nodes ?? [];
  if (info?.action === "remove") return { add: [], remove: info.nodes };
  const add = info?.action === "allocate" ? [...planned, ...info.nodes] : planned;
  return add.length === 0 ? NO_PREVIEW : { add, remove: [] };
});

export const searchIndex = computed(() => {
  const g = textGraph.value;
  return g ? createSearchIndex(g) : null;
});

/** Text in the search field. */
export const searchQuery = signal("");
/** Matches of the current query; null while the field is empty. */
export const searchResult = computed<SearchResult | null>(() => {
  const index = searchIndex.value;
  const query = searchQuery.value;
  return index && query.trim() !== "" ? searchNodes(index, query) : null;
});
/**
 * The hits in the order the player steps through them: nodes of another ascendancy than the chosen
 * one come last, because the build cannot take them.
 */
export function orderHits(g: TreeGraph, ownAscendancy: number, hits: readonly number[]): readonly number[] {
  const foreign = (i: number) => {
    const a = g.nodes[i]?.ascendancy ?? -1;
    return a >= 0 && a !== ownAscendancy;
  };
  return [...hits.filter((i) => !foreign(i)), ...hits.filter(foreign)];
}

export const searchHits = computed<readonly number[]>(() => {
  const g = graph.value;
  const hits = searchResult.value?.hits ?? [];
  return g ? orderHits(g, build.value?.ascendancyIndex ?? -1, hits) : hits;
});
/** The search field is open (narrow screens show it only on request). */
export const searchOpen = signal(false);
/** Position in `searchHits` of the hit the camera last jumped to, -1 for none. */
export const hitCursor = signal(-1);
/** Asks the view to move the camera to a node; `seq` makes repeated jumps to one node distinct. */
export const jump = signal({ node: -1, seq: 0 });

export function setSearch(query: string): void {
  searchQuery.value = query;
  hitCursor.value = -1;
}

export function clearSearch(): void {
  setSearch("");
}

/** Moves to the next (1) or previous (-1) hit: the camera jumps there and the node is selected. */
export function stepHit(direction: 1 | -1): void {
  const hits = searchHits.value;
  if (hits.length === 0) return;
  const at = hitCursor.value;
  const next =
    at < 0 ? (direction === 1 ? 0 : hits.length - 1) : (at + direction + hits.length) % hits.length;
  const node = hits[next] as number;
  hitCursor.value = next;
  hovered.value = -1;
  selected.value = node;
  jump.value = { node, seq: jump.value.seq + 1 };
}

export const looks = computed<Looks | null>(() => {
  const g = graph.value;
  const b = build.value;
  // the step view of the leveling guide draws its own marks; a running search is suspended meanwhile
  const stepped = stepView.value;
  if (g && b && stepped) return computeStepLooks(g, b, stepped, detachedIndices.value);
  return g && b
    ? computeLooks(
        g,
        b,
        preview.value,
        reach.value?.cost,
        searchResult.value?.mask ?? null,
        detachedIndices.value,
      )
    : null;
});

export const undoable = computed(() => (history.value ? canUndo(history.value) : false));
export const redoable = computed(() => (history.value ? canRedo(history.value) : false));

/** Called when the class changes so the view can jump to its start. */
export const classJump = signal(0);

function change(next: (g: TreeGraph, b: BuildState) => BuildState): void {
  const g = graph.value;
  const h = history.value;
  if (!g || !h) return;
  const recorded = record(h, next(g, h.present));
  history.value = recorded;
  // the history cuts its oldest states; once the cleared state that stood in reach is cut, the detached nodes are gone for good
  const cleared = detachedClearedTo.peek();
  if (
    cleared &&
    (h.present === cleared || h.past.includes(cleared)) &&
    recorded.present !== cleared &&
    !recorded.past.includes(cleared)
  ) {
    detachedDropped.value = true;
  }
}

export function toggleNode(i: number): void {
  const info = focusInfoFor(i);
  if (!info) return;
  if (info.action === "allocate") change((g, b) => allocate(g, b, i));
  else if (info.action === "remove") change((g, b) => deallocate(g, b, i));
}

/** Marks the node as a target, or unmarks it. Nodes that cannot be connected cannot be marked. */
export function toggleTarget(i: number): void {
  if (targets.value.includes(i)) {
    targets.value = targets.value.filter((t) => t !== i);
    return;
  }
  if (focusInfoFor(i)?.canTarget) targets.value = [...targets.value, i];
}

/** Sets the attribute an allocated attribute node gives; one undo step. */
export function chooseAttribute(i: number, attribute: Attribute): void {
  change((g, b) => setAttribute(g, b, i, attribute));
}

export function clearTargets(): void {
  targets.value = [];
}

/** Allocates the whole connection of all pending targets as one undo step. */
export function allocatePlan(): void {
  const p = plan.value;
  if (!p || p.nodes.length === 0) return;
  change((g, b) => allocateNodes(g, b, p.nodes));
  targets.value = [];
}

function focusInfoFor(i: number): NodeInfo | null {
  const g = textGraph.value;
  const b = build.value;
  return g && b ? nodeInfo(g, b, reach.value, i, targetSet.value, detachedIndices.value) : null;
}

/**
 * What the pin button of a node does, or null when the node cannot be marked: start nodes, nodes the build holds without a
 * connection, weapon-set nodes and nodes the engine gives for free.
 */
export function pinActionOf(info: NodeInfo): PinAction | null {
  const free = new Set(enginePoints.value?.freeNodes ?? []);
  if (free.has(info.id)) return null;
  if (weaponSetIndices.value.some((set) => set.has(info.index))) return null;
  if (info.allocated ? info.action !== "remove" : info.action !== "allocate") return null;
  return pinAction(pins.value, info.id, info.allocated);
}

/** Keeps, releases, avoids or allows a node, whichever its button says. */
export function togglePin(index: number): void {
  const info = focusInfoFor(index);
  const action = info && pinActionOf(info);
  if (info && action) pins.value = applyPin(pins.peek(), action, info.id);
}

export function chooseClass(classIndex: number): void {
  discardingAllocation(() => change((g, b) => setClass(g, b, classIndex)));
  selected.value = -1;
  targets.value = [];
  classJump.value++;
}

export function chooseAscendancy(ascendancyIndex: number): void {
  change((g, b) => setAscendancy(g, b, ascendancyIndex));
}

export function changeLevel(level: number): void {
  if (Number.isFinite(level)) change((_, b) => setLevel(b, level));
}

/**
 * What a level field does on change: an empty or unreadable value leaves the level alone, anything else is passed to
 * `changeLevel`. Returns the level the field shows afterwards (the build's own, clamped and rounded).
 */
export function commitLevelText(text: string): number | null {
  const n = text.trim() === "" ? Number.NaN : Number(text);
  if (Number.isFinite(n) && n >= 1) changeLevel(n);
  return history.peek()?.present.level ?? null;
}

export function resetBuild(): void {
  discardingAllocation(() =>
    change((_, b) => {
      const fresh = createBuild(b.classIndex, b.level);
      return { ...fresh, ascendancyIndex: b.ascendancyIndex };
    }),
  );
}

export function undoBuild(): void {
  if (history.value) history.value = undo(history.value);
}

export function redoBuild(): void {
  if (history.value) history.value = redo(history.value);
}

/** Saves the build whenever it changes. */
let saving: ReturnType<typeof setTimeout> | undefined;
effect(() => {
  const g = graph.value;
  const b = build.value;
  const marks = pins.value;
  if (!g || !b) return;
  clearTimeout(saving);
  const version = source.peek().version;
  saving = setTimeout(() => void writeBuild(version, saveBuild(g, b, marks)), 150);
});

/** Marks follow the build: a kept node that is gone and an avoided node that was taken by hand are released. */
effect(() => {
  const g = graph.value;
  const b = build.value;
  if (!g || !b) return;
  const next = prune(pins.peek(), new Set([...b.allocated].map((i) => g.nodes[i]?.id ?? -1)));
  if (next !== pins.peek()) pins.value = next;
});

/** Waits until the last change is written (for tests and before closing). */
export async function flushSave(): Promise<void> {
  const g = graph.value;
  const b = build.value;
  clearTimeout(saving);
  if (g && b) await writeBuild(source.peek().version, saveBuild(g, b, pins.peek()));
}

/** Stores the tree of the open build of a game version; waits for the library, which `load` opens. */
async function writeBuild(version: string, saved: SavedBuild): Promise<void> {
  try {
    const library = await appLibrary();
    await library.writeTree(version, saved);
    publishIndex(library);
  } catch {
    // the build stays on screen; the next change tries again
  }
}

/** Stores the choice of game version and reloads the page, which loads that tree and starts or leaves out the engine. */
export async function chooseVersion(version: string): Promise<void> {
  if (version === source.peek().version) return;
  await flushSave();
  await appStore().put(VERSION_CHOICE_KEY, version);
  location.reload();
}

/**
 * Puts a stored tree on screen as the build: the build and its marks, a new history, nothing selected. Without a (usable)
 * stored tree it is a new build at the level cap, so the point counter shows the full budget.
 */
export function showStoredBuild(g: TreeGraph, stored: unknown): void {
  const saved = restoreBuild(g, stored);
  pins.value = saved ? restorePins(g, stored) : NO_PINS;
  // The class New build offers first, so the empty start screen shows a class its button can make.
  const firstClass =
    newBuildClasses(g)[0]?.index ??
    Math.max(
      0,
      g.classes.findIndex((c) => c.startNode >= 0),
    );
  history.value = createHistory(saved ?? createBuild(firstClass, MAX_LEVEL));
  hovered.value = -1;
  selected.value = -1;
  targets.value = [];
}

/**
 * Before a stored tree is shown: when this tree cannot hold all of it, the stored tree is kept as a version first
 * (the save effect would write the cut build over it) and the player is told. Must finish before `showStoredBuild`.
 */
export async function keepIfLost(
  library: {
    saveVersion(id: string): Promise<number | null>;
    markAssistant(id: string, rev: number | null, why?: "tree"): Promise<void>;
  },
  id: string | null,
  g: TreeGraph,
  stored: unknown,
): Promise<void> {
  if (id === null || !restoreLosesNodes(g, stored)) return;
  const rev = await library.saveVersion(id);
  if (rev === null) return;
  await library.markAssistant(id, rev, "tree");
  treeNotice.value = TREE_NOTICE_TEXT;
}

export async function load(): Promise<void> {
  status.value = { kind: "loading" };
  try {
    const chosen = await appStore().get(VERSION_CHOICE_KEY);
    const picked = pickSource(availableSources(), chosen);
    source.value = picked;
    const { data, state } = await loadTree({ source: picked });
    // Without a network the loader may hand out a stored export of another version: the build and the numbers follow the tree on screen.
    if (state.version !== picked.version) {
      source.value = availableSources().find((s) => s.version === state.version) ?? picked;
    }
    const g = buildGraph(data);
    const hiddenIds = new Set<number>();
    for (const [key, n] of Object.entries(data.nodes)) if (n.hideConnection) hiddenIds.add(Number(key));
    const library = await openAppLibrary(source.peek().version);
    publishIndex(library);
    const openId = library.activeId(source.peek().version);
    const stored = openId === null ? undefined : await library.readTree(openId);
    await keepIfLost(library, openId, g, stored);
    showStoredBuild(g, stored);
    status.value = {
      kind: "ready",
      counts: countTree(data),
      data: state,
      graph: g,
      hiddenIds,
      tree: data,
      notes: data.warnings ?? [],
    };
  } catch (e) {
    status.value = { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}
