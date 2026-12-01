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

  // the measurement gives way: started for the build with the item on, it is ended by the writing tool that follows
  // (the take-off below), which is not refused as busy
  const second = await callTool(page, "get_uniques", { wait: false });
  log.secondStart = second.status;
  expect(second.status, JSON.stringify(second).slice(0, 300)).toBe("running");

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

/** The tool's answer once it is ready: asked without waiting, every second, so that a slow run does not time out. */
async function until(page: Page, name: string, args: Record<string, unknown>): Promise<Json> {
  let found: Json = null;
  for (let call = 0; call < 3000; call++) {
    found = await callTool(page, name, { ...args, wait: false });
    if (found.status === "ready") return found;
    expect(["running", "busy"], JSON.stringify(found).slice(0, 400)).toContain(found.status);
    await page.waitForTimeout(1000);
  }
  throw new Error(`${name} did not get ready: ${JSON.stringify(found).slice(0, 400)}`);
}

test("the guide names the unique items worth looking for and the one the build wears, and its last step equals the build @live", async ({
  page,
}) => {
  test.setTimeout(60 * 60_000);
  const log: Record<string, unknown> = {};
  const dump = () => {
    const out = process.env.E2E_OUT;
    if (out) writeFileSync(join(out, "uniques-guide.json"), JSON.stringify(log, null, 2));
  };
  await openWithShell(page);
  await callTool(page, "create_build", {
    className: "Witch",
    ascendancy: "Infernalist",
    level: 90,
    skill: "Fireball",
    gearTier: "typical",
  });
  await settled(page);

  // find an item and wear the first row that beats the assumed piece
  let found = await until(page, "get_uniques", { all: true });
  // the first row that beats the assumed piece; when there is none, the first shown row with numbers (the verdict says which)
  const withNumbers = (found.rows as Json[]).filter((r) => r.numbers !== undefined && r.verdict !== "no");
  const better = withNumbers.find((r) => r.verdict === "better") ?? withNumbers[0];
  log.chosen = better ?? null;
  if (better) {
    await callTool(page, "set_unique", { slot: better.slot, name: better.name });
    await settled(page);
    // the build is another one now: the findings are measured again for it
    found = await until(page, "get_uniques", { all: true });
  } else
    log.note =
      "No row with a verdict worth showing for this build: the part of the test that wears an item and reads it in the Gear block was skipped.";
  dump();

  // the guide of the build on screen (it waits for the run; each call waits up to 45 seconds)
  let made: Json = null;
  for (let calls = 1; calls <= 40; calls++) {
    made = await callTool(page, "get_guide", {});
    if (made.status === "ready") break;
    expect(["running", "busy"], JSON.stringify(made).slice(0, 400)).toContain(made.status);
  }
  expect(made.status, JSON.stringify(made).slice(0, 400)).toBe("ready");
  expect(made.summary.uniques.status).toBe("measured");
  let text = "";
  for (let n = 1; n <= made.parts.pages; n++)
    text += (await callTool(page, "get_guide", { page: n })).text as string;
  const out = process.env.E2E_OUT;
  if (out) writeFileSync(join(out, "uniques-guide.txt"), text);
  log.summaryUniques = made.summary.uniques;
  dump();

  // the block of the findings follows the block Gear
  const blockAt = text.indexOf("\n## Unique items worth looking for\n");
  expect(blockAt, "the block of unique items").toBeGreaterThan(-1);
  const gearAt = text.indexOf("\n## Gear\n");
  expect(gearAt).toBeGreaterThan(-1);
  expect(blockAt).toBeGreaterThan(gearAt);
  expect(text.slice(blockAt)).toContain("This build does not need any of them.");

  if (better) {
    // the Gear block names the worn item in its slot, with no line of rare mods under it
    const gear = text.slice(gearAt + 1, text.indexOf("\n## ", gearAt + 1));
    const lines = gear.split("\n");
    const at = lines.indexOf(`- ${better.slot}: ${better.name}`);
    expect(at, `the slot line of the worn item in the Gear block`).toBeGreaterThan(-1);
    const under: string[] = [];
    for (let i = at + 1; i < lines.length && lines[i]?.startsWith("  "); i++) under.push(lines[i] as string);
    log.gearLines = [lines[at], ...under];
    dump();
    expect(under.some((l) => l.includes("A unique item you chose. It can be worn from level"))).toBe(true);
    expect(under.filter((l) => /^\s+- (Look for|Also assumed):/.test(l))).toEqual([]);
    for (const line of better.notCalculated as string[])
      expect(under, "a line the numbers leave out").toContain(`  - Not in the numbers: ${line}`);
    // the steps say the same item in their gear lines
    expect(text).toContain(`${better.slot}: ${better.name}`);
    const built = await callTool(page, "get_build", {});
    expect(built.wears.map((w: Json) => [w.slot, w.name])).toEqual([[better.slot, better.name]]);
  }

  // the guide's last step is the build on screen
  const last = (await callTool(page, "get_guide", { checkpoint: made.parts.checkpoints })).checkpoint;
  const now = (await callTool(page, "get_build", {})).numbers;
  log.lastStep = last.answer.stats;
  log.build = now;
  dump();
  expect(last.answer.stats.Life).toBe(now.Life);
  expect(last.answer.stats.TotalEHP).toBe(now.TotalEHP);
  expect(Math.max(last.answer.stats.TotalDPS ?? 0, last.answer.stats.CombinedDPS ?? 0)).toBe(now.damage);
});

/** Optimise as the New build dialog starts it (the goal "damage"), until its proposal is there, then Apply. */
async function optimiseAndApply(
  page: Page,
  shot?: string,
): Promise<{ answer: Json; seconds: number; steps: string[] }> {
  const t0 = Date.now();
  let answer: Json = null;
  // what the tool said the run was doing each time it answered "running" (the same words the panel shows)
  const steps: string[] = [];
  let taken = false;
  for (let call = 0; call < 200; call++) {
    answer = await callTool(page, "optimise", { goal: "damage" });
    if (answer.status !== "running") break;
    if (typeof answer.step === "string") {
      steps.push(answer.step);
      // one picture of the panel while the attribute pass runs, for the reader of the output directory
      if (shot && !taken && process.env.E2E_OUT && /attribute nodes/.test(answer.step)) {
        taken = true;
        await page.screenshot({ path: join(process.env.E2E_OUT, shot) });
      }
    }
  }
  const seconds = Math.round((Date.now() - t0) / 100) / 10;
  expect(answer.status === "running", "the search ended").toBe(false);
  await callTool(page, "apply_proposal", {});
  await settled(page);
  return { answer, seconds, steps };
}

const CASES = [
  { label: "witch90", level: 90, skill: "Fireball" },
  { label: "witch60", level: 60, skill: "Raging Spirits" },
] as const;

for (const c of CASES) {
  test(`a unique item the build lacks attributes for: Optimise ${c.label} reports whether it makes the item wearable @live`, async ({
    page,
  }) => {
    test.setTimeout(60 * 60_000);
    const log: Record<string, unknown> = { case: c };
    const dump = () => {
      const out = process.env.E2E_OUT;
      if (out) writeFileSync(join(out, `uniques-attrs-${c.label}.json`), JSON.stringify(log, null, 2));
    };
    await openWithShell(page);
    await callTool(page, "create_build", {
      className: "Witch",
      ascendancy: "Infernalist",
      level: c.level,
      skill: c.skill,
      gearTier: "typical",
    });
    await settled(page);
    const filled = await optimiseAndApply(page);
    log.fillSeconds = filled.seconds;
    log.fillProposal = {
      gain: filled.answer.gain,
      added: filled.answer.added,
      removed: filled.answer.removed,
      before: filled.answer.before,
      after: filled.answer.after,
      requirements: filled.answer.requirements,
    };
    const before = await callTool(page, "get_build", {});
    log.before = { numbers: before.numbers, attributes: before.attributes };

    const found = await until(page, "get_uniques", { all: true });
    const rows = (found.rows as Json[]).filter((r) => r.verdict === "attributes");
    log.attributeRows = rows.length;
    const row = rows[0];
    if (!row) {
      log.note = "No row with the verdict attributes for this build: nothing to prove.";
      dump();
      return;
    }
    log.row = row;
    dump();

    await callTool(page, "set_unique", { slot: row.slot, name: row.name });
    await settled(page);
    const worn = await callTool(page, "get_build", {});
    log.worn = { numbers: worn.numbers, attributes: worn.attributes };
    const lacking = ["strength", "dexterity", "intelligence"].filter((a) => worn.attributes[a].missing > 0);
    log.lackingAfterWearing = lacking;
    dump();

    const optimised = await optimiseAndApply(page, `uniques-attrs-${c.label}-pass.png`);
    log.optimiseSeconds = optimised.seconds;
    log.optimiseSteps = optimised.steps;
    log.proposal = {
      gain: optimised.answer.gain,
      added: optimised.answer.added,
      removed: optimised.answer.removed,
      points: optimised.answer.points,
      requirements: optimised.answer.requirements,
      proposals: optimised.answer.proposals,
    };
    const after = await callTool(page, "get_build", {});
    log.after = { numbers: after.numbers, attributes: after.attributes };
    log.met = ["strength", "dexterity", "intelligence"].every((a) => after.attributes[a].missing === 0);
    log.metForTheItem = row.unmetAttributes.every(
      (u: Json) =>
        after.attributes[
          { str: "strength", dex: "dexterity", int: "intelligence" }[u.attribute as string] as string
        ].missing === 0,
    );
    log.announcedChange = {
      damagePercent: row.damageChangePercent,
      survivalPercent: row.survivalChangePercent,
      numbers: row.numbers,
    };
    dump();
    // what must hold in every case: the proposal keeps the loosest floor Optimise promises for a damage goal
    expect(after.numbers.TotalEHP, "survival after Optimise").toBeGreaterThanOrEqual(
      0.75 * worn.numbers.TotalEHP,
    );
    expect(after.numbers.damage).toBeGreaterThan(0);
    // the case that had a missing attribute: Optimise changes the choice of attribute nodes the build holds until it is met
    if (c.label === "witch60") {
      expect(lacking.length, "the worn item lacks an attribute").toBeGreaterThan(0);
      expect(log.met, "every attribute is met after Optimise").toBe(true);
      expect(after.numbers.damage, "damage after Optimise").toBeGreaterThanOrEqual(
        0.97 * worn.numbers.damage,
      );
    }
  });
}
