import { formatStat } from "../tree/stat-text";
import { nodeRef } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

const DEFAULT_LIMIT = 10;

export function searchNodesTool(deps: ToolDeps): Tool {
  return {
    name: "search_nodes",
    description:
      "Searches the passive tree like the search box of the app: every word of the query must appear in a node's name or its stat " +
      "lines (case and accents do not matter). Gives for each hit the node id, name, kind (passive, notable, keystone, attribute, " +
      "jewel socket, ascendancy ...), its stat lines, whether the build already holds it, and how many passive points the shortest " +
      "path from the build to it costs (0 when held, null when it cannot be connected to this build, with a note saying why). " +
      "Hits whose name matches come first; nodes of other ascendancies come last. Use the node ids with evaluate_nodes.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description: "Words to look for in node names and stat lines.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: DEFAULT_LIMIT,
          description: "How many hits to return, 1 to 20. Default 10.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    async run(input) {
      const graph = deps.graph();
      if (!graph || !deps.build()) throw new ToolError("The passive tree is not loaded yet.");
      const query = String(input.query);
      const limit = typeof input.limit === "number" ? input.limit : DEFAULT_LIMIT;
      const hits = deps.search(query);
      const nodes: JsonValue[] = [];
      for (const i of hits) {
        if (nodes.length >= limit) break;
        const info = deps.describe(i);
        if (!info) continue;
        const node = graph.nodes[i];
        nodes.push({
          ...nodeRef(graph, i),
          stats: (node?.stats ?? []).map(formatStat),
          allocated: info.allocated,
          pathCost: info.allocated ? 0 : info.action === "allocate" ? info.cost : null,
          note: !info.allocated && info.action !== "allocate" ? info.reason : null,
        });
      }
      return { query, matches: hits.length, shown: nodes.length, nodes };
    },
  };
}
