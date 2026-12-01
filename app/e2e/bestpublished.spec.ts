import { expect, type Page, test } from "@playwright/test";
import { PUBLISHED_URL, plainEngine, ready, serveFixture } from "./support";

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

async function openBest(page: Page): Promise<void> {
  await page.goto("/");
  await ready(page);
  await page.getByTestId("newbuild-open").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
  await expect(page.getByTestId("newbuild-best")).toBeEnabled();
  await page.getByTestId("newbuild-best").click();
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
  const t0 = Date.now();
  await openBest(page);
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
    "148,147 damage (+20%), 7,100 effective hit points (\u221210%)",
  );
  await expect(page.getByTestId("best-uniques-take")).toBeVisible();
  await expect(page.getByTestId("best-uniques-take")).toHaveText("Take over this version");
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
