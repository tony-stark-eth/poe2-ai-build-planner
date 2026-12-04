import { describe, expect, it } from "vitest";
import { fakeDeps } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { ToolDeps } from "./types";

const INPUTS: Record<string, unknown> = {
  get_build: {},
  search_nodes: { query: "alpha" },
  evaluate_nodes: { add: [104] },
  optimise: { goal: "damage" },
  get_rules: {},
  get_skill_rules: { skill: "known" },
  get_guide: {},
};

describe("the nineteen tools", () => {
  it("are listed with a description and a valid schema", () => {
    const list = createTools(fakeDeps()).listTools();
    expect(list.map((t) => t.name)).toEqual([
      "get_build",
      "search_nodes",
      "evaluate_nodes",
      "optimise",
      "get_rules",
      "get_skill_rules",
      "get_guide",
      "rank_skills",
      "list_builds",
      "open_build",
      "create_build",
      "copy_build",
      "apply_proposal",
      "update_build",
      "get_uniques",
      "set_unique",
      "best_build",
      "check_item",
      "compare_guide",
    ]);
    for (const tool of list) {
      expect(tool.description.length).toBeGreaterThan(80);
      expect(tool.inputSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expectValidSchema(tool.inputSchema);
    }
  });

  it("give plain JSON that survives a round trip", async () => {
    const tools = createTools(
      fakeDeps({ evaluate: async () => ({ ...fakeDeps().stats(), TotalDPS: 5 }) as never }),
    );
    for (const name of ["get_build", "search_nodes", "evaluate_nodes", "get_rules", "get_skill_rules"]) {
      const answer = await tools.callTool(name, INPUTS[name]);
      expect(answer.ok).toBe(true);
      expect(JSON.parse(JSON.stringify(answer))).toEqual(answer);
    }
  });

  it("never throw, even when everything they read throws", async () => {
    const boom = () => {
      throw new Error("Modules/Calcs.lua:1: boom\nstack traceback:\n\t[C]: in ?");
    };
    const deps: ToolDeps = {
      ...fakeDeps({ evaluate: async () => null }),
      graph: boom,
      build: boom,
      points: boom,
      stats: boom,
      engineOn: boom,
      search: boom,
      describe: boom,
      evaluator: boom,
      optimiseAvailable: boom,
      mainSkill: boom,
      rules: boom,
      skillRules: boom,
    };
    const tools = createTools(deps);
    for (const [name, input] of Object.entries(INPUTS)) {
      const answer = await tools.callTool(name, input);
      expect(answer.ok).toBe(false);
      if (!answer.ok) expect(answer.error).not.toMatch(/lua|traceback/i);
    }
  });

  it("answer wrong input with a sentence and never reach the engine", async () => {
    const tools = createTools(fakeDeps({ evaluate: async () => null, sleep: async () => {} }));
    for (const name of Object.keys(INPUTS)) {
      for (const bad of [null as unknown, 42, "x", [1], { nonsense: true }]) {
        const answer = await tools.callTool(name, bad);
        if ((name === "get_build" || name === "get_rules" || name === "get_guide") && bad === null) continue;
        expect(answer.ok).toBe(false);
      }
    }
  });
});
