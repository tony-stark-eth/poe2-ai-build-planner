import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { action, allocatedIds, N, nodePoint, openMore, ready, serveFixture } from "./support";

// The leveling guide dialog, with a scripted engine and a scripted guide: the fake engine cannot calculate a real guide, so
// the page's test hook `__plannerGuide` stands in for `makeGuide` (its progress, its wait and its answer are the test's).
// Screenshots go to this directory when it is set (outside the repository). Every name here is invented.
const out = process.env.E2E_OUT;

async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const stats = (dps: number) => ({
      TotalDPS: dps,
      CombinedDPS: 0,
      AverageDamage: 0,
      Life: 4321,
      Mana: 812,
      EnergyShield: 150,
      Spirit: 100,
      TotalEHP: 123456,
      Armour: 2500,
      Evasion: 900,
      FireResist: 75,
      ColdResist: 75,
      LightningResist: -10,
      ChaosResist: 0,
      Str: 0,
      Dex: 0,
      Int: 0,
      Ward: 0,
      ReqStr: 0,
      ReqDex: 0,
      ReqInt: 0,
      SpiritUnreserved: 100,
    });
    const toCode = async (xml: string): Promise<string> => {
      const zip = new CompressionStream("deflate");
      const writer = zip.writable.getWriter();
      void writer.write(new TextEncoder().encode(xml));
      void writer.close();
      const bytes = new Uint8Array(await new Response(zip.readable).arrayBuffer());
      return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
    };
    const skill = (name: string) => ({
      id: `Skill${name.replace(/\W/g, "")}`,
      name,
      gemType: "Attack",
      tags: ["Melee"],
      weaponTypes: [],
      minLevel: 1,
      attribute: "str",
    });
    const skills = [skill("Alpha Slash")];
    const none = { extra: 0, freeNodes: [] };
    const pool = {
      size: 2,
      async loadBuild() {
        return {
          status: "ok",
          value: {
            className: "Tester",
            ascendancyName: "",
            level: 40,
            nodes: [],
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: [{ index: 1, label: "Alpha Slash", enabled: true, skills: ["Alpha Slash"] }],
            mainSkillGroup: 1,
            stats: stats(1000),
            points: none,
          },
        };
      },
      async listSkills() {
        return skills;
      },
      async usableSkills() {
        return skills.map((s) => s.id);
      },
      async createBuildCode(request: { className: string; level: number }) {
        const xml = `<PathOfBuilding2><Build className="${request.className}" level="${request.level}" main="1"/></PathOfBuilding2>`;
        return {
          status: "ok",
          value: {
            code: await toCode(xml),
            gear: [],
            gearTier: "typical",
            supports: [],
            skillDisabled: null,
          },
        };
      },
      async setTree(tree: { nodes: number[] }) {
        return {
          status: "ok",
          value: { stats: stats(1000 + tree.nodes.length), unknownNodes: [], points: none },
        };
      },
      async setMainSkill(index: number) {
        return { status: "ok", value: stats(index * 500) };
      },
      async uncounted() {
        return { status: "ok", value: [] };
      },
      async exportBuild() {
        return "<PathOfBuilding2/>";
      },
      // what makes Optimise available
      async evaluateMany(candidates: unknown[]) {
        return { status: "ok", value: candidates.map(() => stats(1000)) };
      },
      async nodePower() {
        return {
          status: "ok",
          value: { base: stats(1000), power: {}, attributes: { strength: 0, dexterity: 0, intelligence: 0 } },
        };
      },
      async powerGroups() {
        return { status: "ok", value: [] };
      },
      // the unique-item job, only when the test switches it on (else the job fails at once, which the dialog does not show):
      // one item in one place, held until the test releases it
      rankUniques(options: { onProgress?: (done: number, total: number) => void }) {
        const w = window as unknown as Record<string, unknown>;
        if (!w.__uniquesOn) return null;
        return (async () => {
          options.onProgress?.(3, 7);
          if (w.__uniquesHold)
            await new Promise<void>((release) => {
              w.__uniquesRelease = release;
            });
          const item = (name: string, slot: string, damageChange: number) => ({
            name: `${name}, Invented Base`,
            base: "Invented Base",
            slot,
            levelRequirement: 10,
            damageChange,
            survivalChange: 0,
            unmetAttributes: [],
            notCalculated: [],
            grantsSkill: null,
            costsSurvival: false,
            league: null,
            variant: null,
          });
          return {
            status: "ok",
            value: {
              total: 50,
              skipped: { unreleased: 0, race: 0, classRestricted: 0 },
              slots: [
                { slot: "Helmet", candidates: [item("Item A", "Helmet", 0.2)] },
                { slot: "Gloves", candidates: [item("Item B", "Gloves", 0.3)] },
              ],
            },
          };
        })();
      },
      async fitOnHelper(request: { uniques?: Array<{ slot: string; name: string }> }) {
        const wear = request.uniques?.at(-1);
        const better = wear?.slot === "Helmet";
        const fitted = { ...stats(better ? 1200 : 1500), TotalEHP: better ? 129629 : 98764.8 };
        return {
          status: "ok",
          value: {
            skillDisabled: null,
            stats: fitted,
            gearCheck: [],
            uniques: [
              {
                slot: wear?.slot,
                name: wear?.name,
                base: "Invented Base",
                levelRequirement: 10,
                worn: true,
                notCalculated: ["An invented line the numbers leave out."],
                grantsSkill: null,
                unmetAttributes: [],
              },
            ],
          },
        };
      },
    };
    (window as unknown as Record<string, unknown>).__plannerEngine = async (
      onProgress: (p: unknown) => void,
    ) => {
      onProgress("start");
      return pool;
    };

    // The scripted guide: it waits for the test to release it (or for Cancel), then answers with a small invented guide.
    const node = (id: number, name: string, kind = "notable") => ({ id, name, kind });
    const helper = (id: string, name: string, role: string, spirit: number) => ({
      id,
      name,
      role,
      gemLevel: 3,
      spirit,
    });
    const buff = helper("HelperBuff", "Invented Buff", "buff", 100);
    const curse = helper("HelperCurse", "Invented Curse", "curse", 0);
    const helpersOf = [[buff], [buff], [buff, curse]];
    const section = (
      label: string,
      level: number,
      passive: number,
      nodes: { id: number; name: string }[],
      index: number,
    ) => ({
      label,
      level,
      points: { passive, ascendancy: 0 },
      spent: { passive, ascendancy: 0 },
      passiveNodes: nodes,
      ascendancyNodes: [],
      answer: {
        gemLevel: Math.ceil(level / 6),
        skillUsable: true,
        supports: [{ id: "SupportOne", name: "Support One", tier: 1 }],
        supportsAdded: [],
        supportsRemoved: [],
        helpers: helpersOf[index],
        helpersNew: index === 2 ? [curse] : [],
        helpersGone: [],
        stats: stats(1000 * level),
        gear: [],
      },
      questRewards: [],
      resistancePenalty: null,
      notes: [],
    });
    const guide = {
      header: {
        format: 3,
        gameVersion: "0.0.1",
        pobCommit: "pob0000",
        upstreamCommit: "up00000",
        rulesId: "aaaabbbbccccdddd",
        campaignId: null,
        inputId: "0123456789abcdef",
        className: "Tester",
        ascendancyName: "",
        skill: { id: "SkillAlphaSlash", name: "Alpha Slash" },
        level: 40,
        gearTier: "typical",
        excludedSupports: [],
        goal: "Damage",
        helpers: true,
        excludedHelpers: [],
      },
      assumptions: ["The gear is assumed, not yours.", "Invented assumption."],
      sections: [
        section("End of Act 1", 12, 6, [node(101, "Left One"), node(102, "Left Two")], 0),
        section(
          "End of Act 2",
          24,
          12,
          [node(103, "Right One"), node(104, "A node with a very long name that must wrap")],
          1,
        ),
        section("End of Act 3", 40, 20, [node(106, "Target Notable")], 2),
      ],
      notOrdered: [node(107, "Odd Keystone")],
      // what a character has at each level 1 to 40: 0 to level 9, then 1, 2, 3, 4 and 5 points from levels 10, 12, 20, 24 and 40
      pointsByLevel: Array.from({ length: 40 }, (_, i) => ({
        passive: [10, 12, 20, 24, 40].filter((from) => i + 1 >= from).length,
        ascendancy: 0,
      })),
      howToPlay: [
        {
          id: "HelperBuff",
          name: "Invented Buff",
          role: "buff",
          spirit: 100,
          sentence: "Switch it on once; it stays on and reserves Spirit.",
          description: "Invented description of the buff.",
        },
        {
          id: "HelperCurse",
          name: "Invented Curse",
          role: "curse",
          spirit: 0,
          sentence: "Cast it on the enemies before you attack.",
          description: null,
        },
        {
          id: "SkillAlphaSlash",
          name: "Alpha Slash",
          role: "main",
          spirit: 0,
          sentence: "Your main damage skill.",
          description: "Invented description of the main skill.",
        },
      ],
    };
    const w = window as unknown as Record<string, unknown>;
    w.__guideRuns = 0;
    w.__plannerGuide = async (options: {
      signal?: AbortSignal;
      onProgress?: (p: { phase: string; done: number; total: number }) => void;
    }) => {
      w.__guideRuns = (w.__guideRuns as number) + 1;
      options.onProgress?.({ phase: "order", done: 0, total: 0 });
      options.onProgress?.({ phase: "checkpoints", done: 1, total: 3 });
      if (w.__guideHold) {
        await new Promise<void>((release) => {
          w.__guideRelease = release;
          options.signal?.addEventListener("abort", () => release());
        });
      }
      if (options.signal?.aborted) return { status: "aborted" };
      return { status: "ok", guide, order: { evaluations: 0, refused: 0, fallbacks: 0 } };
    };
  });
}

async function holdGuide(page: Page, hold: boolean) {
  await page.evaluate((hold) => {
    (window as unknown as Record<string, unknown>).__guideHold = hold;
  }, hold);
}

async function releaseGuide(page: Page) {
  await page.evaluate(() => (window as unknown as { __guideRelease?: () => void }).__guideRelease?.());
}

async function openPage(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
  await page.getByTestId("newbuild-class").selectOption({ label: "Tester" });
  await page.getByTestId("newbuild-level").fill("40");
  await page.getByTestId("newbuild-skill").filter({ hasText: "Alpha Slash" }).click();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

const phoneFormat = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 640;

async function showGuide(page: Page) {
  if (phoneFormat(page)) {
    await openMore(page);
    await page.getByTestId("guide-more").click();
  } else await page.getByTestId("guide-open").click();
  await expect(page.getByTestId("guide-dialog")).toBeVisible();
}

async function clickNode(page: Page, id: number) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

async function shot(target: Page | Locator, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await target.screenshot({ path: join(out, name) });
}

const dialog = (page: Page) => page.getByTestId("guide-dialog");

async function uniquesJob(page: Page, hold: boolean) {
  await page.evaluate((hold) => {
    const w = window as unknown as Record<string, unknown>;
    w.__uniquesOn = true;
    w.__uniquesHold = hold;
  }, hold);
}

interface StepFacts {
  step: number;
  now: number[];
  before: number;
  dimmed: number;
  box: { left: number; top: number; right: number; bottom: number } | null;
}

/** The nodes of the step lie inside the tree area: under the strip, above the floating buttons, inside the width. */
async function expectStepInArea(page: Page) {
  await expect
    .poll(
      async () => {
        const facts = await stepFacts(page);
        const strip = await page.getByTestId("guide-step-strip").boundingBox();
        const host = await page.getByTestId("canvas-host").boundingBox();
        const floating = (await page.locator(".float-actions").count())
          ? await page.locator(".float-actions").boundingBox()
          : null;
        const box = facts?.box;
        if (!box || !strip || !host) return "no box";
        const limit = floating ? floating.y : host.y + host.height;
        const problems = [
          box.top >= strip.y + strip.height
            ? ""
            : `top ${box.top} under the strip's bottom ${strip.y + strip.height}`,
          box.bottom <= limit ? "" : `bottom ${box.bottom} below ${limit}`,
          box.left >= host.x ? "" : `left ${box.left}`,
          box.right <= host.x + host.width ? "" : `right ${box.right}`,
        ].filter((x) => x !== "");
        return problems.join("; ");
      },
      { timeout: 10_000 },
    )
    .toBe("");
}

const stepFacts = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __plannerStepView?: () => StepFacts | null }).__plannerStepView?.() ?? null,
  );

/** The step view of the guide on the tree: the same course on a wide and on a narrow screen. */
async function stepViewCourse(page: Page, width: number) {
  const touch = width <= 640;
  await openPage(page);
  await showGuide(page);
  await page.getByTestId("guide-make").click();
  const sections = page.getByTestId("guide-section");
  await expect(sections).toHaveCount(6);
  // the steps with nodes have the button, the other blocks have none
  await expect(page.getByTestId("guide-step-show")).toHaveCount(3);
  await expect(sections.nth(0).getByTestId("guide-step-show")).toHaveCount(0);
  expect(await stepFacts(page)).toBeNull();
  await sections.nth(1).locator("> summary").click();
  await sections.nth(1).getByTestId("guide-step-show").click();
  await expect(dialog(page)).toBeHidden();
  const strip = page.getByTestId("guide-step-strip");
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute("data-step", "0");
  await expect(strip).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("guide-step-heading")).toHaveText("End of Act 1 (level 12)");
  await expect(page.getByTestId("guide-step-points")).toHaveText("2 points");
  const first = await stepFacts(page);
  expect(first).toMatchObject({ step: 0, now: [N.A1, N.A2], before: 0 });
  await expectStepInArea(page);
  expect(first?.dimmed).toBeGreaterThan(0);
  // nothing runs outside the screen
  const box = await strip.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  // on a phone the assumed-gear rows and the node value row step aside for the tree, and come back
  if (touch) {
    await expect(page.getByTestId("gear-note")).toBeHidden();
    await expect(page.getByTestId("heat-control")).toBeHidden();
  } else await expect(page.getByTestId("gear-note")).toBeVisible();
  await shot(page, `guide-step-view-${touch ? "phone" : "desktop"}.png`);

  // the way on and back, and the ends
  const prev = page.getByTestId("guide-step-prev");
  const next = page.getByTestId("guide-step-next");
  await expect(prev).toBeDisabled();
  await next.click();
  await expect(strip).toHaveAttribute("data-step", "1");
  expect(await stepFacts(page)).toMatchObject({ step: 1, now: [N.B1, N.B2], before: 2 });
  await next.click();
  await expect(strip).toHaveAttribute("data-step", "2");
  await expect(strip).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("guide-step-points")).toHaveText("1 point");
  expect(await stepFacts(page)).toMatchObject({ step: 2, now: [N.T], before: 4 });
  await expectStepInArea(page);
  await expect(next).toBeDisabled();
  await prev.click();
  await expect(strip).toHaveAttribute("data-step", "1");
  await next.click();

  // a tap on a node shows it and changes nothing in the build
  const before = await allocatedIds(page);
  const at = await nodePoint(page, N.T);
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  expect(await allocatedIds(page)).toEqual(before);
  expect(await stepFacts(page)).toMatchObject({ step: 2 });

  // back to the guide: the dialog opens with this step open
  await page.getByTestId("guide-step-back").click();
  await expect(dialog(page)).toBeVisible();
  await expect(strip).toHaveCount(0);
  expect(await stepFacts(page)).toBeNull();
  await expect(sections.nth(3)).toHaveAttribute("open", "");
  await expect(sections.nth(1)).not.toHaveAttribute("open", "");
  await expect(sections.nth(3).locator("> summary")).toHaveText("End of Act 3 (level 40)");

  // close gives the plain tree back
  await sections.nth(3).getByTestId("guide-step-show").click();
  await expect(strip).toHaveAttribute("data-step", "2");
  await page.getByTestId("guide-step-close").click();
  await expect(strip).toHaveCount(0);
  expect(await stepFacts(page)).toBeNull();
  expect(await page.evaluate(() => window.__planner?.dimmedNodes())).toBe(0);
  expect(await allocatedIds(page)).toEqual(before);
  await expect(page.getByTestId("gear-note")).toBeVisible();
}

test.describe("leveling guide, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("says what it does, makes nothing by itself and shows the progress of a run", async ({ page }) => {
    await openPage(page);
    await expect(page.getByTestId("guide-more")).toHaveCount(0);
    await showGuide(page);
    await expect(page.getByRole("heading", { name: "Leveling guide" })).toBeVisible();
    await expect(page.getByTestId("guide-intro")).toContainText("A step-by-step plan from level 1");
    await expect(page.getByTestId("guide-make")).toBeEnabled();
    expect(await page.evaluate(() => (window as unknown as { __guideRuns: number }).__guideRuns)).toBe(0);
    await shot(dialog(page), "guide-empty-desktop.png");

    await holdGuide(page, true);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-progress")).toBeVisible();
    await expect(page.getByTestId("guide-progress-text")).toHaveText("Calculating step 2 of 3");
    await shot(dialog(page), "guide-running-desktop.png");
    await releaseGuide(page);
    await expect(page.getByTestId("guide-section").first()).toBeVisible();
    await expect(page.getByTestId("guide-progress")).toHaveCount(0);
  });

  test("shows the sections, the first open, and the technical part collapsed at the end", async ({
    page,
  }) => {
    await openPage(page);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    const sections = page.getByTestId("guide-section");
    // "At a glance", three acts and the nodes that are not placed
    await expect(sections).toHaveCount(6);
    await expect(page.getByTestId("guide-title")).toHaveText("Leveling guide: Tester, Alpha Slash");
    // the block at the top comes first, is open, and answers what to play and how strong it gets
    await expect(sections.nth(0).locator("> summary")).toHaveText("At a glance");
    await expect(sections.nth(0)).toHaveAttribute("open", "");
    await expect(sections.nth(0)).toContainText("You play: Alpha Slash as Tester");
    await expect(sections.nth(0)).toContainText("effective hit points");
    await expect(sections.nth(1)).not.toHaveAttribute("open", "");
    await expect(sections.nth(1)).toContainText("Left One");
    // each skill with its Support Gems is a card; a helper skill is a card of its own
    const cards = (n: number) => sections.nth(n).getByTestId("guide-group");
    await expect(cards(1).first()).toContainText("Alpha Slash");
    await expect(cards(1).first()).toContainText("main skill");
    await expect(cards(1).first().getByTestId("guide-group-gem").first()).toContainText("Support One");
    await expect(cards(1).first().getByTestId("guide-group-gem").first()).toContainText("tier 1");
    await expect(cards(1).filter({ hasText: "Invented Buff" })).toContainText(
      "helper skill: buff, Spirit 100",
    );
    // an unchanged list is written out again
    await expect(cards(2).filter({ hasText: "Invented Buff" })).toHaveCount(1);
    const curse = cards(3).filter({ hasText: "Invented Curse" });
    await expect(curse).toContainText("helper skill: curse");
    await expect(curse.locator(".guide-new")).toHaveText("new");
    const howTo = sections.nth(5);
    await expect(howTo.locator("> summary")).toHaveText("How to play");
    await expect(howTo).toContainText("This order follows from what each skill does");
    await expect(howTo).toContainText("Path of Building says: Invented description of the buff.");
    await expect(howTo).toContainText("Alpha Slash (main): Your main damage skill.");
    await sections.nth(2).locator("> summary").click();
    await expect(sections.nth(2)).toHaveAttribute("open", "");
    await expect(sections.nth(2)).toContainText("A node with a very long name that must wrap");
    const about = page.getByTestId("guide-about");
    await expect(about).not.toHaveAttribute("open", "");
    await expect(about.locator("> summary")).toHaveText("About this guide");
    await about.locator("> summary").click();
    await expect(about).toContainText("Rules id: aaaabbbbccccdddd");
    await expect(about).toContainText("Invented assumption.");
    // the technical part is last
    await expect(page.getByTestId("guide-body").locator("details").last()).toHaveAttribute(
      "data-testid",
      "guide-about",
    );
    await about.locator("> summary").click();
    await page.getByTestId("guide-body").evaluate((el) => {
      el.scrollTop = 0;
    });
    await shot(dialog(page), "guide-ready-desktop.png");
  });

  test("measures the unique items once the guide is ready: a status line, then the block, also in the copied text", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openPage(page);
    await uniquesJob(page, true);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-section").first()).toBeVisible();
    // the job started by itself; the line stands where the block will be, and the guide is not stale and was made once
    await expect(page.getByTestId("guide-uniques-progress")).toHaveText("Measuring unique items: 3 of 7");
    await expect(page.getByTestId("guide-stale")).toHaveCount(0);
    await expect(page.getByTestId("guide-section")).toHaveCount(6);
    expect(await page.evaluate(() => (window as unknown as { __guideRuns: number }).__guideRuns)).toBe(1);
    await page.evaluate(() => (window as unknown as { __uniquesRelease?: () => void }).__uniquesRelease?.());
    await expect(page.getByTestId("guide-uniques-progress")).toHaveCount(0);
    const block = page.getByTestId("guide-section").filter({ hasText: "Unique items worth looking for" });
    await expect(block).toHaveCount(1);
    await expect(block.locator("> summary")).toHaveText("Unique items worth looking for");
    await block.locator("> summary").click();
    await expect(block).toContainText("This build does not need any of them.");
    await expect(block).toContainText("Better than the assumed piece");
    await expect(block).toContainText(
      "Helmet: Item A, Invented Base (from level 10): +20 % damage, +5 % survival",
    );
    await expect(block).toContainText("Not in the numbers: An invented line the numbers leave out.");
    await expect(block).toContainText("More damage, less survival");
    await expect(block).toContainText(
      "Gloves: Item B, Invented Base (from level 10): +50 % damage, -20 % survival",
    );
    // it comes before "How to play", and neither the guide nor the build was made again
    const headings = await page.getByTestId("guide-section").locator("> summary").allTextContents();
    expect(headings.indexOf("Unique items worth looking for")).toBe(headings.indexOf("How to play") - 1);
    await expect(page.getByTestId("guide-stale")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __guideRuns: number }).__guideRuns)).toBe(1);
    await shot(dialog(page), "guide-uniques-desktop.png");
    await page.getByTestId("guide-copy").click();
    await expect(page.getByTestId("guide-copy")).toHaveText("Copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("## Unique items worth looking for");
    expect(copied).toContain("Helmet: Item A, Invented Base (from level 10): +20 % damage, +5 % survival");
  });

  test("marks the step of the player's level, collapses the earlier ones and keeps the level over a reload", async ({
    page,
  }) => {
    await openPage(page);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    const sections = page.getByTestId("guide-section");
    const level = page.getByTestId("guide-player-level");
    await expect(sections).toHaveCount(6);
    await expect(level).toHaveValue("");
    // no level: no marks, the first section open
    await expect(sections.nth(0).locator("> summary")).toHaveText("At a glance");
    await expect(sections.nth(1).locator("> summary")).toHaveText("End of Act 1 (level 12)");
    await level.fill("30");
    await expect(sections).toHaveCount(7);
    await expect(sections.nth(1).locator("> summary")).toHaveText("Where you are");
    await expect(sections.nth(1)).toHaveAttribute("open", "");
    await expect(sections.nth(1)).toContainText("You are at level 30.");
    await expect(sections.nth(1)).toContainText("This is step 3 of 3.");
    await expect(sections.nth(1)).toContainText("none of this step's 1 passive node");
    const later = page.getByTestId("guide-where-later");
    await expect(later).toContainText("Level 40: Target Notable");
    await expect(sections.nth(2).locator("> summary")).toHaveText("End of Act 1 (level 12), behind you");
    await expect(sections.nth(2)).not.toHaveAttribute("open", "");
    await expect(sections.nth(3).locator("> summary")).toHaveText("End of Act 2 (level 24), behind you");
    await expect(sections.nth(3)).not.toHaveAttribute("open", "");
    await expect(sections.nth(4).locator("> summary")).toHaveText("End of Act 3 (level 40), you are here");
    await expect(sections.nth(4)).toHaveAttribute("open", "");
    await shot(dialog(page), "guide-where-later-desktop.png");
    await level.fill("20");
    await expect(later).toContainText("Level 24: A node with a very long name that must wrap");
    await level.fill("30");
    await expect(later).toContainText("Level 40: Target Notable");
    // a tap opens an earlier step
    await sections.nth(2).locator("> summary").click();
    await expect(sections.nth(2)).toHaveAttribute("open", "");
    await shot(dialog(page), "guide-you-are-here-desktop.png");
    // the level is kept with the build
    await page.waitForTimeout(500);
    await page.reload();
    await ready(page);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-player-level")).toHaveValue("30");
    await expect(page.getByTestId("guide-section").nth(4).locator("> summary")).toHaveText(
      "End of Act 3 (level 40), you are here",
    );
    // emptying the field takes the marks away
    await page.getByTestId("guide-player-level").fill("");
    await expect(page.getByTestId("guide-section")).toHaveCount(6);
    await expect(page.getByTestId("guide-section").nth(1).locator("> summary")).toHaveText(
      "End of Act 1 (level 12)",
    );
    await expect(page.getByTestId("guide-where-later")).toHaveCount(0);
    // a level out of range is not taken: leaving the field shows the level in force
    await page.getByTestId("guide-player-level").fill("30");
    await expect(page.getByTestId("guide-section").nth(1)).toContainText("You are at level 30.");
    await page.getByTestId("guide-player-level").fill("999");
    await page.getByTestId("guide-player-level").blur();
    await expect(page.getByTestId("guide-player-level")).toHaveValue("30");
  });

  test("copies the text and saves a PDF", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openPage(page);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-copy")).toBeVisible();
    await page.getByTestId("guide-copy").click();
    await expect(page.getByTestId("guide-copy")).toHaveText("Copied");
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text.startsWith("# Leveling guide")).toBe(true);
    await expect(page.getByTestId("guide-copy")).toHaveText("Copy as text", { timeout: 5000 });

    const download = page.waitForEvent("download");
    await page.getByTestId("guide-pdf").click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("leveling-guide-tester-alpha-slash.pdf");
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    await expect(page.getByTestId("guide-pdf-note")).toHaveText("Saved");
  });

  test("shows a step on the tree, with a strip, and ends when the build changes", async ({ page }) => {
    await stepViewCourse(page, 1280);
    // another level is another build: the view ends and the plain tree is back
    await showGuide(page);
    await page.getByTestId("guide-section").nth(1).locator("> summary").click();
    await page.getByTestId("guide-section").nth(1).getByTestId("guide-step-show").click();
    await expect(page.getByTestId("guide-step-strip")).toBeVisible();
    // the dialog closes a moment after the strip shows and takes the focus back with it: type only once it is gone
    await expect(dialog(page)).toBeHidden();
    await page.getByTestId("level-input").fill("41");
    await page.getByTestId("level-input").press("Tab");
    await expect(page.getByTestId("guide-step-strip")).toHaveCount(0);
    expect(await page.evaluate(() => window.__planner?.dimmedNodes())).toBe(0);
  });

  test("Cancel stops a run and goes back to the start", async ({ page }) => {
    await openPage(page);
    await showGuide(page);
    await holdGuide(page, true);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-progress")).toBeVisible();
    await page.getByTestId("guide-cancel").click();
    await expect(page.getByTestId("guide-make")).toBeVisible();
    await expect(page.getByTestId("guide-progress")).toHaveCount(0);
  });

  test("says when the build changed, keeps the old guide readable and makes it again", async ({ page }) => {
    await openPage(page);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-section").first()).toBeVisible();
    await expect(page.getByTestId("guide-stale")).toHaveCount(0);
    await page.getByTestId("guide-close").click();
    await expect(dialog(page)).toBeHidden();
    await clickNode(page, N.A1);
    await page.getByTestId("guide-open").click();
    await expect(page.getByTestId("guide-stale")).toContainText(
      "The build changed since this guide was made.",
    );
    await expect(page.getByTestId("guide-section").nth(1)).toContainText("Left One");
    await page.getByTestId("guide-again").click();
    await expect(page.getByTestId("guide-stale")).toHaveCount(0);
    await expect(page.getByTestId("guide-section").first()).toBeVisible();
  });

  test("Optimise does not search while the guide is made, and the guide waits for a running search", async ({
    page,
  }) => {
    await openPage(page);
    await showGuide(page);
    await holdGuide(page, true);
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-progress")).toBeVisible();
    await page.getByTestId("guide-close").click();
    // a new build opens the Optimise panel by itself
    if (!(await page.getByTestId("optimise-start").isVisible()))
      await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-notice")).toContainText("The leveling guide is being made.");
    await page.getByTestId("optimise-notice-close").click();
    await page.getByTestId("guide-open").click();
    await page.getByTestId("guide-cancel").click();
    await expect(page.getByTestId("guide-make")).toBeEnabled();
  });
});

test.describe("leveling guide, phone", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true, isMobile: true });

  test("opens from the More sheet and reads on a narrow screen", async ({ page }) => {
    await openPage(page);
    // the guide has its own button next to Optimise, and the More sheet keeps an entry
    await expect(page.getByTestId("guide-open")).toBeVisible();
    await openMore(page);
    await expect(page.getByTestId("guide-more")).toBeVisible();
    await shot(page, "guide-more-phone.png");
    await page.getByTestId("guide-more").click();
    await expect(dialog(page)).toBeVisible();
    await page.getByTestId("guide-make").click();
    await expect(page.getByTestId("guide-section").first()).toBeVisible();
    await expect(page.getByTestId("guide-copy")).toBeVisible();
    await expect(page.getByTestId("guide-pdf")).toBeVisible();
    // nothing runs outside the screen
    const box = await dialog(page).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(448);
    const scrollWidth = await page
      .getByTestId("guide-body")
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(scrollWidth).toBeLessThanOrEqual(0);
    await page.getByTestId("guide-section").nth(2).locator("> summary").click();
    await expect(page.getByTestId("guide-section").nth(2).getByTestId("guide-group").nth(1)).toContainText(
      "Invented Buff",
    );
    await page.getByTestId("guide-section").nth(5).locator("> summary").click();
    await expect(page.getByTestId("guide-section").nth(5)).toContainText("Path of Building says");
    const wide = await page.getByTestId("guide-body").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await shot(page, "guide-ready-phone.png");
    await page.getByTestId("guide-close").click();
    await expect(dialog(page)).toBeHidden();
  });
});

for (const width of [390, 1280]) {
  test.describe(`leveling guide, where card at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: width < 600, isMobile: width < 600 });

    test("lists what is still ahead without scrolling sideways", async ({ page }) => {
      await openPage(page);
      await showGuide(page);
      await page.getByTestId("guide-make").click();
      await page.getByTestId("guide-player-level").fill("20");
      await expect(page.getByTestId("guide-where-later")).toContainText(
        "Level 24: A node with a very long name that must wrap",
      );
      const card = page.getByTestId("guide-where-card");
      const fontSize = await page
        .getByTestId("guide-where-later")
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      expect(fontSize).toBeGreaterThanOrEqual(12);
      const wide = await page.getByTestId("guide-body").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(wide).toBeLessThanOrEqual(0);
      await shot(card, `guide-where-card-${width}.png`);
    });
  });
}

test.describe("leveling guide step view, narrow", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("shows a step on the tree at 390 pixels", async ({ page }) => {
    await stepViewCourse(page, 390);
  });
});

/** The step bar and the folds of a step: the same course on a wide and on a narrow screen. */
async function stepBarCourse(page: Page, shotName: string) {
  await openPage(page);
  await showGuide(page);
  await page.getByTestId("guide-make").click();
  const sections = page.getByTestId("guide-section");
  await expect(sections).toHaveCount(6);
  const bar = page.getByTestId("guide-stepbar");
  const name = page.getByTestId("guide-bar-name");
  const prev = page.getByTestId("guide-bar-prev");
  const next = page.getByTestId("guide-bar-next");
  const stepSection = (n: number) => page.locator(`details.guide-section[data-step="${n}"]`);
  await expect(bar).toBeVisible();
  // the buttons are big enough to tap
  for (const b of [prev, next]) {
    const box = await b.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await expect(name).toHaveText("End of Act 1");
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  // the steps are the sections with a step number; the bar names the step whose section is open
  const count = await page.locator("details.guide-section[data-step]").count();
  expect(count).toBeGreaterThanOrEqual(3);
  const nameIs = async (n: number) => {
    await expect(page.getByTestId("guide-stepbar")).toHaveAttribute("data-step", String(n));
    const shown = (await name.textContent()) ?? "";
    await expect(stepSection(n).locator("> summary")).toContainText(shown);
    await expect(stepSection(n)).toHaveAttribute("open", "");
    // only that step is open
    await expect(page.locator("details.guide-section[data-step][open]")).toHaveCount(1);
  };
  await next.click();
  await nameIs(1);
  await expect(name).toHaveText("End of Act 2");
  await expect(prev).toBeEnabled();
  for (let n = 2; n < count; n++) {
    await next.click();
    await nameIs(n);
  }
  await expect(next).toBeDisabled();
  await prev.click();
  await nameIs(count - 2);
  while ((await page.getByTestId("guide-stepbar").getAttribute("data-step")) !== "1") await prev.click();
  await nameIs(1);
  // the bar stays in view while the body scrolls
  await page.getByTestId("guide-body").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(bar).toBeInViewport();
  const body = await page.getByTestId("guide-body").boundingBox();
  const barBox = await bar.boundingBox();
  expect(Math.abs((barBox?.y ?? 0) - (body?.y ?? 0))).toBeLessThanOrEqual(2);
  // a section the player opens by hand becomes the step of the bar
  await stepSection(0).locator("> summary").click();
  await expect(name).toHaveText("End of Act 1");
  await expect(stepSection(0)).toHaveAttribute("open", "");

  // "Numbers" is folded: closed at first, the text is there, one tap opens it
  const fold = stepSection(0).locator('details.guide-fold[data-fold="Numbers"]');
  await expect(fold).toHaveCount(1);
  await expect(fold).not.toHaveAttribute("open", "");
  const summary = fold.locator("summary");
  await expect(summary).toHaveText("Numbers");
  const foldBox = await summary.boundingBox();
  expect(foldBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(fold.locator(".guide-item").first()).toBeHidden();
  for (const f of await stepSection(0).locator("details.guide-fold").all())
    await expect(f).not.toHaveAttribute("open", "");
  await summary.click();
  await expect(fold).toHaveAttribute("open", "");
  await expect(fold.locator(".guide-item").first()).toBeVisible();
  await summary.click();
  await expect(fold).not.toHaveAttribute("open", "");
  // the first screen of the step does not run out of the screen sideways
  const wide = await page.getByTestId("guide-body").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await next.click();
  await nameIs(1);
  await shot(page, shotName);
}

test.describe("leveling guide step bar, 360 pixels", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("moves between steps, folds Numbers and Quest rewards", async ({ page }) => {
    await stepBarCourse(page, "guide-stepbar-360.png");
  });
});

test.describe("leveling guide step bar, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("moves between steps, folds Numbers and Quest rewards", async ({ page }) => {
    await stepBarCourse(page, "guide-stepbar-desktop.png");
  });
});

test.describe("leveling guide socket groups, 360 pixels", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("a step shows its skill and helper skills as cards", async ({ page }) => {
    await openPage(page);
    await showGuide(page);
    await page.getByTestId("guide-make").click();
    const step = page.locator('details.guide-section[data-step="1"]');
    await page.getByTestId("guide-bar-next").click();
    await expect(step).toHaveAttribute("open", "");
    const cards = step.getByTestId("guide-group");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("Alpha Slash");
    await expect(cards.nth(0).getByTestId("guide-group-gem")).toHaveCount(1);
    await expect(cards.nth(1)).toContainText("Invented Buff");
    // the cards fit the screen
    const body = await page.getByTestId("guide-body").boundingBox();
    for (const card of await cards.all()) {
      const box = await card.boundingBox();
      expect(box?.x ?? 0).toBeGreaterThanOrEqual(body?.x ?? 0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((body?.x ?? 0) + (body?.width ?? 0) + 1);
    }
    const wide = await page.getByTestId("guide-body").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await cards.first().scrollIntoViewIfNeeded();
    await shot(page, "guide-cards-360.png");
  });
});
