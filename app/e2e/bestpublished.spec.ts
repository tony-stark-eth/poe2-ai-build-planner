import { expect, type Page, test } from "@playwright/test";
import { action, PUBLISHED_URL, plainEngine, ready, serveFixture } from "./support";

// A best build calculated in advance (plan docs/plan/M6-vorab.md), fixed: the Pages address is answered by the test with an
// invented file (never real game data), and a scripted engine that cannot calculate a build. With a file the result stands
// without a run; with a 404 the run starts as always (and ends in an error here, because the scripted engine has no ranking).

/** The key a file name stands for: the inverse of `bestFileName` (colon is a dot, a capital is `-` and its letter, others `_xx`). */
function keyOf(name: string): string {
  const base = name.replace(/\.json$/, "");
  let out = "";
  for (let i = 0; i < base.length; i++) {
    const ch = base.charAt(i);
    if (ch === ".") out += ":";
    else if (ch === "-") out += (base.charAt(++i) ?? "").toUpperCase();
    else if (ch === "_") {
      if (base.charAt(i + 1) === "u") {
        out += String.fromCharCode(Number.parseInt(base.slice(i + 2, i + 6), 16));
        i += 5;
      } else {
        out += String.fromCharCode(Number.parseInt(base.slice(i + 1, i + 3), 16));
        i += 2;
      }
    } else out += ch;
  }
  return out;
}

// The scripted engine: what the New build dialog and the rule's identity need, nothing that calculates.
async function scripted(page: Page): Promise<void> {
  await plainEngine(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const start = w.__plannerEngine as (p: (x: unknown) => void) => Promise<Record<string, unknown>>;
    w.__plannerEngine = async (onProgress: (x: unknown) => void) => {
      const pool = await start(onProgress);
      pool.size = 2;
      pool.rules = async () => JSON.stringify({ gameVersion: { latestTreeVersion: "0_0" } });
      pool.listSkills = async () => [
        {
          id: "SkillInvented",
          name: "Invented Bolt",
          gemType: "Spell",
          tags: ["Fire"],
          weaponTypes: [],
          minLevel: 1,
          attribute: "int",
          attributes: ["int"],
        },
      ];
      pool.usableSkills = async () => ["SkillInvented"];
      return pool;
    };
  });
}

function publishedFile(key: string, second?: Record<string, unknown>) {
  const [, , , className, tier, version] = key.split(":");
  return {
    format: 1,
    key,
    publishedAt: "2026-12-01T00:00:00.000Z",
    snapshot: {
      tree: { version: 1, nodes: [] },
      engine: {
        xml: '<PathOfBuilding2><Build className="Tester" level="90"/></PathOfBuilding2>',
        code: "eJyzCc1NLUpVSMsvyk9MTy1KTcnPy1XIT89OTUlVSM7PSwEAcOUNeQ",
      },
    },
    result: {
      ruleVersion: Number((version ?? "v0").slice(1)),
      key,
      className,
      gearTier: tier,
      level: 90,
      pob: { commit: "c", rulesId: "r", factsId: null },
      appVersion: "0.0.0",
      constants: {},
      candidates: [],
      setAside: [],
      skipped: 0,
      pre: [],
      final: [
        {
          id: "SkillInvented",
          name: "Invented Bolt",
          ascendancy: "",
          order: 0,
          ascendancyOrder: 0,
          figure: 123456,
          compare: 123456,
          damageKind: "hit",
          ehp: 7890,
          totalDps: 123456,
          gains: ["channel"],
          code: null,
        },
      ],
      winner: {
        id: "SkillInvented",
        name: "Invented Bolt",
        ascendancy: "",
        figure: 123456,
        damageKind: "hit",
        ehp: 7890,
        compare: 123456,
        totalDps: 123456,
      },
      buildName: `Best ${className}: Invented Bolt`,
      entryId: null,
      seconds: { ranking: 1, preselect: 1, final: 1, total: 3 },
      ...(second && { withUniques: second }),
    },
    ...(second && !("none" in second)
      ? { uniquesSnapshot: { tree: { version: 1, nodes: [] }, engine: { xml: "<x/>", code: "abc" } } }
      : {}),
  };
}

/** Opens the best-build panel; answers the time after the page has started (the start itself is not what is measured). */
async function openBest(page: Page): Promise<number> {
  await page.goto("/");
  await ready(page);
  const started = Date.now();
  await (await action(page, "newbuild-open")).click();
  await expect(page.getByTestId("newbuild-best")).toBeEnabled();
  await page.getByTestId("newbuild-best").click();
  return started;
}

test("a result calculated in advance stands without a run", async ({ page }) => {
  await scripted(page);
  await serveFixture(page);
  const asked: string[] = [];
  await page.route(PUBLISHED_URL, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    asked.push(name);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(publishedFile(keyOf(name))),
    });
  });
  const t0 = await openBest(page);
  await expect(page.getByTestId("best-header")).toContainText("Best Tester: Invented Bolt", {
    timeout: 10_000,
  });
  expect(Date.now() - t0).toBeLessThan(10_000);
  await expect(page.getByTestId("best-header")).toContainText("123,456");
  await expect(page.getByTestId("best-published")).toContainText("Calculated in advance");
  await expect(page.getByTestId("best-row")).toHaveCount(1);
  await expect(page.getByTestId("best-gains")).toHaveText(
    "The figure is the plain use; the skill gains from: channelling.",
  );
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatch(/^[a-z0-9._-]+\.json$/);
  expect(asked[0]).toContain(".-tester.typical.");
});

test("a 404 from the Pages address starts the run as always", async ({ page }) => {
  await scripted(page);
  await serveFixture(page); // answers 404 for the Pages address
  await openBest(page);
  // the scripted engine has no ranking: the run began (it is past the lookup) and ended with its own error, not a result
  await expect(page.getByTestId("best-failed")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("best-published")).toHaveCount(0);
  await expect(page.getByTestId("best-header")).toHaveCount(0);
});

const INVENTED_ITEMS = {
  buildName: "Best Tester: Invented Bolt with unique items",
  items: [
    { slot: "Helmet", name: "Invented Crown of Unbroken Long-Winded Names" },
    { slot: "Body Armour", name: "Invented Wrap" },
    { slot: "Ring 2", name: "Invented Band of the Extremely Long and Winding Road" },
  ],
  figure: 148147,
  damageKind: "hit",
  ehp: 7100,
  compare: 148147,
  totalDps: 148147,
  code: null,
  seconds: 42,
};

async function openFile(page: Page, second: Record<string, unknown>): Promise<void> {
  await scripted(page);
  await serveFixture(page);
  await page.route(PUBLISHED_URL, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(publishedFile(keyOf(name), second)),
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openBest(page);
  await expect(page.getByTestId("best-header")).toBeVisible({ timeout: 10_000 });
}

test("the best build shows a second row with the unique items, the gain and a button to take it over", async ({
  page,
}) => {
  await openFile(page, INVENTED_ITEMS);
  // the plain version stays what the rule gave
  await expect(page.getByTestId("best-header")).toContainText("Best Tester: Invented Bolt");
  await expect(page.getByTestId("best-header")).toContainText("123,456");
  const row = page.getByTestId("best-uniques");
  await expect(row).toBeVisible();
  await expect(row).toContainText("With unique items");
  await expect(page.getByTestId("best-uniques-items").locator("li")).toHaveText([
    "Helmet: Invented Crown of Unbroken Long-Winded Names",
    "Body Armour: Invented Wrap",
    "Ring 2: Invented Band of the Extremely Long and Winding Road",
  ]);
  // 148,147 against 123,456 is +20 per cent; 7,100 against 7,890 is -10 per cent
  await expect(page.getByTestId("best-uniques-gain")).toHaveText(
    "148,147 damage (+20%), 7,100 survival (effective hit points) (\u221210%)",
  );
  await expect(page.getByTestId("best-uniques-take")).toBeVisible();
  await expect(page.getByTestId("best-uniques-take")).toHaveText("Take over this version");
  // which version the leveling guide is made from stands next to the button
  await expect(page.getByTestId("best-uniques-guide-note")).toHaveText(
    "The leveling guide is made from the build above, without these items, unless you take this version over first.",
  );
  await expect(page.getByTestId("best-uniques-none")).toHaveCount(0);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  // the row and the button stay inside the panel at 390 px
  const box = await page.getByTestId("best-uniques-take").boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
});

test("without a version with unique items the screen says so in one plain sentence", async ({ page }) => {
  await openFile(page, {
    none: "No unique item beats the assumed gear for this build.",
    seconds: 61,
  });
  await expect(page.getByTestId("best-uniques-none")).toHaveText(
    "No unique item beats the assumed gear for this build.",
  );
  await expect(page.getByTestId("best-uniques-take")).toHaveCount(0);
  await expect(page.getByTestId("best-header")).toContainText("123,456");
});

test("a result without the field offers the stage with unique items and shows no row", async ({ page }) => {
  await scripted(page);
  await serveFixture(page);
  await page.route(PUBLISHED_URL, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(publishedFile(keyOf(name))),
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openBest(page);
  await expect(page.getByTestId("best-header")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("best-uniques")).toHaveCount(0);
  await expect(page.getByTestId("best-uniques-none")).toHaveCount(0);
  const offer = page.getByTestId("best-uniques-try");
  await expect(offer).toBeVisible();
  await expect(offer).toHaveText("Try unique items");
  await expect(page.getByTestId("best-uniques-stop")).toHaveCount(0);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  const box = await offer.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
});

/** Words of the visible table cells that a line break cuts inside: a word is a run without a space. */
async function brokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const cells = [
      ...document.querySelectorAll('[data-testid="best-table"] th, [data-testid="best-table"] td'),
    ];
    for (const cell of cells) {
      if ((cell as HTMLElement).offsetParent === null) continue;
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? "";
        const parent = node.parentElement;
        if (parent && getComputedStyle(parent).display === "none") continue;
        const tops: number[] = [];
        for (let i = 0; i < text.length; i++) {
          const r = document.createRange();
          r.setStart(node, i);
          r.setEnd(node, i + 1);
          tops.push(r.getClientRects()[0]?.top ?? Number.NaN);
        }
        for (const m of text.matchAll(/\S+/g)) {
          const at = tops.slice(m.index, m.index + m[0].length).filter((t) => !Number.isNaN(t));
          if (new Set(at.map((t) => Math.round(t))).size > 1) out.push(m[0]);
        }
      }
    }
    return out;
  });
}

for (const width of [360, 390]) {
  test(`the table of the best build keeps its words and numbers whole at ${width} px, the ascendancy under the skill`, async ({
    page,
  }) => {
    await scripted(page);
    await serveFixture(page);
    await page.route(PUBLISHED_URL, async (route) => {
      const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
      const file = publishedFile(keyOf(name)) as { result: { final: Record<string, unknown>[] } };
      const row = file.result.final[0] as Record<string, unknown>;
      file.result.final = [
        { ...row, name: "Ember Fusillade", ascendancy: "Infernalist", figure: 457985, ehp: 13548 },
        {
          ...row,
          id: "B",
          name: "Essence Drain",
          ascendancy: "Blood Mage",
          figure: 98765,
          ehp: 9876,
          order: 1,
        },
      ];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(file),
      });
    });
    await page.setViewportSize({ width, height: 844 });
    await openBest(page);
    await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 10_000 });
    expect(await brokenWords(page)).toEqual([]);
    // the ascendancy is in the cell of the skill name, and the column of its own is gone
    const first = page.getByTestId("best-row").first();
    await expect(first.getByTestId("best-asc-inline")).toBeVisible();
    await expect(first.getByTestId("best-asc-inline")).toContainText("Infernalist");
    await expect(page.getByRole("columnheader", { name: "Ascendancy" })).toBeHidden();
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBe(0);
  });
}

test("on a desktop screen the buttons stay in view, and the kind of figure stands in the header", async ({
  page,
}) => {
  await scripted(page);
  await serveFixture(page);
  await page.route(PUBLISHED_URL, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    const file = publishedFile(keyOf(name), INVENTED_ITEMS) as {
      result: { final: Record<string, unknown>[] };
    };
    const row = file.result.final[0] as Record<string, unknown>;
    file.result.final = Array.from({ length: 12 }, (_, i) => ({
      ...row,
      id: `S${i}`,
      name: `Invented Skill ${i}`,
      ascendancy: "Infernalist",
      order: i,
    }));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(file),
    });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openBest(page);
  await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("th", { hasText: "Damage (hit)" })).toBeVisible();
  await expect(page.getByTestId("best-row").first()).not.toContainText("(hit)");
  for (const id of ["best-guide", "best-close"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box && box.y >= 0 && box.y + box.height <= 800).toBe(true);
  }
});
