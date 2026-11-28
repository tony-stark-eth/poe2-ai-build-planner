import { computed, effect, signal } from "@preact/signals";
import { appStore } from "../data/kv";
import { type DataState, loadTree } from "../data/loader";
import { countTree, type TreeCounts } from "../data/tree-format";
import {
  allocate,
  type BuildState,
  createBuild,
  deallocate,
  deallocationPreview,
  setAscendancy,
  setClass,
  setLevel,
} from "../tree/build";
import { canRedo, canUndo, createHistory, type History, record, redo, undo } from "../tree/history";
import { buildGraph, type TreeGraph } from "../tree/model";
import { computeReach, pathTo, type Reach, UNREACHED } from "../tree/path";
import { computeLooks, type Looks, NO_PREVIEW, type Preview } from "../tree/render/states";
import { MAX_LEVEL, nodeCost, type Points, pointsOf, poolOf } from "../tree/rules";
import { createSearchIndex, type SearchResult, searchNodes } from "../tree/search";
import { restoreBuild, saveBuild } from "./saved-build";

export type Status =
  | { kind: "loading" }
  | {
      kind: "ready";
      counts: TreeCounts;
      data: DataState;
      graph: TreeGraph;
      /** Skill ids of nodes whose connections are not drawn. */
      hiddenIds: ReadonlySet<number>;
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

const BUILD_KEY = "build:current";

export const graph = computed(() => {
  const s = status.value;
  return s.kind === "ready" ? s.graph : null;
});

export const build = computed(() => history.value?.present ?? null);

export const reach = computed<Reach | null>(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? computeReach(g, b) : null;
});

export const points = computed<Points | null>(() => {
  const g = graph.value;
  const b = build.value;
  return g && b ? pointsOf(g, b) : null;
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
}

const KIND_LABEL: Record<string, string> = {
  classStart: "Class start",
  small: "Passive",
  notable: "Notable",
  keystone: "Keystone",
  jewelSocket: "Jewel socket",
  mastery: "Mastery",
};

export function nodeInfo(g: TreeGraph, b: BuildState, r: Reach | null, i: number): NodeInfo | null {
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
  };
  const isRoot =
    g.classes[b.classIndex]?.startNode === i || g.ascendancies[b.ascendancyIndex]?.startNode === i;
  if (isRoot) {
    return { ...base, allocated: true, action: "none", nodes: [], cost: 0, reason: "Start of the build" };
  }
  if (b.allocated.has(i)) {
    const removed = [...deallocationPreview(g, b, i)];
    return { ...base, allocated: true, action: "remove", nodes: removed, cost: 0, reason: null };
  }
  const path = r && (r.cost[i] ?? UNREACHED) !== UNREACHED ? pathTo(r, i) : null;
  if (!path || path.length === 0) {
    let reason = "Cannot be connected to this build";
    if (node.ascendancy >= 0 && node.ascendancy !== b.ascendancyIndex)
      reason = "Belongs to another ascendancy";
    if (node.kind === "classStart" || node.ascendancyStart) reason = "Start of another class or ascendancy";
    return { ...base, allocated: false, action: "none", nodes: [], cost: 0, reason };
  }
  const cost = path.reduce((sum, n) => sum + nodeCost(g, n), 0);
  return { ...base, allocated: false, action: "allocate", nodes: path, cost, reason: null };
}

export const focusInfo = computed(() => {
  const g = graph.value;
  const b = build.value;
  const i = focusNode.value;
  return g && b && i >= 0 ? nodeInfo(g, b, reach.value, i) : null;
});

export const preview = computed<Preview>(() => {
  const info = focusInfo.value;
  if (!info) return NO_PREVIEW;
  if (info.action === "allocate") return { add: info.nodes, remove: [] };
  if (info.action === "remove") return { add: [], remove: info.nodes };
  return NO_PREVIEW;
});

const searchIndex = computed(() => {
  const g = graph.value;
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
/** The search field is open (narrow screens show it only on request). */
export const searchOpen = signal(false);
/** Position in `searchResult.hits` of the hit the camera last jumped to, -1 for none. */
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
  const hits = searchResult.value?.hits ?? [];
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
  return g && b
    ? computeLooks(g, b, preview.value, reach.value?.cost, searchResult.value?.mask ?? null)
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
  history.value = record(h, next(g, h.present));
}

export function toggleNode(i: number): void {
  const info = focusInfoFor(i);
  if (!info) return;
  if (info.action === "allocate") change((g, b) => allocate(g, b, i));
  else if (info.action === "remove") change((g, b) => deallocate(g, b, i));
}

function focusInfoFor(i: number): NodeInfo | null {
  const g = graph.value;
  const b = build.value;
  return g && b ? nodeInfo(g, b, reach.value, i) : null;
}

export function chooseClass(classIndex: number): void {
  change((g, b) => setClass(g, b, classIndex));
  selected.value = -1;
  classJump.value++;
}

export function chooseAscendancy(ascendancyIndex: number): void {
  change((g, b) => setAscendancy(g, b, ascendancyIndex));
}

export function changeLevel(level: number): void {
  if (Number.isFinite(level)) change((_, b) => setLevel(b, level));
}

export function resetBuild(): void {
  change((_, b) => {
    const fresh = createBuild(b.classIndex, b.level);
    return { ...fresh, ascendancyIndex: b.ascendancyIndex };
  });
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
  if (!g || !b) return;
  clearTimeout(saving);
  saving = setTimeout(() => void appStore().put(BUILD_KEY, saveBuild(g, b)), 150);
});

/** Waits until the last change is written (for tests and before closing). */
export async function flushSave(): Promise<void> {
  const g = graph.value;
  const b = build.value;
  clearTimeout(saving);
  if (g && b) await appStore().put(BUILD_KEY, saveBuild(g, b));
}

export async function load(): Promise<void> {
  status.value = { kind: "loading" };
  try {
    const { data, state } = await loadTree();
    const g = buildGraph(data);
    const hiddenIds = new Set<number>();
    for (const [key, n] of Object.entries(data.nodes)) if (n.hideConnection) hiddenIds.add(Number(key));
    const saved = restoreBuild(g, await appStore().get(BUILD_KEY));
    const firstClass = Math.max(
      0,
      g.classes.findIndex((c) => c.startNode >= 0),
    );
    // A new build starts at the level cap so the point counter shows the full budget.
    history.value = createHistory(saved ?? createBuild(firstClass, MAX_LEVEL));
    hovered.value = -1;
    selected.value = -1;
    status.value = { kind: "ready", counts: countTree(data), data: state, graph: g, hiddenIds };
  } catch (e) {
    status.value = { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}
