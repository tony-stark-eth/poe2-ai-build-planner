import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { openSheet, ready } from "./support";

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
  // a search that outlasts the tool's wait answers "running" and goes on: asking again waits for it
  if (name === "optimise" && a.result.structuredContent?.status === "running")
    return callTool(page, name, args);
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

const supportsOf = (list: Json[] | null): string[] => (list ?? []).map((s) => `${s.name}:${s.tier}`).sort();
const helpersOf = (list: Json[] | null): string[] => (list ?? []).map((h) => `${h.id}:${h.gemLevel}`).sort();

async function guideLast(page: Page): Promise<Json> {
  let a: Json = null;
  for (let i = 0; i < 6; i++) {
    a = await callTool(page, "get_guide", {});
    if (a.status === "ready") break;
  }
  expect(a.status).toBe("ready");
  return (await callTool(page, "get_guide", { checkpoint: a.parts.checkpoints })).checkpoint;
}

/** The figures of the stats bar from the guide's last step, in the keys `get_build` answers. */
const guideNumbers = (last: Json, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, last.answer.stats[k]]));

test.use({ viewport: { width: 1280, height: 800 } });

interface Case {
  name: string;
  args: Json;
  /** The resistance penalty of the guide's last step: the act of the level inside the campaign, the endgame penalty (-60) after it. */
  penalty?: number;
  /** The campaign fact that places the level in its act; without it in the stored facts the guide cannot name the act (see the test). */
  actFact?: string;
}

const CASES: Case[] = [
  {
    name: "minion",
    args: {
      className: "Witch",
      ascendancy: "Infernalist",
      level: 60,
      skill: "Raging Spirits",
      gearTier: "typical",
    },
  },
  { name: "hit", args: { className: "Sorceress", level: 100, skill: "Arc", gearTier: "typical" } },
  // inside the campaign: level 40 lies in act 3, whose penalty the screen and the guide's last step count
  {
    name: "act3",
    args: { className: "Witch", level: 40, skill: "Fireball", gearTier: "typical" },
    penalty: -20,
    actFact: "acts.act3",
  },
];

for (const c of CASES) {
  test(`${c.name} build: the screen is the guide's last step, a proposal is what Apply gives, a tier round trip changes nothing @live`, async ({
    page,
  }) => {
    test.setTimeout(40 * 60_000);
    const log: Record<string, Json> = {};
    await openWithShell(page);
    // What the stored campaign facts of this game version say decides what the guide can name: the facts of 1.0.0 do not give
    // the area levels of the acts or the ascendancy steps yet (they are `unconfirmed` there), so the guide places no level in
    // an act and counts no ascendancy points by level. Read from the rules at run time, so that facts for 1.0 bring the
    // checks back without a change here.
    const rules = await callTool(page, "get_rules", {});
    const factIds = new Set<string>((rules.campaign?.facts ?? []).map((f: Json) => f.id));

    // New build with its fill: create, optimise, apply
    await callTool(page, "create_build", c.args);
    // the optimiser opens by itself for a new build
    await settled(page, true);
    const proposal = await callTool(page, "optimise", { goal: "damage" });
    await callTool(page, "apply_proposal", {});
    await settled(page);

    // the proposal's numbers are what Apply gives
    const build = await callTool(page, "get_build", {});
    // `damage` is the figure the tools name beside the engine's own keys: the larger of TotalDPS and CombinedDPS
    const keys = Object.keys(build.numbers).filter((k) => k !== "damage");
    expect(build.numbers.damage).toBe(Math.max(build.numbers.TotalDPS ?? 0, build.numbers.CombinedDPS ?? 0));
    log.proposalAfter = proposal.after;
    log.afterApply = build.numbers;
    for (const k of keys) expect(build.numbers[k], `${k}: proposal against Apply`).toBe(proposal.after[k]);

    // the screen is the guide's last step: every row, the Support Gems and the helper skills
    const last = await guideLast(page);
    log.guideLast = guideNumbers(last, keys);
    for (const k of keys) expect(build.numbers[k], `${k}: screen against guide`).toBe(last.answer.stats[k]);
    expect(supportsOf(build.mainSkillSupports)).toEqual(supportsOf(last.answer.supports));
    expect(helpersOf(build.helperSkills)).toEqual(helpersOf(last.answer.helpers));
    expect(last.resistancePenalty.penalty).toBe(
      c.actFact && !factIds.has(c.actFact) ? -60 : (c.penalty ?? -60),
    );
    // the screen counts the same penalty: the guide notes any difference from the engine's own
    expect((last.notes as string[]).filter((n) => /resistance penalty/.test(n))).toEqual([]);
    // no "more than the rules give" note: the budget by level is the guide's
    // (the ascendancy points need the fact that names the first trial's entrance, `pointsAtLevel`; without it the guide counts none and its note is the honest answer)
    if (factIds.has("ascendancy.sekhemasentrance"))
      expect((last.notes as string[]).filter((n) => /more than/.test(n))).toEqual([]);

    // tier to Strong and back to Typical gives the numbers from before
    const t0 = Date.now();
    await openSheet(page);
    await page.getByTestId("gear-tier-strong").check({ force: true });
    await expect(page.getByTestId("gear-tier-busy")).toBeVisible();
    await settled(page);
    log.fitSeconds = (Date.now() - t0) / 1000;
    const strong = (await callTool(page, "get_build", {})).numbers;
    log.strong = strong;
    await openSheet(page);
    await page.getByTestId("gear-tier-typical").check({ force: true });
    await settled(page);
    const back = (await callTool(page, "get_build", {})).numbers;
    log.backToTypical = back;
    for (const k of keys) expect(back[k], `${k}: after the round trip`).toBe(build.numbers[k]);

    // a manual change of the tree: the strip offers Choose again; the guide fits first and then agrees with the screen
    await page.getByTestId("undo").click();
    await expect(page.getByTestId("gear-not-fitted")).toContainText(
      "Gear and gems were chosen for an earlier tree.",
    );
    const guided = await guideLast(page);
    await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0);
    const afterGuide = (await callTool(page, "get_build", {})).numbers;
    log.afterManualChange = afterGuide;
    log.guideAfterManualChange = guideNumbers(guided, keys);
    for (const k of keys) expect(afterGuide[k], `${k}: after the guide fitted`).toBe(guided.answer.stats[k]);

    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, `onebuild-${c.name}.json`), JSON.stringify(log, null, 2));
  });
}
