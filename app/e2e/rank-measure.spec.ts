import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, ready } from "./support";

// The tools of the AI assistant interface on the real tree and the real engine, asked the way the desktop shell asks:
// request bodies pushed into the page, answers read from what the page replies. Needs the network, like the other @live tests.
const here = dirname(fileURLToPath(import.meta.url));
const xml = readFileSync(resolve(here, "../engine/reference/druid-oracle.xml"), "utf8");
const code = deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

/** What a tool answers: JSON, looked into without a schema. */
type Json = ReturnType<typeof JSON.parse>;

interface Answer {
  result?: { isError?: boolean; content: { text: string }[]; structuredContent?: Json };
  error?: unknown;
}

let nextId = 100;

/** Pushes one JSON-RPC request into the page as the shell would and waits for the reply recorded for it. */
async function ask(page: Page, method: string, params: unknown): Promise<Answer> {
  const id = nextId++;
  await page.evaluate(
    ([shellId, m, p]) =>
      (window as unknown as { __mcpFire: (r: unknown) => void }).__mcpFire({
        id: shellId,
        body: JSON.stringify({ jsonrpc: "2.0", id: shellId, method: m, params: p }),
      }),
    [id, method, params] as const,
  );
  const handle = await page.waitForFunction(
    (shellId) =>
      (window as unknown as { __mcpReplies: [number, string | null][] }).__mcpReplies.find(
        (r) => r[0] === shellId,
      )?.[1] ?? null,
    id,
    { timeout: 120_000 },
  );
  return JSON.parse((await handle.jsonValue()) ?? "") as Answer;
}

const callTool = async (page: Page, name: string, args: unknown) => {
  const answer = await ask(page, "tools/call", { name, arguments: args });
  expect(answer.result, JSON.stringify(answer)).toBeDefined();
  return answer.result as NonNullable<Answer["result"]>;
};

/** Opens the page with a stand-in for the desktop shell that records the replies. */
async function openWithShell(page: Page) {
  await page.addInitScript(() => {
    const replies: [number, string | null][] = [];
    let fire: (r: { id: number; body: string }) => void = () => undefined;
    const w = window as unknown as Record<string, unknown>;
    w.__mcpReplies = replies;
    w.__mcpFire = (r: { id: number; body: string }) => fire(r);
    w.__plannerMcp = {
      status: async () => ({ available: true, enabled: true, running: true, port: 1, token: "", binary: "" }),
      setEnabled: async () => ({}),
      reply: async (id: number, body: string | null) => {
        replies.push([id, body]);
      },
      onRequest: async (h: typeof fire) => {
        fire = h;
        return () => undefined;
      },
    };
  });
  await page.goto("/");
  await ready(page);
}

async function importReference(page: Page) {
  await openWithShell(page);
  await (await action(page, "import-open")).click();
  await page.getByTestId("import-code").fill(code);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
}

// One-off measurement of a full ranking (every usable skill, one class and level) in the browser build. Runs only with
// RANK_MEASURE=1; the regular live spec ranks four skills. Writes the answer to E2E_OUT/rank-full.json.
test.describe("a full skill ranking", () => {
  test.skip(!process.env.RANK_MEASURE, "RANK_MEASURE is not set");
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Witch at level 100", { tag: "@live" }, async ({ page }) => {
    test.setTimeout(45 * 60_000);
    await importReference(page);
    const allocatedBefore = await allocatedIds(page);
    const dps = (await page.getByTestId("stat-TotalDPS-value").textContent()) ?? "";
    const cores = await page.evaluate(() => navigator.hardwareConcurrency);
    const t0 = Date.now();
    let answer: Json = null;
    const progress: string[] = [];
    for (let calls = 1; calls <= 40; calls++) {
      const r = await callTool(page, "rank_skills", { className: "Witch", level: 100, top: 60 });
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      answer = r.structuredContent as Json;
      progress.push(
        `${((Date.now() - t0) / 1000).toFixed(0)}s ${answer.status} ${answer.done ?? ""}/${answer.total ?? ""}`,
      );
      if (answer.status === "ready") break;
    }
    const seconds = (Date.now() - t0) / 1000;
    const workers = page.workers().length;
    const thirty = await callTool(page, "rank_skills", { className: "Witch", level: 100 });
    const size = JSON.stringify(thirty.structuredContent).length;
    console.log(
      `full ranking: ${seconds.toFixed(0)} s, ${workers} engine workers, ${cores} cores, ${answer.total} skills ranked, answer of 30 rows ${size} characters, 60 rows ${JSON.stringify(answer).length}\nprogress: ${progress.join(" | ")}`,
    );
    const out = process.env.E2E_OUT;
    if (out)
      writeFileSync(
        join(out, "rank-full.json"),
        JSON.stringify({ seconds, workers, cores, size, answer }, null, 1),
      );
    expect(answer.status).toBe("ready");
    expect(size).toBeLessThan(8000);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
  });
});
