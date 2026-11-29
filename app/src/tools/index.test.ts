import { describe, expect, it } from "vitest";
import { createTools } from "./index";
import { type Tool, type ToolDeps, ToolError } from "./types";

const deps = {} as ToolDeps;

const echo: Tool = {
  name: "echo",
  description: "Gives back the text.",
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string", minLength: 1 },
      times: { type: "integer", minimum: 1, maximum: 3 },
      kind: { type: "string", enum: ["a", "b"] },
      ids: { type: "array", items: { type: "integer" }, minItems: 1, maxItems: 2 },
    },
    required: ["text"],
    additionalProperties: false,
  },
  async run(input) {
    if (input.text === "boom")
      throw new Error(
        "src/Modules/Calcs.lua:123: attempt to index a nil value\nstack traceback:\n\t[C]: in ?",
      );
    if (input.text === "plain") throw new ToolError("No build is loaded.");
    if (input.text === "late") throw new Error("The build changed");
    return { text: input.text as string };
  },
};

const tools = createTools(deps, () => [echo]);

describe("callTool", () => {
  it("runs a tool with valid input", async () => {
    expect(await tools.callTool("echo", { text: "hi" })).toEqual({ ok: true, result: { text: "hi" } });
  });

  it("names an unknown tool", async () => {
    expect(await tools.callTool("nope", {})).toEqual({ ok: false, error: 'There is no tool called "nope".' });
  });

  it.each([
    [{}, 'The field "text" is missing.'],
    [{ text: 3 }, 'The field "text" must be a string, not a number.'],
    [{ text: "" }, 'The field "text" must not be empty.'],
    [{ text: "x", times: 0 }, 'The field "times" must be at least 1.'],
    [{ text: "x", times: 4 }, 'The field "times" must be at most 3.'],
    [{ text: "x", times: 1.5 }, 'The field "times" must be a whole number.'],
    [{ text: "x", kind: "c" }, 'The field "kind" must be one of "a", "b".'],
    [{ text: "x", ids: [] }, 'The field "ids" must hold at least 1 entry.'],
    [{ text: "x", ids: [1, 2, 3] }, 'The field "ids" must hold at most 2 entries.'],
    [{ text: "x", ids: ["1"] }, 'An entry of the field "ids" must be a number, not a string.'],
    [{ text: "x", extra: 1 }, 'The field "extra" is not known to this tool.'],
    ["text", "The input must be an object, not a string."],
    [[], "The input must be an object, not a list."],
  ])("rejects wrong input %j", async (input, error) => {
    const answer = await tools.callTool("echo", input);
    expect(answer.ok).toBe(false);
    expect(answer.ok === false && answer.error).toBe(error);
  });

  it("takes missing input as an empty object", async () => {
    const free = createTools(deps, () => [{ ...echo, inputSchema: { type: "object" }, run: async () => 1 }]);
    expect(await free.callTool("echo", undefined)).toEqual({ ok: true, result: 1 });
    expect(await free.callTool("echo", null)).toEqual({ ok: true, result: 1 });
  });

  it("turns Lua text into a plain sentence and keeps a tool's own sentence", async () => {
    const lua = await tools.callTool("echo", { text: "boom" });
    expect(lua).toEqual({ ok: false, error: "The tool could not finish. Try again." });
    expect(await tools.callTool("echo", { text: "plain" })).toEqual({
      ok: false,
      error: "No build is loaded.",
    });
    expect(await tools.callTool("echo", { text: "late" })).toEqual({
      ok: false,
      error: "The build changed.",
    });
  });

  it("never throws, whatever is thrown", async () => {
    const odd = createTools(deps, () => [
      {
        ...echo,
        run: async () => {
          throw undefined;
        },
      },
      {
        ...echo,
        name: "sync",
        run: () => {
          throw { weird: true };
        },
      },
    ]);
    for (const name of ["echo", "sync"]) {
      const answer = await odd.callTool(name, { text: "x" });
      expect(answer.ok).toBe(false);
    }
  });
});

describe("listTools", () => {
  it("lists name, description and a schema with the dialect", () => {
    const [info] = tools.listTools();
    expect(info?.name).toBe("echo");
    expect(info?.description).not.toBe("");
    expect(info?.inputSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });
});
