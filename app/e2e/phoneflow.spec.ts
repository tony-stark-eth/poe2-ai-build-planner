import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { action, damageFalls, guideSteps, openMore, openSheet, ready } from "./support";

// The flow of the project owner on his phone, through the interface only, on the real engine: new build with its fill, the gear
// tier to Strong and back, the leveling guide, a restart. The header must equal itself after the round trip, the guide's last
// step and the restart; no error text and no console error may show up. Needs the network, like the other @live specs.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const out = process.env.E2E_OUT;

/** Every error text the app can show right now: alerts and the error lines of the strip. */
async function errorTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const texts: string[] = [];
    for (const el of document.querySelectorAll('[role="alert"], .gear-tier-error, .import-error')) {
      const t = (el.textContent ?? "").trim();
      if (t !== "") texts.push(t);
    }
    const bar = document.querySelector('[data-testid="stats-bar"]');
    if (bar?.getAttribute("data-state") === "error") texts.push("stats bar in state error");
    return texts;
  });
}

async function settled(page: Page, problems: string[], panel = false) {
  const bar = page.getByTestId("stats-bar");
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 540_000 });
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 540_000 });
  if (!panel) await expect(page.getByTestId("optimise-panel")).toHaveCount(0, { timeout: 540_000 });
  await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0, { timeout: 540_000 });
  await page.waitForTimeout(1500);
  await expect(bar).toHaveAttribute("data-state", "ready");
  problems.push(...(await errorTexts(page)));
}

/**
 * Starts recording the text of the status lines the player reads while the engine works (the New build dialog, the gear line, the
 * Optimise panel): every change of such a text is kept, in order, without repeats.
 */
async function recordStatusTexts(page: Page) {
  await page.evaluate(() => {
    const ids = ["newbuild-progress", "gear-tier-busy", "optimise-status"];
    const seen: Record<string, string[]> = Object.fromEntries(ids.map((id) => [id, []]));
    (window as unknown as { __statusTexts: Record<string, string[]> }).__statusTexts = seen;
    const note = () => {
      for (const id of ids) {
        const text = (document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "").trim();
        const list = seen[id] as string[];
        if (text !== "" && list[list.length - 1] !== text) list.push(text);
      }
    };
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

const statusTexts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __statusTexts: Record<string, string[]> }).__statusTexts);

/** The rows of the stats bar as shown: label to text. */
async function header(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const rows: Record<string, string> = {};
    for (const el of document.querySelectorAll('[data-testid^="stat-"][data-testid$="-label"]')) {
      const key = (el.getAttribute("data-testid") ?? "").replace(/-label$/, "");
      const value = document.querySelector(`[data-testid="${key}-value"]`)?.textContent ?? "";
      rows[(el.textContent ?? "").trim()] = value.trim();
    }
    return rows;
  });
}

test("the owner's flow on a phone: new build, tier round trip, guide; the header is the guide's last step @live", async ({
  page,
}) => {
  test.setTimeout(10 * 60_000 + 5 * 60_000 + 10 * 60_000);
  const problems: string[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    // the update check is blocked by the test configuration (api.github.com goes nowhere): its refusal is not the app's.
    // GitHub Pages answers 404 while no price file is published: the app then shows no prices, as it should
    const url = m.location().url;
    if (
      m.type() === "error" &&
      !url.includes("api.github.com") &&
      !url.includes("github.io/poe2-ai-build-planner/prices/")
    )
      consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const seconds: Record<string, number> = {};
  const since = (t0: number) => Math.round((Date.now() - t0) / 100) / 10;
  // what is known so far is written after each step, so that a failure later on still leaves its numbers
  const known: Record<string, unknown> = { seconds, problems, consoleErrors };
  const dump = () => {
    if (out) writeFileSync(join(out, "phoneflow.json"), JSON.stringify(known, null, 2));
  };

  // A phone has at most 8 cores; this machine has more, and the pool is sized by what the page sees. Before the app loads.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { get: () => 8, configurable: true });
  });
  await page.goto("/");
  await ready(page);
  await recordStatusTexts(page);
  expect(await page.evaluate(() => navigator.hardwareConcurrency)).toBe(8);

  // 1. New build: Witch, Infernalist, level 60, Raging Spirits; the optimiser opens by itself and fills the tree
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  // On a slow device the engine may not start within the app's 60 s; the dialog then says so and offers "Try again", which the
  // player taps. Every such text is kept as a finding.
  const startTexts: string[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const list = page.getByTestId("newbuild-skill-list");
    const retry = page.getByTestId("newbuild-retry");
    await expect(list.or(retry)).toBeVisible({ timeout: 300_000 });
    if (await list.isVisible()) break;
    startTexts.push(
      (await page.getByTestId("newbuild-skills-error").textContent())?.replace("Try again", "").trim() ?? "",
    );
    await retry.click();
  }
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  await page.getByTestId("newbuild-ascendancy").selectOption({ label: "Infernalist" });
  await page.getByTestId("newbuild-level").fill("60");
  await page.getByTestId("newbuild-skill-filter").fill("Raging Spirits");
  const choice = page.getByTestId("newbuild-skill").filter({ hasText: "Raging Spirits" }).first();
  await expect(choice).toBeEnabled({ timeout: 300_000 });
  // the row says before the choice that the skill needs a second one (its skill fact)
  await expect(choice.getByTestId("newbuild-skill-fact")).toContainText("Fire Spell");
  await choice.click();
  const t0 = Date.now();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("optimise-panel")).toBeVisible({ timeout: 540_000 });
  await settled(page, problems, true);
  await page.getByTestId("optimise-start").click();
  await expect(page.getByTestId("optimise-headline")).toBeVisible({ timeout: 540_000 });
  await page.getByTestId("optimise-apply").click();
  await settled(page, problems);
  seconds.newBuildUntilSettled = since(t0);
  // What the player read meanwhile: while creating, a step text and not only the fixed first one; during Optimise "Checking the
  // result" between the end of the search and the proposal, and "Preparing" never after it.
  const created = await statusTexts(page);
  known.statusTexts = created;
  dump();
  const steps =
    /^(Choosing gear \(\d+ of \d+\)|Choosing Support Gems|Choosing helper skills|Calculating the numbers)/;
  expect(
    created["newbuild-progress"]?.some((t) => steps.test(t)),
    JSON.stringify(created),
  ).toBe(true);
  // The panel names the round ("Round 2 of up to 3: ..."); within a round "Preparing" never follows "Checking the result".
  // The last pass that spends free points says "Last pass: ..." and is a search of its own, so it is a group of its own
  // (round 0); a text without any prefix is round 1 (a run that cannot go in rounds).
  const panel = (created["optimise-status"] ?? []).map((t) => {
    const named = /^Round (\d+) of up to \d+: ([\s\S]*)$/.exec(t);
    const last = /^Last pass: ([\s\S]*)$/.exec(t);
    if (last) return { round: 0, text: last[1] as string };
    return { round: named ? Number(named[1]) : 1, text: named ? (named[2] as string) : t };
  });
  expect(
    panel.some((p) => p.text.startsWith("Checking the result")),
    JSON.stringify(panel),
  ).toBe(true);
  for (const round of new Set(panel.map((p) => p.round))) {
    const own = panel.filter((p) => p.round === round);
    const firstChecking = own.findIndex((p) => p.text.startsWith("Checking the result"));
    if (firstChecking >= 0)
      expect(own.slice(firstChecking).some((p) => p.text.startsWith("Preparing"))).toBe(false);
  }
  if (out) await page.screenshot({ path: join(out, "phoneflow-header.png") });
  // Fit frames the whole build clear of the Node value row and of the floating buttons
  await page.getByTestId("fit").tap();
  await page.waitForTimeout(400);
  if (out) await page.screenshot({ path: join(out, "phoneflow-fit.png") });

  // all the points of the made build are spent: the guide is the main action, Optimise the other one
  await expect(page.getByTestId("next-action")).toContainText("points are spent");
  await expect(page.getByTestId("guide-open")).not.toHaveClass(/secondary/);
  await expect(page.getByTestId("optimise-open")).toHaveClass(/secondary/);

  // 2. the header
  const first = await header(page);
  known.header = first;
  dump();
  expect(
    Object.keys(first).some((k) => /per minion/.test(k)),
    JSON.stringify(first),
  ).toBe(true);

  // 2a. every Support Gem of the fitted build says what it adds with the others in place
  await openSheet(page);
  await page.getByTestId("supports-toggle").click();
  const whys = await page.locator('[data-testid^="support-why-"]').allTextContents();
  known.supportReasons = whys;
  dump();
  expect(whys.length, "the opened list shows no reason line").toBeGreaterThan(0);
  expect(
    whys.some((t) => /more damage with it\./.test(t)),
    JSON.stringify(whys),
  ).toBe(true);
  await page.getByTestId("supports-toggle").click();

  // 2b. the view of the assumed gear: a block per equipped slot, a tier on every stat; its text is kept for whoever reads the run
  await openSheet(page);
  await page.getByTestId("gear-view-open").click();
  await expect(page.getByTestId("gear-view")).toBeVisible();
  const view = await page.getByTestId("gear-view").evaluate((d) => {
    const slots = [...d.querySelectorAll('[data-testid="gear-view-slot"]')].map((slot) => ({
      slot: slot.getAttribute("data-slot") ?? "",
      requires: (slot.querySelector('[data-testid="gear-view-requires"]')?.textContent ?? "").trim(),
      stats: [...slot.querySelectorAll('[data-testid="gear-view-stat"]')].map((li) => ({
        text: (li.textContent ?? "").trim(),
        tier: (li.querySelector('[data-testid="gear-view-tier"]')?.textContent ?? "").trim(),
      })),
    }));
    const intro = (d.querySelector('[data-testid="gear-view-intro"]')?.textContent ?? "").trim();
    const resistances = (d.querySelector('[data-testid="gear-view-resistances"]')?.textContent ?? "").trim();
    const text = [
      intro,
      ...slots.map((s) =>
        [`${s.slot}`, `  ${s.requires}`, ...s.stats.map((x) => `  - ${x.text}`)].join("\n"),
      ),
      resistances,
    ].join("\n\n");
    return { text, slots };
  });
  known.gearViewText = view.text;
  if (out) writeFileSync(join(out, "phoneflow-gear-view.txt"), view.text);
  dump();
  expect(view.slots.length, view.text).toBeGreaterThan(0);
  for (const slot of view.slots) {
    expect(slot.stats.length, slot.slot).toBeGreaterThan(0);
    expect(slot.requires, slot.slot).toMatch(/^Requires /);
    for (const stat of slot.stats)
      expect(stat.tier, `${slot.slot}: ${stat.text}`).toMatch(/^tier \d+ of \d+, item level \d+$/);
  }
  // every slot the build wears has its block (the engine's own list of items is in the equipped gear text)
  expect(view.slots.map((s) => s.slot)).toEqual(
    expect.arrayContaining([
      "Helmet",
      "Body Armour",
      "Gloves",
      "Boots",
      "Amulet",
      "Ring 1",
      "Ring 2",
      "Belt",
    ]),
  );
  if (out) await page.screenshot({ path: join(out, "phoneflow-gear-view.png") });
  await page.getByTestId("gear-view-close").click();
  await expect(page.getByTestId("gear-view")).toBeHidden();

  // 3. Strong, then Typical
  let t1 = Date.now();
  await openSheet(page);
  await page.getByTestId("gear-tier-strong").check({ force: true });
  await settled(page, problems);
  seconds.tierStrongUntilSettled = since(t1);
  const gearTexts = (await statusTexts(page))["gear-tier-busy"] ?? [];
  known.gearTexts = gearTexts;
  expect(
    gearTexts.some((t) => steps.test(t)),
    JSON.stringify(gearTexts),
  ).toBe(true);
  dump();
  const strong = await header(page);
  t1 = Date.now();
  await openSheet(page);
  await page.getByTestId("gear-tier-typical").check({ force: true });
  await settled(page, problems);
  seconds.tierTypicalUntilSettled = since(t1);
  const back = await header(page);
  known.strong = strong;
  known.back = back;
  dump();
  expect(back).toEqual(first);

  // 4. the guide, from the More sheet
  const t2 = Date.now();
  await openMore(page);
  await page.getByTestId("guide-more").click();
  await expect(page.getByTestId("guide-dialog")).toBeVisible();
  await page.getByTestId("guide-make").click();
  try {
    await expect(page.getByTestId("guide-title")).toBeVisible({ timeout: 540_000 });
  } catch (e) {
    problems.push(...(await errorTexts(page)));
    dump();
    throw e;
  }
  seconds.guideUntilReady = since(t2);
  problems.push(...(await errorTexts(page)));
  if (out) {
    // the guide as shown, every section open, for whoever reads the run
    const shown = await page.getByTestId("guide-dialog").evaluate((d) => {
      for (const el of d.querySelectorAll("details")) el.setAttribute("open", "");
      // biome-ignore lint/performance/useDomNodeTextContent: the guide is read as the lines of the rendered text
      return (d as HTMLElement).innerText;
    });
    writeFileSync(join(out, "phoneflow-guide.txt"), shown);
  }

  // the block "Skills while leveling" as shown: every stretch of levels names the Support Gems the engine chose for it
  known.firstLevels = await page.getByTestId("guide-dialog").evaluate((d) => {
    // a closed section shows only its heading: open them all (a run without E2E_OUT has not done so above)
    for (const el of d.querySelectorAll("details")) el.setAttribute("open", "");
    // biome-ignore lint/performance/useDomNodeTextContent: the block is read as the lines of the rendered text
    const lines = (d as HTMLElement).innerText.split("\n").map((l) => l.trim());
    const from = lines.indexOf("Skills while leveling");
    const to = lines.findIndex((l, i) => i > from && l.startsWith("From level"));
    return lines.slice(from, to + 3).filter((l) => l !== "" && l !== "\u2022");
  });
  dump();
  expect(
    (known.firstLevels as string[]).filter((l) => /^Levels? \d+ to \d+: /.test(l)),
    JSON.stringify(known.firstLevels),
  ).not.toEqual([]);
  for (const l of (known.firstLevels as string[]).filter((x) => /^Levels? \d+ to \d+: /.test(x)))
    expect(l, "a stretch of levels names its Support Gems").toMatch(/Support Gems: .+|No Support Gem yet\./);

  // Raging Spirits appear only when a Fire Spell is cast: the guide names the spell to cast, at a step and under "How to play"
  const triggerLines = await page
    .getByTestId("guide-dialog")
    .evaluate((d) => (d.textContent ?? "").match(/Cast [A-Z][A-Za-z' ]+ to trigger Raging Spirits/g));
  known.triggerLines = [...new Set(triggerLines ?? [])];
  // the build screen names the same skill as the guide's last step
  known.triggerOnScreen = await page.getByTestId("trigger-skill").textContent();
  dump();
  expect(known.triggerLines, "the guide names no skill that triggers Raging Spirits").not.toEqual([]);
  const onScreen = /^Trigger skill: (.+?) · /.exec(String(known.triggerOnScreen))?.[1];
  expect(known.triggerLines, String(known.triggerOnScreen)).toContain(
    `Cast ${onScreen} to trigger Raging Spirits`,
  );

  // under the step's "Cast X to trigger Y" line stands a card of its own with the Support Gems chosen for X; the screen names the gems of the last step
  const triggerName = String(onScreen);
  const cardGems = await page.getByTestId("guide-dialog").evaluate((d, name) => {
    // a closed section shows only its heading: open them all, then read the cards
    for (const el of d.querySelectorAll("details")) el.setAttribute("open", "");
    return [...d.querySelectorAll('[data-testid="guide-group"][data-role="trigger skill"]')]
      .filter((card) => card.getAttribute("data-skill") === name)
      .map((card) =>
        [...card.querySelectorAll('[data-testid="guide-group-gem"] .guide-group-gem-name')].map(
          (n) => n.textContent ?? "",
        ),
      );
  }, triggerName);
  // a new Support Gem of the main skill carries its number in the guide
  const gemNotes = await page.getByTestId("guide-group-gem-note").allTextContents();
  known.guideGemNotes = [...new Set(gemNotes)];
  expect(
    gemNotes.some((t) => /more damage/.test(t)),
    JSON.stringify(known.guideGemNotes),
  ).toBe(true);
  known.triggerGemLines = cardGems.map((g) => (g.length === 0 ? "none yet" : g.join(", ")));
  dump();
  expect(cardGems, `the guide's steps hold no card for the trigger skill ${triggerName}`).not.toEqual([]);
  const namesIn = (text: string): string[] =>
    /none yet/.test(text)
      ? []
      : text
          .split(",")
          .map((g) => g.trim())
          .filter((g) => g !== "");
  const lastGems = cardGems.at(-1) ?? [];
  const screenGems = namesIn(String(known.triggerOnScreen).split(" · Support Gems: ")[1] ?? "none yet");
  expect(screenGems, `${known.triggerOnScreen} against ${lastGems.join(", ")}`).toEqual(lastGems);

  // the last step that has numbers: its heading, its rows and its notes, read as shown
  const last = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('[data-testid="guide-section"]')];
    const withNumbers = sections.filter((s) => /Numbers/.test(s.textContent ?? ""));
    const el = withNumbers[withNumbers.length - 1] as HTMLElement;
    el.setAttribute("open", "");
    // the lists of a step are folded: open them, so that the rendered text holds the rows
    for (const fold of el.querySelectorAll("details.guide-fold")) fold.setAttribute("open", "");
    // biome-ignore lint/performance/useDomNodeTextContent: the rows are read as the lines of the rendered text
    return { heading: el.querySelector("summary")?.textContent ?? "", text: el.innerText };
  });
  const rows: Record<string, string> = {};
  const lines = last.text.split("\n").map((l) => l.trim());
  const at = lines.indexOf("Numbers");
  for (const line of lines.slice(at + 1)) {
    const m = /^(.+?):?\s+(-?[\d,]+%?)$/.exec(line);
    if (m) rows[(m[1] as string).replace(/:$/, "")] = m[2] as string;
    else if (/^[A-Z][a-z]+ [a-z ]+$/.test(line) && line !== "") break;
  }
  if (out) {
    await page.getByTestId("guide-dialog").evaluate((d) => {
      const sections = [...d.querySelectorAll('[data-testid="guide-section"]')];
      const w = sections.filter((s) => /Numbers/.test(s.textContent ?? ""));
      w[w.length - 1]?.scrollIntoView();
    });
    await page.screenshot({ path: join(out, "phoneflow-guide.png") });
  }

  // the block "Gear": visible, names slots, its check line names the three elements
  const gearSection = page
    .getByTestId("guide-section")
    .filter({ has: page.locator("summary", { hasText: /^Gear$/ }) });
  await expect(gearSection).toHaveCount(1);
  await gearSection.evaluate((el) => el.setAttribute("open", ""));
  await expect(gearSection).toBeVisible();
  // biome-ignore lint/performance/useDomNodeTextContent: the lines are read as the rendered text
  const gearText = await gearSection.evaluate((el) => (el as HTMLElement).innerText);
  const gearLines = gearText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const perSlot = gearLines.indexOf("Per slot");
  const resistances = gearLines.indexOf("Resistances");
  const slotLines = gearLines
    .slice(perSlot + 1, resistances)
    .filter((l) => /^[A-Z][A-Za-z0-9 ]+: /.test(l) && !/^(Look for|Also assumed): /.test(l));
  const checkLines = gearLines.slice(resistances + 1).filter((l) => /^(Fire|Cold|Lightning): /.test(l));
  if (out) {
    await gearSection.locator("> summary").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: join(out, "phoneflow-gear.png") });
  }
  expect(gearLines.some((l) => /^This is the gear of the last step, level \d+ /.test(l))).toBe(true);
  // what the tier means is folded under its own heading, closed
  const gearHow = gearSection.locator("details.guide-fold");
  await expect(gearHow).toHaveCount(1);
  await expect(gearHow.locator("> summary")).toHaveText("How this gear is chosen");
  // every step with numbers names the gear to look for at its own level
  const stepsWithoutGear = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="guide-section"]')]
      .filter((s) => /Numbers/.test(s.textContent ?? ""))
      .filter((s) => !/Gear to look for at this level/.test(s.textContent ?? ""))
      .map((s) => s.querySelector("summary")?.textContent ?? ""),
  );
  expect(stepsWithoutGear).toEqual([]);
  expect(slotLines.length, gearText).toBeGreaterThanOrEqual(5);
  expect(checkLines, gearText).toHaveLength(3);

  // "Your level": the guide marks the step the player is in and says what the character should have by now
  const levelField = page.getByTestId("guide-player-level");
  await levelField.fill("34");
  const hereSection = page.locator('[data-testid="guide-section"][data-here="true"]');
  await expect(hereSection).toHaveCount(1);
  await expect(hereSection.locator("> summary")).toContainText(", you are here");
  const whereSection = page
    .getByTestId("guide-section")
    .filter({ has: page.locator("summary", { hasText: /^Where you are$/ }) });
  await expect(whereSection).toHaveCount(1);
  // biome-ignore lint/performance/useDomNodeTextContent: the block is read as the lines of the rendered text
  const whereText = await whereSection.evaluate((el) => (el as HTMLElement).innerText);
  if (out) writeFileSync(join(out, "phoneflow-where.txt"), whereText);
  expect(whereText).toContain("You are at level 34.");
  expect(whereText).toMatch(/At level 34 a character has \d+ passive points/);
  // "Show on the tree": the step the player is in is drawn on the tree, named in a strip, and the guide comes back at that step
  // (a closed section hides its content: the button of "Where you are" stands in a section that is open at a level)
  const hereHeading = ((await hereSection.locator("> summary").textContent()) ?? "").trim();
  const showHere = whereSection.getByTestId("guide-step-show");
  await expect(showHere).toHaveCount(1);
  await whereSection.evaluate((el) => el.setAttribute("open", ""));
  await showHere.click();
  await expect(page.getByTestId("guide-dialog")).toBeHidden();
  const stepStrip = page.getByTestId("guide-step-strip");
  await expect(stepStrip).toBeVisible();
  const stripHeading = ((await page.getByTestId("guide-step-heading").textContent()) ?? "").trim();
  const stripCount = Number(await stepStrip.getAttribute("data-count"));
  const stripStep = Number(await stepStrip.getAttribute("data-step"));
  const shownNow = await page.evaluate(
    () =>
      (
        window as unknown as {
          __plannerStepView?: () => {
            step: number;
            now: number[];
            before: number;
            dimmed: number;
            box: { left: number; top: number; right: number; bottom: number } | null;
          } | null;
        }
      ).__plannerStepView?.() ?? null,
  );
  // the nodes of the step lie under the strip, above the floating buttons (search, undo, redo) and inside the width
  const area = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const strip = rect('[data-testid="guide-step-strip"]');
    const host = rect('[data-testid="canvas-host"]');
    const floating = rect(".float-actions");
    return {
      top: strip?.bottom ?? null,
      bottom: floating?.top ?? host?.bottom ?? null,
      left: host?.left ?? null,
      right: host?.right ?? null,
    };
  });
  known.stepViewArea = { area, box: shownNow?.box };
  expect(shownNow?.box, JSON.stringify(known.stepViewArea)).not.toBeNull();
  expect(shownNow?.box?.top).toBeGreaterThanOrEqual(area.top as number);
  expect(shownNow?.box?.bottom).toBeLessThanOrEqual(area.bottom as number);
  expect(shownNow?.box?.left).toBeGreaterThanOrEqual(area.left as number);
  expect(shownNow?.box?.right).toBeLessThanOrEqual(area.right as number);
  known.stepView = {
    area,
    box: shownNow?.box,
    heading: stripHeading,
    count: stripCount,
    step: stripStep,
    hook: shownNow && { ...shownNow, now: shownNow.now.length },
  };
  dump();
  if (out) await page.screenshot({ path: join(out, "phoneflow-stepview.png") });
  expect(stripHeading).toBe(hereHeading);
  expect(stripCount).toBeGreaterThan(0);
  expect(shownNow?.now.length).toBe(stripCount);
  expect(shownNow?.step).toBe(stripStep);
  expect(shownNow?.dimmed).toBeGreaterThan(0);
  await page.getByTestId("guide-step-back").click();
  await expect(page.getByTestId("guide-dialog")).toBeVisible();
  await expect(stepStrip).toHaveCount(0);
  await expect(page.locator('[data-testid="guide-section"][data-focus="true"] > summary')).toHaveText(
    hereHeading,
  );
  // without a level the marks are gone
  await levelField.fill("");
  await expect(hereSection).toHaveCount(0);
  await expect(whereSection).toHaveCount(0);

  // the header against the guide's last step, row by row, as shown
  const compared: Record<string, { header: string; guide: string | undefined }> = {};
  for (const [label, value] of Object.entries(first)) {
    // the header shows "%" on resistances in the unit; the guide prints the same text
    compared[label] = { header: value, guide: rows[label] };
  }
  const noteLines = last.text.split("\n").filter((l) => /more than/.test(l));

  if (out)
    writeFileSync(
      join(out, "phoneflow.json"),
      JSON.stringify(
        {
          seconds,
          statusTexts: created,
          gearTexts,
          header: first,
          strong,
          back,
          guideLastStep: last.heading,
          guideRows: rows,
          triggerLines: known.triggerLines,
          firstLevels: known.firstLevels,
          stepView: known.stepView,
          triggerOnScreen: known.triggerOnScreen,
          compared,
          problems,
          consoleErrors,
          noteLines,
          gearBlock: gearText,
        },
        null,
        2,
      ),
    );

  expect(noteLines).toEqual([]);
  // the tripwire: from one step to the next the damage never falls while the skill stays the same
  const facts = await guideSteps(page);
  known.guideSteps = facts;
  if (out) writeFileSync(join(out, "phoneflow-steps.json"), JSON.stringify(facts, null, 2));
  expect(facts.filter((s) => s.dps !== null).length).toBeGreaterThan(1);
  expect(damageFalls(facts), JSON.stringify(facts.map((s) => [s.heading, s.skill, s.dps]))).toEqual([]);
  for (const [label, c] of Object.entries(compared)) expect(c.guide, `${label}`).toBe(c.header);

  // 6. a restart of the app: the build comes back with the same numbers and nothing to choose again (`settled` fails on the
  // line "Gear and gems were chosen for an earlier tree")
  const tRestart = Date.now();
  await page.reload();
  await ready(page);
  await settled(page, problems);
  const restarted = await header(page);
  if (out)
    writeFileSync(
      join(out, "phoneflow-restart.json"),
      JSON.stringify({ seconds: since(tRestart), header: restarted, problems, consoleErrors }, null, 2),
    );
  expect(restarted).toEqual(back);
  expect(problems).toEqual([]);
  expect(consoleErrors).toEqual([]);

  // 7. the unique items, from the dialog "Assumed gear": find, wear the first item of the first group, check the header against the
  // row's announced change, take it off. What the section showed is kept for whoever reads the run.
  const uniques: Record<string, unknown> = {};
  const writeUniques = () => {
    if (!out) return;
    let file: Record<string, unknown> = {};
    try {
      file = JSON.parse(readFileSync(join(out, "phoneflow.json"), "utf8")) as Record<string, unknown>;
    } catch {
      // the file of the flow above is the base; without it the numbers stand alone
    }
    writeFileSync(join(out, "phoneflow.json"), JSON.stringify({ ...file, uniques }, null, 2));
  };
  const damageNow = async () =>
    Number(((await page.getByTestId("stat-TotalDPS-value").textContent()) ?? "").replace(/[^\d.]/g, ""));
  const before = await header(page);
  const damageBefore = await damageNow();
  await openSheet(page);
  await page.getByTestId("gear-view-open").click();
  await expect(page.getByTestId("gear-view")).toBeVisible();
  await expect(page.getByTestId("uniques-intro")).toBeVisible();
  const tFind = Date.now();
  await page.getByTestId("uniques-find").click();
  const rowsShown = page.getByTestId("unique-row").first();
  const none = page.getByTestId("uniques-none");
  const stopped = page.getByTestId("uniques-note");
  await expect(rowsShown.or(none).or(stopped)).toBeVisible({ timeout: 540_000 });
  uniques.jobSeconds = since(tFind);
  const sectionText = async () =>
    page.getByTestId("uniques").evaluate((el) => {
      for (const d of el.querySelectorAll("details")) d.setAttribute("open", "");
      // biome-ignore lint/performance/useDomNodeTextContent: the section is read as the lines of the rendered text
      return (el as HTMLElement).innerText;
    });
  uniques.shown = await sectionText();
  if (out) {
    writeFileSync(join(out, "phoneflow-uniques.txt"), String(uniques.shown));
    await page.getByTestId("uniques").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, "phoneflow-uniques.png") });
  }
  writeUniques();
  await expect(stopped, String(uniques.shown)).toHaveCount(0);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  const firstGroup = page.getByTestId("unique-group").first();
  if ((await firstGroup.count()) > 0) {
    const row = firstGroup.getByTestId("unique-row").first();
    const announced = ((await row.getByTestId("unique-damage").textContent()) ?? "").trim();
    // biome-ignore lint/performance/useDomNodeTextContent: the row is read as the lines of the rendered text
    uniques.wornRow = (await row.evaluate((el) => (el as HTMLElement).innerText)).replace(/\n+/g, " | ");
    uniques.announced = announced;
    const tWear = Date.now();
    await row.getByTestId("unique-wear").click();
    await expect(page.getByTestId("gear-view-busy")).toBeVisible({ timeout: 60_000 });
    uniques.wearTexts = await page.getByTestId("gear-view-busy-text").textContent();
    await expect(page.getByTestId("gear-view-busy")).toHaveCount(0, { timeout: 540_000 });
    await expect(page.getByTestId("gear-view-error")).toHaveCount(0);
    await settled(page, problems);
    uniques.wearSeconds = since(tWear);
    const damageAfter = await damageNow();
    uniques.damageBefore = damageBefore;
    uniques.damageAfter = damageAfter;
    uniques.headerWorn = await header(page);
    // the piece list names the item and offers to take it off
    const worn = page.getByTestId("unique-worn");
    await expect(worn).toHaveCount(1);
    // biome-ignore lint/performance/useDomNodeTextContent: the piece is read as the lines of the rendered text
    uniques.pieceList = await worn.evaluate((el) => (el.parentElement as HTMLElement).innerText);
    if (out) await page.screenshot({ path: join(out, "phoneflow-uniques-worn.png") });
    writeUniques();
    // the header's change equals the row's, within the rounding of the two texts
    const real = (damageAfter / damageBefore - 1) * 100;
    const said = announced.includes("about the same") ? 0 : Number(announced.replace(/[^\d.+-]/g, ""));
    const slack =
      100 * (0.5 / damageBefore + 0.5 / damageAfter) + (announced.includes("about the same") ? 0.5 : 0.06);
    uniques.headerChange = Math.round(real * 100) / 100;
    expect(Math.abs(real - said), `${announced} against ${real.toFixed(2)} %`).toBeLessThanOrEqual(slack);
    // taking it off brings back the numbers
    const tOff = Date.now();
    await page.getByTestId("unique-off").first().click();
    await expect(page.getByTestId("gear-view-busy")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("gear-view-busy")).toHaveCount(0, { timeout: 540_000 });
    await settled(page, problems);
    uniques.offSeconds = since(tOff);
    await expect(page.getByTestId("unique-worn")).toHaveCount(0);
    expect(await header(page)).toEqual(before);
  } else {
    uniques.note = "no group with an item to wear";
  }
  writeUniques();
  expect(problems).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
