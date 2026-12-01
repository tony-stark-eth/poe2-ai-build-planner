import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ready } from "./support";

// Unique items on the real engine: `get_uniques` measures the unique items for a made build, and `set_unique` puts one on, after
// which the numbers of the build are exactly the numbers the row announced; taking it off brings the numbers back. Needs the
// network, like the other @live specs. The tools are asked the way the desktop shell asks (see mcp.spec.ts). The spec names no
// item: it takes the first row of a verdict. The findings (which may name items) go to $E2E_OUT/uniques.json, never into the
// repository.
type Json = ReturnType<typeof JSON.parse>;
let nextId = 100;

async function ask(page: Page, method: string, params: unknown): Promise<Json> {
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
    { timeout: 240_000 },
  );
  return JSON.parse((await handle.jsonValue()) ?? "");
}

async function callTool(page: Page, name: string, args: unknown): Promise<Json> {
  const a = await ask(page, "tools/call", { name, arguments: args });
  if (!a.result) throw new Error(JSON.stringify(a));
  if (a.result.isError) throw new Error(`${name}: ${a.result.content[0]?.text}`);
  return a.result.structuredContent;
}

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

/** The engine is idle: numbers shown, nothing is being chosen, and the build is fitted to its tree. */
async function settled(page: Page) {
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

test.use({ viewport: { width: 1280, height: 800 } });

test("the unique items of a made build are measured, wearing one gives the announced numbers and taking it off the old ones @live", async ({
  page,
}) => {
  test.setTimeout(45 * 60_000);
  const log: Record<string, unknown> = {};
  const seconds: Record<string, number> = {};
  const since = (t: number) => Math.round((Date.now() - t) / 100) / 10;
  const dump = () => {
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "uniques.json"), JSON.stringify({ ...log, seconds }, null, 2));
  };
  await openWithShell(page);

  let t0 = Date.now();
  await callTool(page, "create_build", {
    className: "Witch",
    ascendancy: "Infernalist",
    level: 90,
    skill: "Fireball",
    gearTier: "typical",
  });
  await settled(page);
  seconds.newBuild = since(t0);
  const before = await callTool(page, "get_build", {});

  // the job, asked for its progress every second so that the time of each phase is known (the wait of the tool itself, 45
  // seconds, is held by the unit tests); the first call starts it
  t0 = Date.now();
  let found: Json = null;
  const progress: string[] = [];
  for (let call = 0; call < 3000; call++) {
    found = await callTool(page, "get_uniques", { all: true, wait: false });
    const line = `${found.status} ${found.phase ?? ""} ${found.done ?? ""}/${found.total ?? ""}`;
    if (progress.length === 0 || !progress[progress.length - 1]?.endsWith(line))
      progress.push(`${since(t0)}s ${line}`);
    if (found.status === "ready") break;
    expect(["running"], JSON.stringify(found)).toContain(found.status);
    await page.waitForTimeout(1000);
  }
  const fitting = progress.find((p) => p.includes("running fitting"));
  seconds.measuringAndEstimate = fitting ? Number.parseFloat(fitting) : -1;
  seconds.getUniques = since(t0);
  seconds.fits = Math.round((seconds.getUniques - seconds.measuringAndEstimate) * 10) / 10;
  log.progress = progress;
  log.findings = found;
  dump();
  expect(found.status, JSON.stringify(found)).toBe("ready");
  expect(found.candidates).toBeGreaterThan(0);
  expect(found.measured, "at least one row was measured by a fit").toBeGreaterThanOrEqual(1);
  const measured = (found.rows as Json[]).filter((r) => r.numbers !== undefined && r.error === undefined);
  expect(measured.length, "rows with a fit").toBeGreaterThanOrEqual(1);
  const row = measured.find((r) => r.verdict === "better") ?? measured[0];
  log.chosen = row;
  // nothing was written by the job: the build is as it was
  const idle = await callTool(page, "get_build", {});
  expect(idle.numbers).toEqual(before.numbers);

  // an answer from the cache is at once
  t0 = Date.now();
  const again = await callTool(page, "get_uniques", {});
  seconds.cached = since(t0);
  expect(again.status).toBe("ready");
  expect(again.measured).toBe(found.measured);

  // wearing it gives exactly the announced numbers
  t0 = Date.now();
  const worn = await callTool(page, "set_unique", { slot: row.slot, name: row.name });
  seconds.setUnique = since(t0);
  await settled(page);
  const after = await callTool(page, "get_build", {});
  log.after = after.numbers;
  log.worn = worn.wears;
  dump();
  expect(worn.changed.length).toBe(1);
  expect(after.numbers.damage, "damage after wearing it").toBe(row.numbers.damage);
  expect(after.numbers.Life, "life after wearing it").toBe(row.numbers.life);
  expect(after.numbers.TotalEHP, "total effective hit points after wearing it").toBe(row.numbers.totalEhp);
  expect(worn.numbers.damage).toBe(row.numbers.damage);
  expect(after.numbers.damage).not.toBe(before.numbers.damage);

  // the screen shows it too
  await expect(page.getByTestId("stat-TotalDPS-value")).not.toHaveText("");

  // taking it off brings the numbers back
  const off = await callTool(page, "set_unique", { slot: row.slot, name: null });
  await settled(page);
  const back = await callTool(page, "get_build", {});
  log.back = back.numbers;
  dump();
  expect(off.changed.length).toBe(1);
  expect(back.numbers).toEqual(before.numbers);

  // the findings are kept for the build: after a restart of the page they come from the store, without a new measurement
  await page.reload();
  await ready(page);
  await settled(page);
  t0 = Date.now();
  const restored = await callTool(page, "get_uniques", { all: true });
  seconds.afterReload = since(t0);
  dump();
  expect(restored.status, JSON.stringify(restored)).toBe("ready");
  expect(restored.rows).toEqual(found.rows);
  expect(seconds.afterReload, "from the store").toBeLessThan(15);
});
