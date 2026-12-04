// The tool interface of the planner for a language model: a few functions that read the build and ask the engine, with
// JSON Schema inputs and plain-sentence errors. No transport and no model here; an MCP server or a chat sits in front.
//
// The model never calculates: every number a tool gives comes from the engine through the functions the interface calls.

import { bestBuildTool } from "./best-build";
import { checkItemTool } from "./check-item";
import { sentenceOf } from "./common";
import { compareGuideTool } from "./compare-guide";
import { evaluateNodesTool } from "./evaluate-nodes";
import { getBuildTool } from "./get-build";
import { getGuideTool } from "./get-guide";
import { getRulesTool } from "./get-rules";
import { getSkillRulesTool } from "./get-skill-rules";
import { getUniquesTool } from "./get-uniques";
import { optimiseTool } from "./optimise-tool";
import { rankSkillsTool } from "./rank-skills";
import { checkInput, type JsonValue, READS, SCHEMA_DIALECT, type ToolInfo } from "./schema";
import { searchNodesTool } from "./search-nodes";
import { type Tool, type ToolAnswer, type ToolDeps, ToolError } from "./types";
import {
  applyProposalTool,
  copyBuildTool,
  createBuildTool,
  listBuildsTool,
  openBuildTool,
  setUniqueTool,
  updateBuildTool,
} from "./write-tools";

export type { JsonSchema, JsonValue, ToolInfo } from "./schema";
export type {
  BestHandle,
  GuideHandle,
  OptimiseHandle,
  RankHandle,
  ToolAnswer,
  ToolDeps,
  UniqueHandle,
} from "./types";

/** The most characters of JSON one tool answer may have; a bigger one is an error that names a smaller request. */
export const MAX_ANSWER_CHARS = 20000;

export interface Tools {
  listTools(): ToolInfo[];
  callTool(name: string, input: unknown): Promise<ToolAnswer>;
}

const appTools = (deps: ToolDeps): Tool[] => [
  getBuildTool(deps),
  searchNodesTool(deps),
  evaluateNodesTool(deps),
  optimiseTool(deps),
  getRulesTool(deps),
  getSkillRulesTool(deps),
  getGuideTool(deps),
  rankSkillsTool(deps),
  listBuildsTool(deps),
  openBuildTool(deps),
  createBuildTool(deps),
  copyBuildTool(deps),
  applyProposalTool(deps),
  updateBuildTool(deps),
  getUniquesTool(deps),
  setUniqueTool(deps),
  bestBuildTool(deps),
  checkItemTool(deps),
  compareGuideTool(deps),
];

/** The tools over these dependencies. `make` is for tests of the frame; the app uses the nineteen tools. */
export function createTools(deps: ToolDeps, make: (deps: ToolDeps) => Tool[] = appTools): Tools {
  const tools = make(deps);
  const byName = new Map(tools.map((t) => [t.name, t]));
  return {
    listTools: () =>
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: { $schema: SCHEMA_DIALECT, ...t.inputSchema },
        annotations: t.annotations ?? READS,
      })),
    async callTool(name, input) {
      try {
        const tool = byName.get(name);
        if (!tool) return { ok: false, error: `There is no tool called "${name}".` };
        const fields = input === undefined || input === null ? {} : input;
        const problem = checkInput(tool.inputSchema, fields);
        if (problem) return { ok: false, error: problem };
        const result: JsonValue = await tool.run(fields as Record<string, unknown>);
        const size = JSON.stringify(result).length;
        const limit = tool.maxAnswerChars ?? MAX_ANSWER_CHARS;
        if (size > limit)
          return {
            ok: false,
            error: `The answer of ${name} would be ${size} characters, more than the limit of ${limit}. Ask for less: a smaller request such as fewer nodes, one checkpoint or one page.`,
          };
        return { ok: true, result };
      } catch (e) {
        if (e instanceof ToolError) return { ok: false, error: e.message };
        return { ok: false, error: sentenceOf(e, "The tool could not finish. Try again.") };
      }
    },
  };
}
