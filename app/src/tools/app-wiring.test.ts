import { describe, expect, it } from "vitest";
import { tools } from "../engine/app-tools";

describe("the tools wired to the app", () => {
  it("list the nineteen tools", () => {
    expect(tools.listTools().map((t) => t.name)).toEqual([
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
  });

  it("answer with a sentence while no tree is loaded", async () => {
    for (const [name, input] of [
      ["get_build", {}],
      ["search_nodes", { query: "a" }],
      ["evaluate_nodes", { add: [1] }],
      ["optimise", { goal: "damage" }],
    ] as const) {
      expect(await tools.callTool(name, input)).toEqual({
        ok: false,
        error: "The passive tree is not loaded yet.",
      });
    }
  });
});
