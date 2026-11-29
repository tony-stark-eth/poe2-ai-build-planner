// The Model Context Protocol on top of the tool interface: one JSON-RPC message in, one answer out. No transport here;
// the desktop shell carries the messages (see `mcp-host.ts`). The server adds no numbers and no logic of its own.
//
// Revision implemented: 2025-11-25 (also 2025-06-18 and 2025-03-26 when a client asks for them). Stateless: no
// sessions, no resources, no prompts, no server-to-client requests, no progress.

import { APP_VERSION } from "../version";
import type { Tools } from "./index";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

export const MCP_SERVER_NAME = "poe2-planner";

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

type Id = string | number | null;

export interface RpcError {
  jsonrpc: "2.0";
  id: Id;
  error: { code: number; message: string };
}

const fail = (id: Id, code: number, message: string): RpcError => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

/** The answer for a body that is not JSON. The page uses it, since the shell passes the text on unparsed. */
export const parseError = (): RpcError => fail(null, PARSE_ERROR, "The message is not valid JSON.");

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The answer to one parsed message, or null for a notification (and for a response, which a client has no reason to send). */
export async function handleMcpMessage(message: unknown, tools: Tools): Promise<unknown | null> {
  if (Array.isArray(message))
    return fail(null, INVALID_REQUEST, "Batches are not supported. Send one message at a time.");
  if (!isObject(message) || message.jsonrpc !== "2.0") {
    return fail(null, INVALID_REQUEST, "The message is not a JSON-RPC 2.0 message.");
  }
  const hasId = "id" in message;
  const rawId = message.id;
  if (hasId && typeof rawId !== "string" && typeof rawId !== "number") {
    return fail(null, INVALID_REQUEST, "The id of a request must be a string or a number.");
  }
  if (typeof message.method !== "string") {
    // A response from the client: nothing to answer.
    if (hasId && ("result" in message || "error" in message)) return null;
    return fail(hasId ? (rawId as Id) : null, INVALID_REQUEST, "The message has no method.");
  }
  if (!hasId) return null;
  const id = rawId as Id;
  const params = isObject(message.params) ? message.params : {};
  const reply = (result: unknown) => ({ jsonrpc: "2.0" as const, id, result });

  switch (message.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const version = SUPPORTED_VERSIONS.find((v) => v === asked) ?? SUPPORTED_VERSIONS[0];
      return reply({
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_SERVER_NAME, version: APP_VERSION },
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: tools.listTools() });
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string") return fail(id, INVALID_PARAMS, "tools/call needs the name of a tool.");
      if (!tools.listTools().some((t) => t.name === name)) {
        return fail(id, INVALID_PARAMS, `There is no tool called "${name}".`);
      }
      const answer = await tools.callTool(name, params.arguments);
      if (!answer.ok) return reply({ content: [{ type: "text", text: answer.error }], isError: true });
      const content = [{ type: "text", text: JSON.stringify(answer.result) }];
      const r = answer.result;
      return reply(isObject(r) ? { content, structuredContent: r } : { content });
    }
    default:
      return fail(id, METHOD_NOT_FOUND, `The method "${message.method}" is not supported.`);
  }
}
