import { randomBytes, timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ready } from "./support";

// The acceptance bridge: the real app (real engine, real tree export) in headless Chromium, its tools reachable over the
// Model Context Protocol on port 47830 so that a real assistant can be asked something against it. Not a test: it runs
// only with BRIDGE=1 (`app/build.sh assistant-bridge`), writes into $E2E_OUT and serves until `$E2E_OUT/stop` appears
// or BRIDGE_MINUTES (default 30) have passed. The server binds inside the container; the build script publishes the
// port on 127.0.0.1 of the host only. Needs the network, like the @live specs.
//
// Files in $E2E_OUT: client.json (MCP client config with the token; never print it), requests.log (one line per
// request, no token, no answers), ready, and at the end the screenshots main.png and builds.png.
const out = process.env.E2E_OUT;
const PORT = 47830;
const MAX_BODY = 1024 * 1024; // as the Rust server
const minutes = Number(process.env.BRIDGE_MINUTES ?? "30");

test.skip(process.env.BRIDGE !== "1", "the bridge runs only with BRIDGE=1");

test.describe("assistant bridge", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("serves the planner's tools over MCP", async ({ page }) => {
    expect(out, "E2E_OUT must be set").toBeTruthy();
    const dir = out as string;
    mkdirSync(dir, { recursive: true });
    test.setTimeout((minutes + 5) * 60_000);

    // A stand-in for the desktop shell: requests are fired into the page, the replies come back here.
    const pending = new Map<number, (body: string | null) => void>();
    await page.exposeFunction("__bridgeReply", (id: number, body: string | null) => {
      pending.get(id)?.(body);
      pending.delete(id);
    });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      let fire: ((r: { id: number; body: string }) => void) | null = null;
      w.__bridgeFire = (r: { id: number; body: string }) => fire?.(r);
      w.__bridgeHooked = () => fire !== null;
      w.__plannerMcp = {
        status: async () => ({
          available: true,
          enabled: true,
          running: true,
          port: 1,
          token: "",
          binary: "",
        }),
        setEnabled: async () => ({}),
        reply: async (id: number, body: string | null) =>
          (w.__bridgeReply as (i: number, b: string | null) => Promise<void>)(id, body),
        onRequest: async (h: typeof fire) => {
          fire = h;
          return () => undefined;
        },
      };
    });
    await page.goto("/");
    await ready(page);
    await page.waitForFunction(() =>
      (window as unknown as { __bridgeHooked: () => boolean }).__bridgeHooked(),
    );

    let nextId = 1;
    const askPage = (body: string): Promise<string | null> => {
      const id = nextId++;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        void page.evaluate(
          ([i, b]) =>
            (window as unknown as { __bridgeFire: (r: unknown) => void }).__bridgeFire({ id: i, body: b }),
          [id, body] as const,
        );
      });
    };

    // Wait until the engine answers: get_build is a cheap tool that needs the pool.
    await expect
      .poll(
        async () => {
          const text = await askPage(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 0,
              method: "tools/call",
              params: { name: "get_build", arguments: {} },
            }),
          );
          return text !== null && JSON.parse(text).result?.isError !== true;
        },
        { timeout: 180_000, intervals: [2_000] },
      )
      .toBe(true);

    // The token: random per start, only in client.json (mode 0600) and in memory.
    const token = randomBytes(24).toString("hex");
    const given = Buffer.from(`Bearer ${token}`);
    const log = join(dir, "requests.log");
    const note = (what: string, ms: number, size: number, ok: boolean) =>
      appendFileSync(
        log,
        `${new Date().toISOString()} | ${what} | ${ms} ms | ${size} chars | ${ok ? "ok" : "error"}\n`,
      );

    const refuse = (res: ServerResponse, status: number) => {
      res.writeHead(status).end();
    };
    const handle = async (req: IncomingMessage, res: ServerResponse) => {
      if ((req.url ?? "").split("?")[0] !== "/mcp") return refuse(res, 404);
      if (req.method !== "POST") return refuse(res, 405);
      const auth = Buffer.from(req.headers.authorization ?? "");
      if (auth.length !== given.length || !timingSafeEqual(auth, given)) return refuse(res, 401);
      if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return refuse(res, 413);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BODY) return refuse(res, 413);
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      let what = "unparsable";
      try {
        const m = JSON.parse(body) as { method?: string; params?: { name?: string } };
        what = m.method === "tools/call" ? (m.params?.name ?? "tools/call") : (m.method ?? "unknown");
      } catch {
        // answered by the page as a parse error
      }
      const t0 = Date.now();
      const answer = await askPage(body);
      let ok = true;
      if (answer !== null) {
        try {
          const a = JSON.parse(answer) as { error?: unknown; result?: { isError?: boolean } };
          ok = a.error === undefined && a.result?.isError !== true;
        } catch {
          ok = false;
        }
      }
      note(what, Date.now() - t0, answer?.length ?? 0, ok);
      if (answer === null) return refuse(res, 202);
      res.writeHead(200, { "content-type": "application/json" }).end(answer);
    };
    const server = createServer((req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) refuse(res, 500);
      });
    });
    await new Promise<void>((r) => server.listen(PORT, "0.0.0.0", r));

    writeFileSync(
      join(dir, "client.json"),
      JSON.stringify({
        mcpServers: {
          "poe2-planner": {
            type: "http",
            url: `http://127.0.0.1:${PORT}/mcp`,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      }),
      { mode: 0o600 },
    );
    writeFileSync(join(dir, "ready"), `${new Date().toISOString()}\n`);

    const deadline = Date.now() + minutes * 60_000;
    while (Date.now() < deadline && !existsSync(join(dir, "stop"))) await page.waitForTimeout(1_000);

    await shots(page, dir);
    await new Promise<void>((r) => {
      server.close(() => r());
      server.closeAllConnections();
    });
  });
});

/** The main view and the builds list as they stand at the end. */
async function shots(page: Page, dir: string): Promise<void> {
  await page.screenshot({ path: join(dir, "main.png") });
  const open = page.getByTestId("builds-open");
  if (await open.isVisible()) {
    await open.click();
    await page
      .getByTestId("builds-dialog")
      .waitFor({ state: "visible", timeout: 10_000 })
      .catch(() => undefined);
    await page.screenshot({ path: join(dir, "builds.png") });
  }
}
