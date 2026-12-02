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
  const result = answer.result as NonNullable<Answer["result"]>;
  // a search that outlasts the tool's wait answers "running" and goes on: asking again waits for it
  if (
    name === "optimise" &&
    (result.structuredContent as { status?: string } | undefined)?.status === "running"
  )
    return callTool(page, name, args);
  return result;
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
    const dps = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(build.numbers.damage);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
    expect(build.numbers.damage).toBeGreaterThan(0);
    expect(build.source).toMatch(/commit [0-9a-f]{7}/);
    expect(build.pobCommit).toMatch(/^[0-9a-f]{40}$/);
    // what the main skill needs and how it reaches enemies comes with the numbers
    expect(build.skillUse, JSON.stringify(build).slice(0, 400)).toBeTruthy();
    expect(build.skillUse.castTime).toBeGreaterThan(0);
    expect(typeof build.skillUse.description).toBe("string");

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
    const rulesAnswer = await callTool(page, "get_rules", {});
    expect(rulesAnswer.isError, rulesAnswer.content[0]?.text).toBeFalsy();
    const rules = rulesAnswer.structuredContent as Json;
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
    test.setTimeout(22 * 60_000);
    await openWithShell(page);
    // a new build at level 60 with the first skill the list allows, then one Optimise proposal applied
    await (await action(page, "newbuild-open")).click();
    await page.getByTestId("newbuild-path-skill").click();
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

    // get_guide waits for the run: ready in one or two calls on a fast machine; a slow one (CI) needs more, since the
    // choice of the skills while leveling measures up to 52 builds. Every call waits up to 45 seconds.
    const t0 = Date.now();
    let answer: Json = null;
    const seen: string[] = [];
    // each call waits up to 45 s; a slow machine (CI) needs more than ten minutes for a guide with a stand-in
    for (let calls = 1; calls <= 20; calls++) {
      const r = await callTool(page, "get_guide", {});
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      answer = r.structuredContent as Json;
      seen.push(answer.status);
      if (answer.status === "ready") break;
    }
    console.log(
      `get_guide took ${((Date.now() - t0) / 1000).toFixed(1)} s; answers: ${seen.join(", ")}; short answer ${JSON.stringify(answer).length} characters`,
    );
    expect(answer.status, `${seen.join(", ")}: ${JSON.stringify(answer).slice(0, 400)}`).toBe("ready");
    expect(seen.length, `answers: ${seen.join(", ")}`).toBeLessThanOrEqual(8);
    expect(JSON.stringify(answer).length, "the short answer is under the limit").toBeLessThan(20_000);
    expect(answer.text).toBeUndefined();
    expect(answer.guide).toBeUndefined();
    expect(answer.summary.checkpoints.length).toBe(answer.parts.checkpoints);
    expect(answer.parts.checkpoints).toBeGreaterThan(2);
    expect(["hit", "damage over time", "per minion", null]).toContain(answer.summary.damageKind);
    // A skill whose first level asks for a character level above the first step gets a stand-in until then: the list of skills
    // names it first and the main skill last, and the first step has numbers. A skill that is usable from the start has none.
    const spans = answer.summary.skillsWhileLeveling as
      | Array<{ from: number; to: number; skill: string }>
      | undefined;
    if (spans) {
      expect(spans.length).toBeGreaterThan(1);
      expect(spans.at(-1)?.skill).toBe(answer.summary.build.skill);
      expect(spans[0]?.skill).not.toBe(answer.summary.build.skill);
      // a step is named with the stand-in of the span that holds its level, and the steps from the main skill's level on with none
      for (const c of answer.summary.checkpoints as Json[]) {
        const held = spans.slice(0, -1).find((x) => x.from <= c.level && c.level <= x.to);
        expect(c.standInSkill, `step at level ${c.level}`).toBe(held?.skill);
      }
      expect(answer.summary.checkpoints[0].numbers.damage).toBeGreaterThan(0);
    } else expect(answer.summary.checkpoints.some((c: Json) => c.standInSkill !== undefined)).toBe(false);
    const last = (await callTool(page, "get_guide", { checkpoint: answer.parts.checkpoints }))
      .structuredContent as Json;
    expect(last.checkpoint.level).toBe(60);
    expect(last.checkpoint.answer).not.toBeNull();
    let text = "";
    for (let n = 1; n <= answer.parts.pages; n++) {
      const part = (await callTool(page, "get_guide", { page: n })).structuredContent as Json;
      expect(part.pages).toBe(answer.parts.pages);
      expect(part.text.length).toBeLessThanOrEqual(12_000);
      text += part.text;
    }
    expect(text).toMatch(/^# Leveling guide/);
    answer = {
      ...answer,
      text,
      guide: { sections: answer.summary.checkpoints, howToPlay: answer.summary.howToPlay },
    };

    // asked again, the same guide comes at once; the build is as it was
    const again = (await callTool(page, "get_guide", {})).structuredContent as Json;
    expect(again.status).toBe("ready");
    expect(again.summary).toEqual(answer.summary);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "guide-live.md"), answer.text);

    // the dialog shows the same guide, one section per checkpoint, and saves it as a PDF
    await page.getByTestId("guide-open").click();
    // "How to play" is one more section when the build has helper skills
    const howTo = answer.guide.howToPlay ? 1 : 0;
    expect(answer.text.includes("## How to play")).toBe(howTo === 1);
    // a build the planner made carries its assumed gear: the section "Gear" is one more
    expect(answer.summary.gear.slots.length).toBeGreaterThan(4);
    expect(answer.text).toContain("## Gear");
    // the block "At a glance" opens the guide: one more section (with "Gear", the + 2 below)
    // "Skills while leveling" is one more section when the main skill has a stand-in
    const standInList = answer.summary.skillsWhileLeveling ? 1 : 0;
    expect(answer.text.includes("## Skills while leveling")).toBe(standInList === 1);
    await expect(page.getByTestId("guide-section")).toHaveCount(
      answer.guide.sections.length + howTo + standInList + 2,
    );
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

  test("get_guide chooses a stand-in for a main skill whose first level lies above level 31", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(28 * 60_000);
    await openWithShell(page);
    await (await action(page, "newbuild-open")).click();
    await page.getByTestId("newbuild-path-skill").click();
    await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
    // at level 1 most skills cannot be used yet and say from which level they can (the list shows the others first): read, not named here
    await page.getByTestId("newbuild-level").fill("1");
    const rows = await page.locator('[data-testid="newbuild-skill"][disabled]').evaluateAll((els) =>
      els.map((e) => ({
        id: e.getAttribute("data-skill-id") ?? "",
        meta: e.querySelector(".newbuild-skill-meta")?.textContent ?? "",
      })),
    );
    const gated = rows.flatMap((r) => {
      const m = /from level (\d+)/.exec(r.meta);
      return m && Number(m[1]) > 31 && Number(m[1]) <= 60 ? [{ id: r.id, from: Number(m[1]) }] : [];
    });
    expect(gated.length, "skills with a first level above 31 are in the list").toBeGreaterThan(0);
    await page.getByTestId("newbuild-level").fill("60");
    let chosen: { id: string; from: number } | null = null;
    for (const g of gated) {
      const row = page.locator(`[data-testid="newbuild-skill"][data-skill-id="${g.id}"]`);
      if ((await row.count()) === 1 && (await row.isEnabled())) {
        await row.click();
        chosen = g;
        break;
      }
    }
    expect(chosen, "one of them can be the main skill").not.toBeNull();
    const from = (chosen as { from: number }).from;
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    const optimised = await callTool(page, "optimise", { goal: "damage" });
    expect(optimised.isError, optimised.content[0]?.text).toBeFalsy();
    await page.getByTestId("optimise-apply").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
    await page.waitForTimeout(3000);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });

    let answer: Json = null;
    // each call waits up to 45 s; a slow machine (CI) needs more than ten minutes for a guide with a stand-in
    for (let calls = 1; calls <= 20; calls++) {
      const r = await callTool(page, "get_guide", {});
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      answer = r.structuredContent as Json;
      if (answer.status === "ready") break;
    }
    expect(answer.status, JSON.stringify(answer).slice(0, 400)).toBe("ready");
    const spans = answer.summary.skillsWhileLeveling as Array<{ from: number; to: number; skill: string }>;
    expect(spans, "the guide lists the skills while leveling").toBeDefined();
    expect(spans.length).toBeGreaterThan(1);
    expect(spans.at(-1)?.skill).toBe(answer.summary.build.skill);
    expect(spans.at(-1)?.from).toBe(from);
    expect(spans[0]?.skill).not.toBe(answer.summary.build.skill);
    const cps = answer.summary.checkpoints as Json[];
    expect(cps[0].level).toBeLessThan(from);
    expect(cps[0].standInSkill, "the first step names the skill of the span that holds its level").toBe(
      spans.slice(0, -1).find((x) => x.from <= cps[0].level && cps[0].level <= x.to)?.skill,
    );
    expect(cps[0].standInSkill).toBeDefined();
    expect(cps[0].numbers.damage).toBeGreaterThan(0);
    const lastStep = cps.at(-1) as Json;
    expect(lastStep.level).toBe(60);
    expect(lastStep.standInSkill).toBeUndefined();
    expect(cps.filter((c) => c.level >= from).every((c) => c.standInSkill === undefined)).toBe(true);
    const text = (await callTool(page, "get_guide", { page: 1 })).structuredContent as Json;
    expect(text.text).toContain("## Skills while leveling");
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "guide-standin-live.md"), text.text);
  });

  test("rank_skills ranks four skills by measurement and leaves the build on screen alone", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(12 * 60_000);
    await importReference(page);
    const allocatedBefore = await allocatedIds(page);
    const dps = (await page.getByTestId("stat-TotalDPS-value").textContent()) ?? "";
    const life = (await page.getByTestId("stat-Life-value").textContent()) ?? "";

    // four skills that give a damage figure: the enabled ones of the New build list (found by usableSkills)
    await (await action(page, "newbuild-open")).click();
    await page.getByTestId("newbuild-path-skill").click();
    await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
    const names = await page
      .locator('[data-testid="newbuild-skill"]:not([disabled]) .newbuild-skill-name')
      .evaluateAll((els) => els.slice(0, 4).map((e) => e.textContent ?? ""));
    await page.getByTestId("newbuild-cancel").click();
    expect(names).toHaveLength(4);

    const t0 = Date.now();
    let answer: Json = null;
    for (let calls = 1; calls <= 4; calls++) {
      const r = await callTool(page, "rank_skills", { className: "Witch", level: 60, skills: names });
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      answer = r.structuredContent as Json;
      if (answer.status === "ready") break;
    }
    console.log(
      `rank_skills of 4 skills took ${((Date.now() - t0) / 1000).toFixed(1)} s; ${JSON.stringify(answer).length} characters`,
    );
    expect(answer.status, JSON.stringify(answer).slice(0, 400)).toBe("ready");
    expect(answer.skills).toHaveLength(4);
    for (const row of answer.skills) {
      expect(names).toContain(row.skill);
      expect(row.damage).toBeGreaterThan(0);
      expect(["hit", "damage over time", "per minion"]).toContain(row.damageKind);
      // named skills come with the seconds of one use
      expect(row.castTime).toBeGreaterThan(0);
    }
    // and with PoB2's description where the skill has one
    const described = answer.skills.filter(
      (r: { description?: string }) => typeof r.description === "string",
    );
    console.log(`rank_skills: ${described.length} of 4 rows carry a description (${names.join(", ")})`);
    expect(described.length).toBeGreaterThan(0);
    const figures = answer.skills.map(
      (r: { allMinions?: number; damage: number }) => r.allMinions ?? r.damage,
    );
    expect(figures).toEqual([...figures].sort((a: number, b: number) => b - a));

    // asked again the same ranking comes at once; the build on screen has the same numbers
    const again = (await callTool(page, "rank_skills", { className: "Witch", level: 60, skills: names }))
      .structuredContent as Json;
    expect(again.skills).toEqual(answer.skills);
    expect(await allocatedIds(page)).toEqual(allocatedBefore);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
    await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(dps);
    await expect(page.getByTestId("stat-Life-value")).toHaveText(life);
    // the build is still the one the helpers hold: Optimise can run on it
    const check = await callTool(page, "get_build", {});
    expect(check.isError).toBeFalsy();
  });
});
