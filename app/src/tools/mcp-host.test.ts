import { describe, expect, it } from "vitest";
import { fakeDeps } from "./fakes";
import { createTools } from "./index";
import {
  answerBody,
  claudeCodeCommand,
  claudeDesktopSettings,
  createMcpQueue,
  mcpShell,
  startMcpHost,
} from "./mcp-host";
import { onNudge } from "./waiting";

const tools = createTools(fakeDeps());

describe("answerBody", () => {
  it("answers a request with the text of the answer", async () => {
    const text = await answerBody('{"jsonrpc":"2.0","id":3,"method":"ping"}', tools);
    expect(JSON.parse(text ?? "")).toEqual({ jsonrpc: "2.0", id: 3, result: {} });
  });
  it("answers nothing to a notification", async () => {
    expect(await answerBody('{"jsonrpc":"2.0","method":"notifications/initialized"}', tools)).toBeNull();
  });
  it("answers text that is not JSON with the parse error", async () => {
    expect(JSON.parse((await answerBody("{nope", tools)) ?? "").error.code).toBe(-32700);
  });
});

describe("the queue", () => {
  it("answers one request at a time, in arrival order", async () => {
    const log: string[] = [];
    const gates = new Map<string, () => void>();
    const answer = (body: string) =>
      new Promise<string | null>((resolve) => {
        log.push(`start ${body}`);
        gates.set(body, () => resolve(`answer ${body}`));
      });
    const queue = createMcpQueue(answer, async (id, body) => {
      log.push(`reply ${id} ${body}`);
    });
    queue.push({ id: 1, body: "a" });
    queue.push({ id: 2, body: "b" });
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual(["start a"]);
    gates.get("a")?.();
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual(["start a", "reply 1 answer a", "start b"]);
    gates.get("b")?.();
    await new Promise((r) => setTimeout(r, 5));
    expect(log.at(-1)).toBe("reply 2 answer b");
  });
  it("keeps going after a failure and passes null on", async () => {
    const replies: [number, string | null][] = [];
    const queue = createMcpQueue(
      async (body) => {
        if (body === "bad") throw new Error("x");
        return body === "note" ? null : body;
      },
      async (id, body) => {
        replies.push([id, body]);
      },
    );
    queue.push({ id: 1, body: "bad" });
    queue.push({ id: 2, body: "note" });
    queue.push({ id: 3, body: "ok" });
    await new Promise((r) => setTimeout(r, 5));
    expect(replies).toEqual([
      [2, null],
      [3, "ok"],
    ]);
  });
});

describe("the queue's deadline", () => {
  it("does not run a request whose time passed while another one ran, and runs one still in time", async () => {
    let clock = 0;
    const started: string[] = [];
    const replied: number[] = [];
    let release: () => void = () => undefined;
    const answer = (body: string) => {
      started.push(body);
      return body === "slow"
        ? new Promise<string>((resolve) => {
            release = () => resolve("done");
          })
        : Promise.resolve(body);
    };
    const queue = createMcpQueue(
      answer,
      async (id) => {
        replied.push(id);
      },
      () => clock,
    );
    queue.push({ id: 1, body: "slow" });
    queue.push({ id: 2, body: "late", timeout_ms: 100 });
    queue.push({ id: 3, body: "in-time", timeout_ms: 1000 });
    queue.push({ id: 4, body: "no-limit" });
    await new Promise((r) => setTimeout(r, 5));
    clock = 500;
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(started).toEqual(["slow", "in-time", "no-limit"]);
    expect(replied).toEqual([1, 3, 4]);
  });
});

describe("outside the desktop app", () => {
  it("there is no shell and the host does nothing", async () => {
    expect(await mcpShell()).toBeNull();
    expect(await startMcpHost(tools)).toBe(false);
  });
});

describe("the texts to copy", () => {
  it("the Claude Code command carries the address and the token", () => {
    expect(claudeCodeCommand({ port: 47821, token: "abc" })).toBe(
      'claude mcp add --transport http poe2-planner http://127.0.0.1:47821/mcp --header "Authorization: Bearer abc"',
    );
  });
  it("the Claude Desktop settings start the program with --mcp-stdio", () => {
    expect(JSON.parse(claudeDesktopSettings({ binary: "/opt/poe2-planner" }))).toEqual({
      mcpServers: { "poe2-planner": { command: "/opt/poe2-planner", args: ["--mcp-stdio"] } },
    });
  });
});

describe("a tool that waits for a long run", () => {
  it("is nudged when another request arrives, until it stops listening", () => {
    let woken = 0;
    const stop = onNudge(() => {
      woken += 1;
    });
    const queue = createMcpQueue(
      async (body) => body,
      async () => undefined,
    );
    queue.push({ id: 1, body: "a" });
    expect(woken).toBe(1);
    stop();
    queue.push({ id: 2, body: "b" });
    expect(woken).toBe(1);
  });
});
