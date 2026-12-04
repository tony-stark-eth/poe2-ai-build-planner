import { describe, expect, it } from "vitest";
import { APP_VERSION } from "../version";
import { fakeDeps } from "./fakes";
import { createTools } from "./index";
import { handleMcpMessage, parseError } from "./mcp";

interface Rpc {
  id: unknown;
  result: {
    protocolVersion: string;
    capabilities: unknown;
    serverInfo: unknown;
    tools: { name: string }[];
    content: { type: string; text: string }[];
    isError?: boolean;
    structuredContent?: unknown;
  };
  error: { code: number };
}

const tools = () => createTools(fakeDeps());
const call = (message: unknown) => handleMcpMessage(message, tools());
const req = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });

describe("initialize", () => {
  it("answers with the version the client asks for when supported", async () => {
    const r = (await call(req("initialize", { protocolVersion: "2025-06-18" }))) as Rpc;
    expect(r.id).toBe(1);
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(r.result.serverInfo).toEqual({ name: "poe2-planner", version: APP_VERSION });
  });
  it("answers with the newest version otherwise", async () => {
    for (const params of [{ protocolVersion: "1999-01-01" }, {}, undefined]) {
      const r = (await call(req("initialize", params))) as Rpc;
      expect(r.result.protocolVersion).toBe("2025-11-25");
    }
  });
});

describe("the small methods", () => {
  it("ping answers with an empty result, keeping a string id", async () => {
    expect(await call(req("ping", undefined, "abc"))).toEqual({ jsonrpc: "2.0", id: "abc", result: {} });
  });
  it("notifications get no answer", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await call({ jsonrpc: "2.0", method: "notifications/whatever", params: {} })).toBeNull();
  });
  it("a response from the client gets no answer", async () => {
    expect(await call({ jsonrpc: "2.0", id: 4, result: {} })).toBeNull();
  });
  it("tools/list gives the nineteen tools", async () => {
    const r = (await call(req("tools/list"))) as Rpc;
    expect(r.result.tools.map((t) => t.name)).toEqual([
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
});

describe("tool annotations", () => {
  it("tools/list says which tools change something and that none destroys anything", async () => {
    const r = (await call(req("tools/list"))) as Rpc;
    const tools = r.result.tools as unknown as { name: string; annotations: Record<string, boolean> }[];
    const writes = [
      "open_build",
      "create_build",
      "copy_build",
      "apply_proposal",
      "update_build",
      "set_unique",
      "best_build",
    ];
    for (const t of tools) {
      expect(t.annotations.destructiveHint, t.name).toBe(false);
      expect(t.annotations.readOnlyHint, t.name).toBe(!writes.includes(t.name));
    }
  });
});

describe("tools/call", () => {
  it("puts the result in one text block and in structuredContent", async () => {
    const r = (await call(req("tools/call", { name: "get_build", arguments: {} }))) as Rpc;
    expect(r.result.isError).toBeUndefined();
    expect(r.result.content).toHaveLength(1);
    expect(r.result.content[0]?.type).toBe("text");
    expect(JSON.parse(r.result.content[0]?.text ?? "")).toEqual(r.result.structuredContent);
  });
  it("turns a failed tool into isError with the sentence", async () => {
    const r = (await call(req("tools/call", { name: "search_nodes", arguments: {} }))) as Rpc;
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0]?.type).toBe("text");
    expect(r.result.content[0]?.text.length).toBeGreaterThan(5);
    expect(r.result.structuredContent).toBeUndefined();
  });
  it("accepts a call without arguments", async () => {
    const r = (await call(req("tools/call", { name: "get_build" }))) as Rpc;
    expect(r.result.content).toBeDefined();
  });
  it("gives a text block only for a result that is not an object", async () => {
    const fake = {
      listTools: () => [{ name: "x", description: "", inputSchema: { type: "object" as const } }],
      callTool: async () => ({ ok: true as const, result: [1, 2] }),
    };
    const r = (await handleMcpMessage(req("tools/call", { name: "x" }), fake)) as Rpc;
    expect(r.result).toEqual({ content: [{ type: "text", text: "[1,2]" }] });
  });
  it("an unknown tool and a missing name are invalid params", async () => {
    expect(((await call(req("tools/call", { name: "nope" }))) as Rpc).error.code).toBe(-32602);
    expect(((await call(req("tools/call", {}))) as Rpc).error.code).toBe(-32602);
    expect(((await call(req("tools/call"))) as Rpc).error.code).toBe(-32602);
  });
});

describe("errors", () => {
  it("an unknown method is -32601", async () => {
    const r = (await call(req("resources/list"))) as Rpc;
    expect(r.error.code).toBe(-32601);
    expect(r.id).toBe(1);
  });
  it("malformed messages are -32600 with a null id", async () => {
    for (const bad of [null, 5, "x", {}, { jsonrpc: "1.0", id: 1, method: "ping" }, { jsonrpc: "2.0" }]) {
      const r = (await call(bad)) as Rpc;
      expect(r.error.code).toBe(-32600);
      expect(r.id).toBeNull();
    }
    expect(((await call({ jsonrpc: "2.0", id: {}, method: "ping" })) as Rpc).error.code).toBe(-32600);
  });
  it("a request without a method keeps its id", async () => {
    const r = (await call({ jsonrpc: "2.0", id: 9 })) as Rpc;
    expect(r.error.code).toBe(-32600);
    expect(r.id).toBe(9);
  });
  it("a batch is refused", async () => {
    const r = (await call([req("ping")])) as Rpc;
    expect(r.error.code).toBe(-32600);
  });
  it("parseError is -32700", () => {
    expect(parseError().error.code).toBe(-32700);
  });
});
