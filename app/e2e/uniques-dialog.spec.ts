import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { action, openSheet, PRICES_URL, ready, serveFixture } from "./support";

// The section "Unique items" in the dialog "Assumed gear" at phone width, with a scripted engine and a scripted job: the fake engine
// cannot measure items, so the page's test hook `__plannerUniques` stands in for the job (its progress, its wait and its findings
// are the test's). This proves the layout and the wiring only; the phone flow on the real engine (`phoneflow.spec.ts`) is the proof of
// the numbers. Every name here is invented. Screenshots go to E2E_OUT when it is set.
const out = process.env.E2E_OUT;

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const stats = (dps: number) => ({
      TotalDPS: dps,
      CombinedDPS: 0,
      AverageDamage: 0,
      Life: 4321,
      Mana: 812,
      EnergyShield: 150,
      Spirit: 100,
      TotalEHP: 200000,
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
    const mod = (id: string, text: string, why: string) => ({
      id,
      text,
      kind: "prefix",
      why,
      damage: null,
      ehp: null,
      tier: 2,
      tiers: 6,
      itemLevel: 60,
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
    // what the fake build wears: the unique items of the last fit
    let worn: Array<{ slot: string; name: string }> = JSON.parse(sessionStorage.getItem("fakeWorn") ?? "[]");
    const damage = () => 1000 + 300 * worn.length;
    const plan = () => [
      worn.some((u) => u.slot === "Helmet")
        ? { slot: "Helmet", base: "Invented Helm", mods: [], unique: true, damage: null, ehp: null }
        : {
            slot: "Helmet",
            base: "Invented Helm",
            mods: [mod("a", "Invented life stat 90", "defence")],
            damage: 0,
            ehp: 0.2,
            requires: { level: 28, str: 40, dex: 0, int: 0 },
          },
      {
        slot: "Gloves",
        base: "Invented Gloves",
        mods: [mod("b", "Invented spell stat 20", "damage")],
        damage: 0.3,
        ehp: 0,
        requires: { level: 30, str: 0, dex: 0, int: 55 },
      },
    ];
    const skill = {
      id: "SkillAlphaSlash",
      name: "Alpha Slash",
      gemType: "Attack",
      tags: ["Melee"],
      weaponTypes: [],
      minLevel: 1,
      attribute: "str",
    };
    const stepListeners: Array<(step: unknown) => void> = [];
    const refit = async (request: { tier?: string; uniques?: Array<{ slot: string; name: string }> }) => {
      worn = request.uniques ?? [];
      sessionStorage.setItem("fakeWorn", JSON.stringify(worn));
      for (const step of [
        { key: "gear", done: 1, total: 9 },
        { key: "numbers", done: 0, total: 1 },
      ]) {
        for (const listener of stepListeners) listener(step);
        await new Promise((r) => setTimeout(r, 250));
      }
      for (const listener of stepListeners) listener(null);
      return {
        status: "ok",
        value: {
          code: await toCode('<PathOfBuilding2><Build created="1"/></PathOfBuilding2>'),
          gear: [],
          gearTier: request.tier ?? "typical",
          gearPlan: plan(),
          gearCheck: [{ element: "fire", resist: 75, cap: 75, atCap: true }],
          gearFacts: { prefixes: 3, suffixes: 2, roll: 0.5, below: 2, belowPicked: 1, resists: 1, picks: 3 },
          supports: [],
          skillDisabled: null,
          uniques: worn.map((u) => ({
            slot: u.slot,
            name: u.name,
            base: "Invented Helm",
            levelRequirement: 40,
            worn: true,
            notCalculated: ["Invented line the engine does not calculate"],
            grantsSkill: null,
            unmetAttributes: [],
          })),
        },
      };
    };
    const pool = {
      size: 2,
      onStep(listener: (step: unknown) => void) {
        stepListeners.push(listener);
        return () => {
          stepListeners.splice(stepListeners.indexOf(listener), 1);
        };
      },
      async loadBuild() {
        return {
          status: "ok",
          value: {
            className: "Tester",
            ascendancyName: "",
            level: 60,
            nodes: [],
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: [{ index: 1, label: "Alpha Slash", enabled: true, skills: ["Alpha Slash"] }],
            mainSkillGroup: 1,
            stats: stats(damage()),
            points: { extra: 0, freeNodes: [] },
          },
        };
      },
      async listSkills() {
        return [skill];
      },
      async usableSkills() {
        return [skill.id];
      },
      async createBuildCode(request: { uniques?: Array<{ slot: string; name: string }> }) {
        return refit(request);
      },
      fitCode: refit,
      async setTree() {
        return {
          status: "ok",
          value: { stats: stats(damage()), unknownNodes: [], points: { extra: 0, freeNodes: [] } },
        };
      },
      async setMainSkill() {
        return { status: "ok", value: stats(damage()) };
      },
      async exportBuild() {
        return "<PathOfBuilding2/>";
      },
      async uncounted() {
        return { status: "ok", value: [] };
      },
      async evaluateMany(candidates: unknown[]) {
        return { status: "ok", value: candidates.map(() => stats(damage())) };
      },
      async nodePower() {
        return {
          status: "ok",
          value: {
            base: stats(damage()),
            power: {},
            attributes: { strength: 0, dexterity: 0, intelligence: 0 },
          },
        };
      },
      async powerGroups() {
        return { status: "ok", value: [] };
      },
    };
    w.__plannerEngine = async (onProgress: (p: unknown) => void) => {
      onProgress("start");
      return pool;
    };

    // the scripted job: rows of the test, a hold the test releases, progress on the way
    const row = (over: Record<string, unknown>) => ({
      slot: "Helmet",
      name: "Item A, Invented Helm",
      base: "Invented Helm",
      levelRequirement: 40,
      verdict: "better",
      damageChange: 0.3,
      survivalChange: 0.003,
      numbers: { damage: 1300, life: 1, totalEhp: 1 },
      resistances: [],
      unmetAttributes: [],
      notCalculated: [],
      grantsSkill: null,
      ...over,
    });
    w.__uniqRows = [
      row({}),
      row({
        slot: "Gloves",
        name: "Item B, Invented Gloves",
        base: "Invented Gloves",
        verdict: "trade",
        damageChange: 0.296,
        survivalChange: -0.109,
        notCalculated: ["Invented line one", "Invented line two"],
        grantsSkill: "Invented Skill",
      }),
      row({
        slot: "Ring 1",
        name: "Item C With A Very Long Name That Has To Wrap On A Narrow Screen, Invented Ring",
        base: "Invented Ring",
        verdict: "attributes",
        damageChange: 0.1,
        survivalChange: 0.02,
        unmetAttributes: [{ attribute: "str", required: 41, have: 12 }],
      }),
      row({ slot: "Belt", name: "Item D, Invented Belt", verdict: "no", damageChange: -0.2 }),
    ];
    w.__uniqRuns = 0;
    w.__plannerUniques = async (options: {
      signal: AbortSignal;
      onProgress: (phase: string, done: number, total: number) => void;
    }) => {
      w.__uniqRuns = (w.__uniqRuns as number) + 1;
      if (w.__uniqRefuse) return { refused: w.__uniqRefuse };
      options.onProgress("measuring", 30, 299);
      if (w.__uniqHold) {
        await new Promise<void>((release) => {
          w.__uniqRelease = release;
          options.signal.addEventListener("abort", () => release());
        });
      }
      if (options.signal.aborted) return { failed: "stopped" };
      options.onProgress("fitting", 3, 10);
      return {
        fingerprint: "",
        level: 60,
        tier: "typical",
        header: { damage: 1000, totalEhp: 200000 },
        candidates: 299,
        measured: 10,
        rows: w.__uniqRows,
      };
    };
  });
}

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

async function openGear(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
  await page.getByTestId("newbuild-class").selectOption({ label: "Tester" });
  await page.getByTestId("newbuild-level").fill("60");
  await page.getByTestId("newbuild-skill").filter({ hasText: "Alpha Slash" }).click();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
  await openSheet(page);
  await page.getByTestId("gear-view-open").click();
  await expect(page.getByTestId("gear-view")).toBeVisible();
}

const setHook = (page: Page, key: string, value: unknown) =>
  page.evaluate(([k, v]) => ((window as unknown as Record<string, unknown>)[k as string] = v), [key, value]);

/** Nothing of the page or the dialog is wider than the screen, and every button of the section is a thumb's size. */
async function expectFits(page: Page) {
  const wide = await page.evaluate(() => {
    const body = document.querySelector('[data-testid="gear-view-body"]') as HTMLElement;
    const dialog = document.querySelector('[data-testid="gear-view"]') as HTMLElement;
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: body.scrollWidth - body.clientWidth,
      dialog: dialog.scrollWidth - dialog.clientWidth,
    };
  });
  expect(wide).toEqual({ page: 0, body: 0, dialog: 0 });
  const heights = await page
    .locator('[data-testid="uniques"] button, [data-testid="unique-off"]')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
}

test("idle, running with a cancel, and a refusal", async ({ page }) => {
  await openGear(page);
  await expect(page.getByTestId("uniques-intro")).toContainText("unique items Path of Building knows");
  await expect(page.getByTestId("uniques-find")).toBeVisible();
  await expectFits(page);
  await shot(page, "uniques-idle.png");

  await setHook(page, "__uniqRefuse", "Invented refusal sentence.");
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("uniques-refused")).toHaveText("Invented refusal sentence.");
  await setHook(page, "__uniqRefuse", null);

  await setHook(page, "__uniqHold", true);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("uniques-progress-text")).toHaveText("Measuring 30 of 299 unique items");
  await expect(page.getByTestId("uniques-progress")).toBeVisible();
  await expectFits(page);
  await shot(page, "uniques-running.png");
  await page.getByTestId("uniques-cancel").click();
  await expect(page.getByTestId("uniques-find")).toBeVisible();
  await expect(page.getByTestId("uniques-progress")).toHaveCount(0);
});

test("the three groups, a row's words, and nothing sideways at 390 px", async ({ page }) => {
  await openGear(page);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("unique-row")).toHaveCount(3);
  await expect(page.getByTestId("unique-group").locator("h4")).toHaveText([
    "Better than the assumed piece",
    "More damage, less survival",
    "Would help, but your build lacks the attributes",
  ]);
  const better = page.getByTestId("unique-row").nth(0);
  await expect(better.getByTestId("unique-name")).toHaveText("Item A");
  await expect(better.getByTestId("unique-level")).toHaveText("from level 40");
  await expect(better.getByTestId("unique-damage")).toHaveText("Damage +30.0 %");
  await expect(better.getByTestId("unique-survival")).toHaveText("Survival about the same");
  const trade = page.getByTestId("unique-row").nth(1);
  await expect(trade.getByTestId("unique-survival")).toHaveText("Survival -10.9 %");
  await expect(trade.getByTestId("unique-grants")).toHaveText("Grants the skill Invented Skill");
  await expect(trade.getByTestId("unique-not-calculated")).toContainText("2 effects are not in the numbers");
  await trade.getByTestId("unique-not-calculated").locator("summary").click();
  await expect(trade.getByText("Invented line two")).toBeVisible();
  const lacking = page.getByTestId("unique-row").nth(2);
  await expect(lacking.getByTestId("unique-lacks")).toHaveText(
    "Your character cannot wear it yet: needs 29 more Strength. Wear it, then tap Optimise: it can switch attribute nodes you already have to what is missing.",
  );
  await expect(page.getByTestId("uniques-summary")).toHaveText(
    "10 items calculated in full, 299 looked at; 1 did not help",
  );
  await expectFits(page);
  await shot(page, "uniques-ready.png");
});

test("none beats the assumed gear, and a changed build asks to measure again", async ({ page }) => {
  await openGear(page);
  await setHook(page, "__uniqRows", []);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("uniques-none")).toHaveText(
    "No unique item beats the assumed gear for this build.",
  );
  await expect(page.getByTestId("unique-row")).toHaveCount(0);

  // another tier is another build: the old findings are not shown
  await page.getByTestId("gear-view-close").click();
  await expect(page.getByTestId("gear-view")).toBeHidden();
  await openSheet(page);
  await page.getByTestId("gear-tier-strong").check({ force: true });
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
  await openSheet(page);
  await page.getByTestId("gear-view-open").click();
  await expect(page.getByTestId("uniques-none")).toHaveCount(0);
  await expect(page.getByTestId("uniques-note")).toContainText("The build changed");
  await expect(page.getByTestId("uniques-find")).toHaveText("Measure again");
  await shot(page, "uniques-stale.png");
});

test("wear it, see it in the piece list, take it off", async ({ page }) => {
  await openGear(page);
  const damage = page.getByTestId("stat-TotalDPS-value");
  const before = await damage.textContent();
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("unique-row")).toHaveCount(3);
  await page.getByTestId("unique-wear").first().click();
  // the dialog stays open and shows the progress of the fit
  await expect(page.getByTestId("gear-view-busy-text")).toBeVisible();
  await expect(page.getByTestId("gear-view-busy")).toHaveCount(0);
  await expect(damage).not.toHaveText(before ?? "");
  const helmet = page.locator('[data-testid="gear-view-slot"][data-slot="Helmet"]');
  await expect(helmet.getByTestId("unique-worn-label")).toContainText("Unique item");
  await expect(helmet.getByTestId("unique-worn-level")).toHaveText("Can be worn from level 40");
  await expect(helmet.getByTestId("unique-not-calculated")).toContainText("1 effect is not in the numbers");
  await expect(helmet.getByTestId("gear-view-stat")).toHaveCount(0);
  await expect(page.getByTestId("uniques-note")).toContainText("The build changed");
  await expectFits(page);
  await shot(page, "uniques-worn.png");

  await helmet.getByTestId("unique-off").click();
  await expect(page.getByTestId("gear-view-busy")).toHaveCount(0);
  await expect(damage).toHaveText(before ?? "");
  await expect(helmet.getByTestId("unique-worn")).toHaveCount(0);
  await expect(helmet.getByTestId("gear-view-stat")).toHaveCount(1);
});

/** An invented price file: Item A and Item C have a price, Item B has none. `hoursOld` is the age of the data. */
async function priceFile(page: Page, hoursOld = 3) {
  const dataTime = new Date(Date.now() - hoursOld * 3_600_000).toISOString();
  await page.route(PRICES_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        format: 2,
        source: "poe.ninja",
        league: { id: "test-league", name: "Test league" },
        currencies: [
          { id: "test-orb", name: "Test Orb" },
          { id: "small-coin", name: "Small Coin" },
        ],
        dataTime,
        items: [
          ["Item A", "Invented Helm", 12.5, 0],
          ["Item C With A Very Long Name That Has To Wrap On A Narrow Screen", "Invented Ring", 0.35, 1],
        ],
      }),
    }),
  );
}

test("prices, the trade link and the source line", async ({ page }) => {
  await openGear(page);
  await priceFile(page);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("unique-row")).toHaveCount(3);
  const prices = page.getByTestId("unique-price");
  await expect(prices).toHaveText([
    "About 13 Test Orb on poe.ninja",
    "No price on poe.ninja",
    "About 0.35 Small Coin on poe.ninja",
  ]);
  await expect(page.getByTestId("uniques-prices-note")).toHaveText(
    "Prices from poe.ninja for the Test league league, 3 hours old. The trade site shows what is offered now.",
  );
  const links = page.getByTestId("unique-trade");
  await expect(links).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(links.nth(i)).toHaveText("Find it on the trade site");
    await expect(links.nth(i)).toHaveAttribute(
      "href",
      /^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\/Test%20league\/[A-Za-z0-9_=-]+$/,
    );
    await expect(links.nth(i)).toHaveAttribute("target", "_blank");
    expect((await links.nth(i).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const small = await page.getByTestId("uniques").evaluate((root) => {
    const sizes: number[] = [];
    for (const el of root.querySelectorAll("*")) {
      const own = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "",
      );
      if (own) sizes.push(Number.parseFloat(getComputedStyle(el).fontSize));
    }
    return Math.min(...sizes);
  });
  expect(small).toBeGreaterThanOrEqual(12);
  await expectFits(page);
  await shot(page, "uniques-prices-390.png");
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, "uniques-prices-1280.png");
});

test("old prices say so", async ({ page }) => {
  await openGear(page);
  await priceFile(page, 49);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("uniques-prices-note")).toHaveText(
    "Prices from poe.ninja for the Test league league, 2 days old, so they may be out of date. The trade site shows what is offered now.",
  );
});

test("no price file: one sentence, no price lines, no links", async ({ page }) => {
  await openGear(page);
  await page.getByTestId("uniques-find").click();
  await expect(page.getByTestId("unique-row")).toHaveCount(3);
  await expect(page.getByTestId("uniques-prices-note")).toHaveText(
    "No prices: the price list could not be loaded.",
  );
  await expect(page.getByTestId("unique-price")).toHaveCount(0);
  await expect(page.getByTestId("unique-trade")).toHaveCount(0);
});
