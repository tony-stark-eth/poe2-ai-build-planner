import { candidateOf } from "../optimizer/moves";
import { allocate, type BuildState, deallocate, points } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { changedRows } from "../ui/stat-pairs";
import { barNumbers, damageFields, KIND_SENTENCE, nodeRef, sentenceOf, sourceLine } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

const MAX_NODES = 40;

const labelOf = (graph: TreeGraph, index: number): string => {
  const node = graph.nodes[index];
  return `${node?.name || "A node"} (id ${node?.id})`;
};

/** The graph indices of node ids, or the first id the tree does not have as a sentence. */
function indicesOf(graph: TreeGraph, ids: readonly number[]): number[] {
  return [...new Set(ids)].map((id) => {
    const i = graph.indexById.get(id);
    if (i === undefined || !graph.nodes[i]?.walkable)
      throw new ToolError(`There is no node with id ${id} in this tree.`);
    return i;
  });
}

/**
 * The build with the nodes added the way a click in the tree adds them (with the shortest path) and the nodes removed the way
 * a click removes them (with everything that hangs on them). Removals come first, so a path may use the room they leave.
 */
function changedBuild(
  graph: TreeGraph,
  build: BuildState,
  add: readonly number[],
  remove: readonly number[],
): BuildState {
  let state = build;
  for (const i of remove) {
    if (!build.allocated.has(i))
      throw new ToolError(`${labelOf(graph, i)} is not in the build, so it cannot be removed.`);
    if (!state.allocated.has(i)) continue;
    const next = deallocate(graph, state, i);
    if (next === state) throw new ToolError(`${labelOf(graph, i)} cannot be removed.`);
    state = next;
  }
  for (const i of add) {
    if (build.allocated.has(i) && !remove.includes(i))
      throw new ToolError(`${labelOf(graph, i)} is already in the build.`);
    if (state.allocated.has(i)) continue;
    const next = allocate(graph, state, i);
    if (!next.allocated.has(i))
      throw new ToolError(`${labelOf(graph, i)} cannot be connected to this build, so it cannot be added.`);
    state = next;
  }
  return state;
}

export function evaluateNodesTool(deps: ToolDeps): Tool {
  return {
    name: "evaluate_nodes",
    description:
      "Asks Path of Building 2 what the build's numbers would be if these passive nodes were added and these removed, without " +
      "changing the build. Added nodes are connected the way a click in the tree connects them (the cheapest path from the build), " +
      "removed nodes take everything with them that hangs on them. Gives the numbers before and after (same keys as get_build), " +
      "the rows that change with their change in per cent, the nodes the change really contains (path nodes included) and the " +
      "points it costs or frees. Give node ids from search_nodes; 1 to 40 ids together. The engine refuses some changes " +
      "(for example nodes that grant a skill); then the answer says so and has no numbers. Use this instead of guessing what a node is worth. " +
      KIND_SENTENCE +
      " " +
      "What the passive points of a level or a quest are worth in the rules of the game is in get_rules.",
    inputSchema: {
      type: "object",
      properties: {
        add: {
          type: "array",
          items: { type: "integer" },
          maxItems: MAX_NODES,
          description: "Ids of nodes to add to the build; may be empty when only removing.",
        },
        remove: {
          type: "array",
          items: { type: "integer" },
          maxItems: MAX_NODES,
          description: "Ids of nodes the build holds and that would be taken out.",
        },
      },
      required: ["add"],
      additionalProperties: false,
    },
    async run(input) {
      const graph = deps.graph();
      const build = deps.build();
      if (!graph || !build) throw new ToolError("The passive tree is not loaded yet.");
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError("The numbers are being calculated again after a change. Ask again in a moment.");
      const before = deps.stats();
      const evaluate = deps.evaluator();
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so nothing can be calculated.",
        );
      if (!before || !evaluate)
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      const addIds = input.add as number[];
      const removeIds = (input.remove ?? []) as number[];
      if (addIds.length + removeIds.length === 0)
        throw new ToolError("Give at least one node id to add or remove.");
      if (addIds.length + removeIds.length > MAX_NODES)
        throw new ToolError(`Give at most ${MAX_NODES} node ids in all.`);
      const add = indicesOf(graph, addIds);
      const remove = indicesOf(graph, removeIds);
      const both = add.find((i) => remove.includes(i));
      if (both !== undefined) throw new ToolError(`${labelOf(graph, both)} is in both lists.`);
      const state = changedBuild(graph, build, add, remove);
      const candidate = candidateOf(build, state);
      if (candidate.add.length === 0 && candidate.remove.length === 0)
        throw new ToolError("This change leaves the build as it is.");
      let after: Awaited<ReturnType<typeof evaluate>>;
      try {
        after = await evaluate(candidate);
      } catch (e) {
        throw new ToolError(sentenceOf(e, "The engine could not calculate this change."));
      }
      if (!after)
        throw new ToolError(
          "The engine cannot calculate this change. It refuses some changes, for example nodes that grant a skill, nodes that no path from the start reaches, or a removal that is not complete.",
        );
      const used = points(graph, build);
      const usedAfter = points(graph, state);
      const result: JsonValue = {
        ...damageFields(before),
        before: barNumbers(before),
        after: barNumbers(after),
        changes: changedRows(before, after).map((r) => ({
          stat: r.key,
          label: r.label,
          before: r.before,
          after: r.after,
          change: r.change,
        })),
        added: candidate.add.map((i) => nodeRef(graph, i)),
        removed: candidate.remove.map((i) => nodeRef(graph, i)),
        points: {
          passive: { before: used.passive.used, after: usedAfter.passive.used, max: used.passive.max },
          ascendancy: {
            before: used.ascendancy.used,
            after: usedAfter.ascendancy.used,
            max: used.ascendancy.max,
          },
        },
        ...(candidate.add.some((i) => graph.nodes[i]?.attribute) && {
          note: "Attribute nodes on the path take the class's default attribute.",
        }),
        source: sourceLine(deps),
      };
      return result;
    },
  };
}
