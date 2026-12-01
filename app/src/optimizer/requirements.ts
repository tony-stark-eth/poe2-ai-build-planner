/**
 * Meeting the attribute requirements of the skill and the gear. PoB2 only reports a missing attribute (`ReqStr` and so
 * on), so what a step gives is always read from the evaluator, never assumed. First the attribute nodes a proposal adds
 * take the needed choices (`relabelAttributes`); then attribute nodes the build already has change their choice from an
 * attribute with a surplus (`rechooseAttributes`, no points); only when that is not enough, free points go into the nearest
 * attribute nodes before the search (`meetRequirements`).
 */
import type { Stats } from "../engine/protocol";
import { type Attribute, allocateNodes, type BuildState, setAttribute } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, pathTo, UNREACHED } from "../tree/path";
import { nodeCost } from "../tree/rules";
import { candidateOf, freePoints, isValid, type SearchSpace } from "./moves";
import type { Evaluator } from "./types";

export interface AttributeCounts {
  str: number;
  dex: number;
  int: number;
}

/** How the proposal meets the requirements and what it still lacks. */
export interface RequirementsReport {
  /**
   * Added nodes whose attribute serves a requirement: attribute nodes the search added and the pass gave the needed
   * choice, and the points the fallback phase spent (its path nodes count toward the attribute of the step).
   */
  chosen: AttributeCounts;
  /** What the final proposal still misses. */
  missing: AttributeCounts;
  /** Attribute nodes the build already had whose choice the proposal changes, per pair of attributes; absent when none. */
  rechosen?: Rechosen[];
}

/** Attribute nodes of the build that change from one attribute to another. */
export interface Rechosen {
  from: Attribute;
  to: Attribute;
  count: number;
}

const ATTRIBUTES = [
  { choice: "strength", count: "str", have: "Str", need: "ReqStr" },
  { choice: "dexterity", count: "dex", have: "Dex", need: "ReqDex" },
  { choice: "intelligence", count: "int", have: "Int", need: "ReqInt" },
] as const;

export const noCounts = (): AttributeCounts => ({ str: 0, dex: 0, int: 0 });

/** How much of each attribute the skill and the gear still need; 0 where it is met or a figure is absent. */
export function attributeGaps(stats: Stats): AttributeCounts {
  const out = noCounts();
  for (const a of ATTRIBUTES) {
    const have = stats[a.have];
    const need = stats[a.need];
    if (have === null || need === null || !Number.isFinite(have) || !Number.isFinite(need)) continue;
    out[a.count] = Math.max(0, Math.ceil(need - have));
  }
  return out;
}

export const totalGap = (c: AttributeCounts): number => c.str + c.dex + c.int;

export interface RequirementsPhase {
  /** The tree after the phase; the build itself when nothing was to do. */
  state: BuildState;
  /** Stats of `state`. */
  stats: Stats;
  /** Stats of the build itself (the phase's first evaluation). */
  baseStats: Stats;
  spent: AttributeCounts;
  evaluations: number;
}

/**
 * Spends free points on attribute nodes while a requirement is missing: each step takes the cheapest path to the nearest
 * attribute node the run may allocate (ties by node id), gives every attribute node on it the attribute with the largest
 * gap, and keeps the step only if the evaluator says the total gap shrank. Ends when nothing is missing, the points are
 * used up, no node is reachable, or a step did not help. Same input, same nodes. Null when the build cannot be evaluated.
 */
export async function meetRequirements(input: {
  space: SearchSpace;
  evaluator: Evaluator;
  signal?: AbortSignal;
}): Promise<RequirementsPhase | null> {
  const { space, evaluator, signal } = input;
  const { base } = space;
  let evaluations = 0;
  const spent = noCounts();
  const [first] = signal?.aborted ? [null] : await evaluator.evaluate([candidateOf(base, base)], signal);
  evaluations++;
  if (!first) return null;
  let state = base;
  let stats = first;
  for (;;) {
    const gaps = attributeGaps(stats);
    if (totalGap(gaps) === 0 || signal?.aborted || freePoints(space, state).passive <= 0) break;
    // the attribute with the largest gap; ties in the order strength, dexterity, intelligence
    const wanted = ATTRIBUTES.reduce((best, a) => (gaps[a.count] > gaps[best.count] ? a : best));
    const next = nearestAttributeStep(space, state, wanted.choice);
    if (!next) break;
    const [answer] = await evaluator.evaluate([candidateOf(base, next.state)], signal);
    evaluations++;
    if (!answer || totalGap(attributeGaps(answer)) >= totalGap(gaps)) break;
    state = next.state;
    stats = answer;
    spent[wanted.count] += next.points;
  }
  return { state, stats, baseStats: first, spent, evaluations };
}

export interface Relabelled {
  state: BuildState;
  /** Stats of `state`. */
  stats: Stats;
  /** Attribute nodes that serve a requirement, per attribute. */
  chosen: AttributeCounts;
  evaluations: number;
}

/**
 * Gives the attribute nodes `state` adds to `base` the choices the requirements need: in node id order, each node gets the
 * attribute with the largest remaining gap, and the gaps are read from the evaluator's answer for the whole state. A node
 * that already has that choice counts as serving it. A step that does not shrink the total gap is undone and ends the
 * pass. Attribute nodes of `base` keep their choice.
 */
export async function relabelAttributes(input: {
  graph: TreeGraph;
  base: BuildState;
  state: BuildState;
  stats: Stats;
  evaluator: Evaluator;
  /** Nodes the pass leaves alone (the fallback phase's own). */
  skip?: ReadonlySet<number>;
  /** True when the pass should stop (the run was cancelled). */
  cancelled?: () => boolean;
}): Promise<Relabelled> {
  const { graph, base, evaluator } = input;
  const nodes = [...input.state.allocated]
    .filter((i) => !base.allocated.has(i) && !input.skip?.has(i) && graph.nodes[i]?.attribute)
    .sort((a, b) => (graph.nodes[a]?.id as number) - (graph.nodes[b]?.id as number));
  let state = input.state;
  let stats = input.stats;
  const chosen = noCounts();
  let evaluations = 0;
  for (const node of nodes) {
    const gaps = attributeGaps(stats);
    if (totalGap(gaps) === 0 || input.cancelled?.()) break;
    const wanted = ATTRIBUTES.reduce((best, a) => (gaps[a.count] > gaps[best.count] ? a : best));
    if (state.attributes.get(node) === wanted.choice) {
      chosen[wanted.count]++;
      continue;
    }
    const next = setAttribute(graph, state, node, wanted.choice);
    const [answer] = await evaluator.evaluate([candidateOf(base, next)]);
    evaluations++;
    if (!answer || totalGap(attributeGaps(answer)) >= totalGap(gaps)) break;
    state = next;
    stats = answer;
    chosen[wanted.count]++;
  }
  return { state, stats, chosen, evaluations };
}

/** The state after taking the nearest attribute node, with the points it cost; null when none can be taken. */
function nearestAttributeStep(
  space: SearchSpace,
  state: BuildState,
  choice: Attribute,
): { state: BuildState; points: number } | null {
  const { graph } = space;
  const reach = computeReach(graph, state);
  const candidates: number[] = [];
  for (let i = 0; i < graph.count; i++) {
    const node = graph.nodes[i];
    if (!node?.attribute || graph.enterable[i] !== 1 || state.allocated.has(i) || space.locked.has(i))
      continue;
    if ((reach.cost[i] as number) === UNREACHED) continue;
    candidates.push(i);
  }
  candidates.sort(
    (a, b) =>
      (reach.cost[a] as number) - (reach.cost[b] as number) ||
      (graph.nodes[a]?.id as number) - (graph.nodes[b]?.id as number),
  );
  for (const target of candidates) {
    const path = pathTo(reach, target);
    if (!path || path.length === 0 || path.some((i) => space.locked.has(i))) continue;
    let next = allocateNodes(graph, state, path);
    if (next === state) continue;
    for (const i of path) {
      if (graph.nodes[i]?.attribute && next.allocated.has(i)) next = setAttribute(graph, next, i, choice);
    }
    if (!isValid(space, next)) continue;
    return { state: next, points: path.reduce((sum, i) => sum + nodeCost(graph, i), 0) };
  }
  return null;
}

/** The attribute nodes both states hold whose choice differs, in graph index order; a node without a choice in `base` is left out. */
export function changedChoices(base: BuildState, state: BuildState): number[] {
  const out: number[] = [];
  for (const [i, from] of base.attributes) {
    const to = state.attributes.get(i);
    if (to !== undefined && to !== from && base.allocated.has(i) && state.allocated.has(i)) out.push(i);
  }
  return out.sort((a, b) => a - b);
}

/** What `changedChoices(base, state)` amounts to, per pair of attributes, in a fixed order; empty when no choice changes. */
export function rechosenOf(base: BuildState, state: BuildState): Rechosen[] {
  const counts = new Map<string, Rechosen>();
  for (const i of changedChoices(base, state)) {
    const from = base.attributes.get(i) as Attribute;
    const to = state.attributes.get(i) as Attribute;
    const key = `${from}>${to}`;
    counts.set(key, { from, to, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`));
}

/** The most re-choices one pass calculates (each one is a whole-tree calculation, about a second). */
export const MAX_RECHOICE_STEPS = 8;

export interface Rechoice {
  state: BuildState;
  /** Stats of `state`: the whole-tree calculation of the last kept step, or the given stats when nothing changed. */
  stats: Stats;
  rechosen: Rechosen[];
  /** Whole-tree calculations made. */
  evaluations: number;
}

/**
 * Meets what is still missing by changing the choice of attribute nodes the build already has, which costs no points: in node
 * id order, a node whose attribute has a surplus (the evaluator's `have` above its `need`) takes the attribute with the largest
 * gap. A step is kept only when the total gap shrinks and no other attribute's gap grows; otherwise it is undone and the next
 * node is tried. A candidate cannot name the choice of a node the build holds, so each step is a whole-tree calculation
 * (`verify`, the pool's `verifyTree`); at most `MAX_RECHOICE_STEPS` are made. Does nothing when no gap is missing. The same
 * input gives the same result.
 */
export async function rechooseAttributes(input: {
  graph: TreeGraph;
  base: BuildState;
  state: BuildState;
  stats: Stats;
  verify: (state: BuildState) => Promise<Stats | null>;
  /** Nodes the pass leaves alone. */
  skip?: ReadonlySet<number>;
  cancelled?: () => boolean;
  maxSteps?: number;
}): Promise<Rechoice> {
  const { graph, base, verify } = input;
  const unchanged: Rechoice = { state: input.state, stats: input.stats, rechosen: [], evaluations: 0 };
  if (totalGap(attributeGaps(input.stats)) === 0) return unchanged;
  const nodes = [...input.state.allocated]
    .filter(
      (i) =>
        base.allocated.has(i) &&
        !input.skip?.has(i) &&
        graph.nodes[i]?.attribute &&
        input.state.attributes.has(i),
    )
    .sort((a, b) => (graph.nodes[a]?.id as number) - (graph.nodes[b]?.id as number));
  if (nodes.length === 0 || input.cancelled?.()) return unchanged;
  // the gaps are read from the whole-tree calculation, the same one the steps are compared with
  let evaluations = 1;
  const reference = await verify(input.state);
  if (!reference || totalGap(attributeGaps(reference)) === 0) return { ...unchanged, evaluations };
  let state = input.state;
  let current = reference;
  const done = new Map<string, Rechosen>();
  let steps = 0;
  for (const node of nodes) {
    const gaps = attributeGaps(current);
    if (totalGap(gaps) === 0 || input.cancelled?.() || steps >= (input.maxSteps ?? MAX_RECHOICE_STEPS)) break;
    const wanted = ATTRIBUTES.reduce((best, a) => (gaps[a.count] > gaps[best.count] ? a : best));
    const from = ATTRIBUTES.find((a) => a.choice === state.attributes.get(node));
    if (!from || from.choice === wanted.choice) continue;
    const have = current[from.have];
    const need = current[from.need] ?? 0;
    if (have === null || !Number.isFinite(have) || have - need <= 0) continue;
    steps++;
    evaluations++;
    const next = setAttribute(graph, state, node, wanted.choice);
    const answer = await verify(next);
    if (!answer) continue;
    const after = attributeGaps(answer);
    if (totalGap(after) >= totalGap(gaps)) continue;
    if (ATTRIBUTES.some((a) => a.choice !== wanted.choice && after[a.count] > gaps[a.count])) continue;
    state = next;
    current = answer;
    const key = `${from.choice}>${wanted.choice}`;
    const was = done.get(key);
    done.set(key, { from: from.choice, to: wanted.choice, count: (was?.count ?? 0) + 1 });
  }
  if (done.size === 0) return { ...unchanged, evaluations };
  return { state, stats: current, rechosen: [...done.values()], evaluations };
}
