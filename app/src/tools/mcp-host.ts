// The page's side of the AI assistant server of the desktop app. The shell (Rust) passes the text of each request on;
// this module answers it with `handleMcpMessage`, one request at a time, since the tools share the screen.
//
// In a plain browser, and on a phone, nothing happens.

import { inTauri } from "../ui/ExternalLink";
import type { Tools } from "./index";
import { handleMcpMessage, MCP_SERVER_NAME, parseError } from "./mcp";
import { nudgeWaiting } from "./waiting";

export interface McpStatus {
  available: boolean;
  enabled: boolean;
  running: boolean;
  port: number;
  /** Empty unless the server runs. */
  token: string;
  /** Path of the running program, for the settings of a client that starts programs. */
  binary: string;
}

export interface McpRequest {
  id: number;
  body: string;
  /** Milliseconds from receiving it; after that the caller has given up. Absent: no limit. */
  timeout_ms?: number;
}

/** What the page needs from the shell. The e2e tests put a fake on `window.__plannerMcp`. */
export interface McpShell {
  status(): Promise<McpStatus>;
  setEnabled(enabled: boolean): Promise<McpStatus>;
  /** `body` is null for a notification. */
  reply(id: number, body: string | null): Promise<void>;
  /** Calls `handler` for every request; resolves to a function that stops it. */
  onRequest(handler: (request: McpRequest) => void): Promise<() => void>;
}

async function tauriShell(): Promise<McpShell> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  return {
    status: () => invoke<McpStatus>("mcp_status"),
    setEnabled: (enabled) => invoke<McpStatus>("mcp_set_enabled", { enabled }),
    reply: (id, body) => invoke<void>("mcp_reply", { id, body }),
    onRequest: async (handler) => listen<McpRequest>("mcp-request", (e) => handler(e.payload)),
  };
}

let shell: Promise<McpShell | null> | undefined;

/** The shell, or null in a plain browser. */
export function mcpShell(): Promise<McpShell | null> {
  shell ??= (async () => {
    const fake =
      typeof window === "undefined"
        ? undefined
        : (window as unknown as { __plannerMcp?: McpShell }).__plannerMcp;
    if (fake) return fake;
    return inTauri() ? tauriShell() : null;
  })();
  return shell;
}

/** The text of one answer for the text of one request; null for a notification. */
export async function answerBody(body: string, tools: Tools): Promise<string | null> {
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return JSON.stringify(parseError());
  }
  try {
    const answer = await handleMcpMessage(message, tools);
    return answer === null ? null : JSON.stringify(answer);
  } catch {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: "The planner could not answer." },
    });
  }
}

/** Requests answered one at a time, in the order they came. */
export function createMcpQueue(
  answer: (body: string) => Promise<string | null>,
  reply: McpShell["reply"],
  now: () => number = Date.now,
) {
  let tail: Promise<void> = Promise.resolve();
  return {
    push(request: McpRequest): void {
      // a tool that waits for a long run answers its progress now, so that this request is not held until its client gives up
      nudgeWaiting();
      // the shell answered its caller with a timeout at the deadline: a request that waits past it is not run, or a
      // writing tool would change a build long after the caller was told it failed
      const deadline = typeof request.timeout_ms === "number" ? now() + request.timeout_ms : null;
      tail = tail
        .then(() =>
          deadline !== null && now() >= deadline
            ? undefined
            : answer(request.body).then((b) => reply(request.id, b)),
        )
        .catch(() => undefined);
    },
  };
}

/**
 * Starts answering requests when the app has the server; returns whether it did. The listener is in place before the
 * status is asked: the shell holds requests back until the status was asked once, so none is lost while the page loads.
 */
export async function startMcpHost(tools: Tools): Promise<boolean> {
  const shell = await mcpShell();
  if (!shell) return false;
  try {
    const queue = createMcpQueue((body) => answerBody(body, tools), shell.reply);
    const stop = await shell.onRequest((request) => queue.push(request));
    if ((await shell.status()).available) return true;
    stop();
    return false;
  } catch {
    return false;
  }
}

/** The command that adds the planner to Claude Code. */
export const claudeCodeCommand = (status: Pick<McpStatus, "port" | "token">): string =>
  `claude mcp add --transport http ${MCP_SERVER_NAME} http://127.0.0.1:${status.port}/mcp --header "Authorization: Bearer ${status.token}"`;

/** The settings that add the planner to Claude Desktop, which starts the program itself. */
export const claudeDesktopSettings = (status: Pick<McpStatus, "binary">): string =>
  JSON.stringify(
    { mcpServers: { [MCP_SERVER_NAME]: { command: status.binary, args: ["--mcp-stdio"] } } },
    null,
    2,
  );
