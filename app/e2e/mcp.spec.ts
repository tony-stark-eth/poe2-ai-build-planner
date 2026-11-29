import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { allocatedIds, ready } from "./support";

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
  await page.getByTestId("import-open").click();
  await page.getByTestId("import-code").fill(code);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
}

const used = async (page: Page) => (await page.getByTestId("points-passive-used").textContent()) ?? "";

test.describe("tools on the real engine", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("get_build, search_nodes, evaluate_nodes and get_rules agree with the screen and leave the build alone", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(8 * 60_000);
    await importReference(page);
    const allocatedBefore = await allocatedIds(page);
    const usedBefore = await used(page);

    // 1. the numbers of get_build are the ones of the stats bar
    const build = (await callTool(page, "get_build", {})).structuredContent as Json;
    expect(build.numbers).not.toBeNull();
    const dps = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(build.numbers.TotalDPS);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
    expect(build.numbers.TotalDPS).toBeGreaterThan(0);
    expect(build.source).toMatch(/commit [0-9a-f]{7}/);
    expect(build.pobCommit).toMatch(/^[0-9a-f]{40}$/);

    // 2. a search finds nodes the build does not hold
    const found = (await callTool(page, "search_nodes", { query: "life", limit: 20 }))
      .structuredContent as Json;
    const open: { id: number; pathCost: number }[] = found.nodes.filter(
      (n: { allocated: boolean; pathCost: number | null }) =>
        !n.allocated && n.pathCost !== null && n.pathCost > 0,
    );
    expect(open.length).toBeGreaterThan(0);

    // 3. the engine's answer for one of them; the first the engine accepts
    let evaluated: Json | null = null;
    let id = -1;
    for (const node of open) {
      const r = await callTool(page, "evaluate_nodes", { add: [node.id] });
      if (!r.isError) {
        evaluated = r.structuredContent as Json;
        id = node.id;
        break;
      }
    }
    expect(evaluated, "an evaluable node among the hits").not.toBeNull();
    expect(evaluated?.before).toEqual(build.numbers);
    expect(evaluated?.added.map((n: { id: number }) => n.id)).toContain(id);
    expect(evaluated?.source).toMatch(/commit [0-9a-f]{7}/);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    expect(await used(page)).toBe(usedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);

    // 4. the rules: the pinned commit, the campaign facts of its tree version, the same ids on a second call
    const rules = (await callTool(page, "get_rules", {})).structuredContent as Json;
    expect(rules.pob.commit).toBe(build.pobCommit);
    expect(rules.rulesId).toMatch(/^[0-9a-f]{16}$/);
    expect(rules.campaignId).toMatch(/^[0-9a-f]{16}$/);
    expect(rules.campaign.treeVersion).toBe(rules.rules.gameVersion.latestTreeVersion);
    expect(rules.rules.levels.maxPassivePoints).toBe(
      rules.rules.levels.passivePointsAtMaxLevel + rules.rules.levels.maxWeaponSetPoints,
    );
    expect(rules.rules.questRewards.entries.length).toBeGreaterThan(0);
    const again = (await callTool(page, "get_rules", {})).structuredContent as Json;
    expect([again.rulesId, again.campaignId]).toEqual([rules.rulesId, rules.campaignId]);
    expect((await callTool(page, "get_skill_rules", { skill: "no such skill" })).isError).toBe(true);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
  });

  test("optimise shows a proposal on the panel, does not apply it, and leaves the build alone", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(8 * 60_000);
    await importReference(page);
    const allocatedBefore = await allocatedIds(page);
    const usedBefore = await used(page);
    const dps = (await page.getByTestId("stat-TotalDPS-value").textContent()) ?? "";

    const t0 = Date.now();
    const r = await callTool(page, "optimise", { goal: "damage" });
    console.log(`optimise tool took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    expect(r.isError, r.content[0]?.text).toBeFalsy();
    expect(r.structuredContent?.applied).toBe(false);
    await expect(page.getByTestId("optimise-panel")).toHaveAttribute("data-phase", "proposal");
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    expect(await used(page)).toBe(usedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
  });

  test("get_guide makes the guide of a new build with an optimised tree and leaves the build alone", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(12 * 60_000);
    await openWithShell(page);
    // a new build at level 60 with the first skill the list allows, then one Optimise proposal applied
    await page.getByTestId("newbuild-open").click();
    await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
    await page.getByTestId("newbuild-level").fill("60");
    await page.locator('[data-testid="newbuild-skill"]:not([disabled])').first().click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    const optimised = await callTool(page, "optimise", { goal: "damage" });
    expect(optimised.isError, optimised.content[0]?.text).toBeFalsy();
    await page.getByTestId("optimise-apply").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
    await page.waitForTimeout(3000); // the support gems are chosen again after Apply; the guide is for the build after that
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
    const allocatedBefore = await allocatedIds(page);
    expect(allocatedBefore.length).toBeGreaterThan(10);
    const dps = (await page.getByTestId("stat-TotalDPS-value").textContent()) ?? "";

    const t0 = Date.now();
    let answer: Json = null;
    let checkpointsFrom = 0;
    const seen: string[] = [];
    for (;;) {
      const r = await callTool(page, "get_guide", {});
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      answer = r.structuredContent as Json;
      if (!seen.includes(answer.status)) seen.push(answer.status);
      if (answer.status === "running" && answer.phase === "checkpoints" && checkpointsFrom === 0)
        checkpointsFrom = Date.now();
      // superseded once is allowed: the support gems may still settle after Apply
      if (answer.status !== "running" && answer.status !== "superseded") break;
      expect(Date.now() - t0, "the guide within five minutes").toBeLessThan(5 * 60_000);
      await page.waitForTimeout(500);
    }
    const end = Date.now();
    console.log(
      `get_guide took ${((end - t0) / 1000).toFixed(1)} s, checkpoints about ${((end - checkpointsFrom) / 1000).toFixed(1)} s; answers: ${seen.join(", ")}`,
    );
    expect(answer.status, JSON.stringify(answer).slice(0, 400)).toBe("ready");
    expect(answer.text).toMatch(/^# Leveling guide/);
    expect(answer.guide.sections.length).toBeGreaterThan(2);
    const last = answer.guide.sections.at(-1);
    expect(last.level).toBe(60);
    expect(last.answer).not.toBeNull();
    expect(answer.guide.sections.every((x: Json) => x.answer !== null)).toBe(true);

    // asked again, the same guide comes at once; the build is as it was
    const again = (await callTool(page, "get_guide", {})).structuredContent as Json;
    expect(again.status).toBe("ready");
    expect(again.text).toBe(answer.text);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "guide-live.md"), answer.text);

    // the dialog shows the same guide, one section per checkpoint, and saves it as a PDF
    await page.getByTestId("guide-open").click();
    // "How to play" is one more section when the build has helper skills
    const howTo = answer.guide.howToPlay ? 1 : 0;
    expect(answer.text.includes("## How to play")).toBe(howTo === 1);
    await expect(page.getByTestId("guide-section")).toHaveCount(answer.guide.sections.length + howTo);
    await expect(page.getByTestId("guide-stale")).toHaveCount(0);
    const download = page.waitForEvent("download");
    await page.getByTestId("guide-pdf").click();
    const file = await download;
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    const pdf = Buffer.concat(chunks);
    expect(pdf.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(pdf.length).toBeGreaterThan(10_000);
    if (out) await page.getByTestId("guide-dialog").screenshot({ path: join(out, "guide-live-desktop.png") });
  });
});
