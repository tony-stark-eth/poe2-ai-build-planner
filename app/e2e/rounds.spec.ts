import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ready } from "./support";

// One build, one calculation, on the real engine: the build on screen of a made build is the guide's last step. Needs the
// network, like the other @live specs. The tools are asked the way the desktop shell asks (see mcp.spec.ts).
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

/** The engine is idle: numbers shown, nothing is being chosen, no proposal panel, and the build is fitted to its tree. */
async function settled(page: Page, panel = false) {
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 120_000 });
  if (!panel) await expect(page.getByTestId("optimise-panel")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

test.use({ viewport: { width: 1280, height: 800 } });

// Optimise in rounds, on the real engine: one run of the search gives the tree that three runs in a row gave before (all the
// ascendancy points of the level spent, no point in a tip that adds nothing). A fire spell for the Witch, Infernalist, level
// 70 (level 100 is too slow for a test). Needs the network, like the other @live specs.
test("one Optimise spends the ascendancy points, Apply lands on the checked numbers, a second run finds at most 1 % more @live", async ({
  page,
}) => {
  test.setTimeout(45 * 60_000);
  const log: Record<string, Json> = {};
  const seconds: Record<string, number> = {};
  const since = (t0: number) => Math.round((Date.now() - t0) / 100) / 10;
  await openWithShell(page);
  // the texts the player reads while the search runs
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __optimiseTexts: string[] }).__optimiseTexts = seen;
    const note = () => {
      const text = (document.querySelector('[data-testid="optimise-status"]')?.textContent ?? "").trim();
      if (text !== "" && seen[seen.length - 1] !== text) seen.push(text);
    };
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });

  const dump = () => {
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "rounds.json"), JSON.stringify({ ...log, seconds }, null, 2));
  };
  /** The Debug panel's lines for the last search: its rounds, each with what it tried, took and moved. */
  const searchLines = async (): Promise<string[]> => {
    const field = page.getByTestId("timings-text");
    if (!(await field.isVisible())) await page.getByTestId("debug-toggle").click();
    return (await field.inputValue()).split("\n").filter((l) => /^(search|verify|round \d)/.test(l));
  };

  /** The tool waits 45 seconds and then answers that the search is running; it goes on, and the next call has the proposal. */
  const optimiseUntilDone = async (): Promise<Json> => {
    for (let call = 0; call < 20; call++) {
      const answer = await callTool(page, "optimise", { goal: "damage" });
      if (answer.status !== "running") return answer;
      (log.runningAnswers as Json[]) ??= [];
      (log.runningAnswers as Json[]).push(answer.step);
    }
    throw new Error("The search did not end");
  };

  let t0 = Date.now();
  await callTool(page, "create_build", {
    className: "Witch",
    ascendancy: "Infernalist",
    level: 70,
    skill: "Fireball",
    gearTier: "typical",
  });
  await settled(page, true);
  seconds.newBuild = since(t0);

  t0 = Date.now();
  const first = await optimiseUntilDone();
  seconds.firstOptimise = since(t0);
  log.first = { gain: first.gainPercent, points: first.points, before: first.before, after: first.after };
  log.firstLines = await searchLines();
  // the texts of the panel, with the counts taken out: each kind once, in the order it first appeared
  const texts: string[] = await page.evaluate(() => {
    const seen = (window as unknown as { __optimiseTexts: string[] }).__optimiseTexts;
    return [...new Set(seen.map((t) => t.replace(/Best so far.*$/, "").replace(/[\d,]+/g, "N")))];
  });
  log.texts = texts;
  dump();
  expect(texts.some((t) => t.startsWith("Round N of up to N: Tried N tree"))).toBe(true);
  expect(texts.some((t) => t.startsWith("Round N of up to N: Checking the result"))).toBe(true);
  expect(first.points.ascendancy.most).toBeGreaterThanOrEqual(2);
  // no point is left unspent: free points go to the other figure when no node raises the goal's
  expect(first.points.ascendancy.after, "ascendancy points spent against what the level gives").toBe(
    first.points.ascendancy.most,
  );

  await callTool(page, "apply_proposal", {});
  await settled(page);
  // Apply lands on exactly the numbers that were checked for the proposal
  const applied = await callTool(page, "get_build", {});
  log.afterApply = applied.numbers;
  log.buildAfterApply = await page.evaluate(
    () => (window as unknown as { __planner?: { build(): unknown } }).__planner?.build() ?? null,
  );
  for (const k of Object.keys(applied.numbers))
    expect(applied.numbers[k], `${k}: proposal against Apply`).toBe(first.after[k]);

  // a second run right after finds at most 1 % more. The player sets "May move" to None first: once the first run has spent every
  // point, `defaultMovable` gives 10, and moving points is a different search (it finds more on the same tree, +6.5 % here). The
  // tool starts the search with the sheet's choice when the sheet is open.
  // the Debug panel (opened to read the first run) lies over the buttons
  if (await page.getByTestId("debug-panel").isVisible()) await page.getByTestId("debug-toggle").click();
  await expect(page.getByTestId("debug-panel")).toHaveCount(0);
  await page.getByTestId("optimise-open").click();
  await page.getByTestId("optimise-move-0").click();
  await expect(page.getByTestId("optimise-move-0")).toHaveAttribute("aria-checked", "true");
  t0 = Date.now();
  const second = await optimiseUntilDone();
  seconds.secondOptimise = since(t0);
  log.second = { found: second.found, gain: second.gainPercent, points: second.points };
  log.secondLines = await searchLines();
  dump();
  expect(second.gainPercent === null || second.gainPercent <= 1, `second run: ${second.gain}`).toBe(true);
  // the ascendancy points the first run spent are all that a second run finds worth spending (what the level gives is in the log)
  expect(second.points.ascendancy.after).toBe(first.points.ascendancy.after);

  dump();
});
