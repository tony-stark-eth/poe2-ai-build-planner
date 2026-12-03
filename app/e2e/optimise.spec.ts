import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, fixtureTree, N, nodePoint, openMore, ready, serveFixture } from "./support";

// Screenshots go to this directory when it is set (outside the repository).
const out = process.env.E2E_OUT;

const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

interface FakeHook {
  /** Answers of evaluateMany after the first one wait for `release()` while this is true. */
  hold: boolean;
  /** Answers of evaluateMany since `hold` was set. */
  heldCalls: number;
  /** Answers of nodePower wait for `release()` while this is true. */
  holdPower: boolean;
  /** Makes the pool check a proposal's tree (verifyTree); the answers wait for `release()` while `holdVerify` is true. */
  useVerify(): void;
  holdVerify: boolean;
  release(): void;
  calls: string[];
  /** Whether the next setSupports with onlyIfBetter says the gems changed. */
  repickChanged: boolean;
  /** The ids setSupports was asked to leave out, and whether with onlyIfBetter. */
  repicks: { exclude: string[]; onlyIfBetter: boolean }[];
}

/**
 * A fake engine whose numbers depend on the tree: each node of `gain` adds its value to the damage, so what the search
 * proposes, what evaluateMany says and what setTree says after Apply agree.
 */
async function fakeEngine(page: Page, needStr = 0): Promise<void> {
  await page.addInitScript(
    ([needStr, code]: [number, string]) => {
      const gain: Record<number, number> = { 103: 1000, 104: 1000, 105: 500, 106: 8000, 107: 2000 };
      const dpsOf = (nodes: number[]) => 1000 + nodes.reduce((sum, id) => sum + (gain[id] ?? 0), 0);
      // Strength is 5 for each of the attribute nodes 103 and 104 the tree holds; the skill needs `needStr`
      const strengthOf = (nodes: number[]) => 5 * nodes.filter((id) => id === 103 || id === 104).length;
      const stats = (dps: number, nodes: number[] = []) => ({
        TotalDPS: dps,
        CombinedDPS: dps * 10,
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
        FireResistMax: 75,
        ColdResistMax: 75,
        LightningResistMax: 75,
        ChaosResistMax: 75,
        Str: strengthOf(nodes),
        Dex: 0,
        Int: 0,
        Ward: 0,
        ReqStr: needStr,
        ReqDex: 0,
        ReqInt: 0,
        SpiritUnreserved: 100,
      });
      let allocated = [101, 102];
      const gates: Array<() => void> = [];
      const fake: {
        hold: boolean;
        heldCalls: number;
        holdPower: boolean;
        holdVerify: boolean;
        useVerify(): void;
        release(): void;
        calls: string[];
        repickChanged: boolean;
        repicks: { exclude: string[]; onlyIfBetter: boolean }[];
      } = {
        hold: false,
        heldCalls: 0,
        holdPower: false,
        holdVerify: false,
        // the pool only checks a proposal's tree when it has verifyTree; the other specs leave it out
        useVerify() {
          (pool as Record<string, unknown>).verifyTree = async (tree: { nodes: number[] }) => {
            fake.calls.push("verifyTree");
            if (fake.holdVerify) await new Promise<void>((r) => gates.push(r));
            return { status: "ok", value: stats(dpsOf(tree.nodes), tree.nodes) };
          };
        },
        release() {
          for (const g of gates.splice(0)) g();
        },
        calls: [],
        repickChanged: true,
        repicks: [],
      };
      const first = [
        { id: "SupportAlpha", name: "Alpha Support", tier: 1 },
        { id: "SupportBeta", name: "Beta Support", tier: 2 },
        { id: "SupportGamma", name: "Gamma Support", tier: 1 },
      ];
      let supports = first;
      const pool = {
        size: 2,
        async listSkills() {
          return [
            {
              id: "SkillAlpha",
              name: "Alpha Slash",
              gemType: "Attack",
              tags: ["Melee"],
              weaponTypes: [],
              minLevel: 1,
              attribute: null,
            },
          ];
        },
        async usableSkills() {
          return ["SkillAlpha"];
        },
        async createBuildCode() {
          allocated = [101, 102];
          supports = first;
          return {
            status: "ok",
            value: { code, gear: [], gearTier: "typical", supports, skillDisabled: null },
          };
        },
        // the fit: the first one is the one a new build gets; the ones after it come with an applied tree
        async fitCode(request: { exclude: string[] }) {
          fake.repicks.push({ exclude: request.exclude, onlyIfBetter: false });
          await new Promise((r) => setTimeout(r, 150));
          if (fake.repicks.length > 1 && fake.repickChanged)
            supports = [{ id: "SupportDelta", name: "Delta Support", tier: 1 }, ...supports.slice(0, 2)];
          return {
            status: "ok",
            value: { code, gear: [], gearTier: "typical", level: 60, supports, skillDisabled: null },
          };
        },
        async loadBuild() {
          return {
            status: "ok",
            value: {
              className: "Tester",
              ascendancyName: "",
              level: 60,
              nodes: allocated,
              weaponSetNodes: {},
              attributeChoices: {},
              skillGroups: [{ index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] }],
              mainSkillGroup: 1,
              stats: stats(dpsOf(allocated), allocated),
              points: { extra: 0, freeNodes: [] },
            },
          };
        },
        async setTree(tree: { nodes: number[] }) {
          allocated = tree.nodes;
          fake.calls.push(`setTree:${tree.nodes.join(",")}`);
          return {
            status: "ok",
            value: {
              stats: stats(dpsOf(tree.nodes), tree.nodes),
              unknownNodes: [],
              points: { extra: 0, freeNodes: [] },
            },
          };
        },
        async setMainSkill() {
          return { status: "ok", value: stats(1) };
        },
        async exportBuild() {
          return "<PathOfBuilding2/>";
        },
        async powerGroups() {
          fake.calls.push("powerGroups");
          const groups = [[103, 104], [105], [106], [107]];
          return {
            status: "ok",
            value: groups.map((g) => g.filter((id) => !allocated.includes(id))).filter((g) => g.length > 0),
          };
        },
        async nodePower(stat: string, ids: number[]) {
          fake.calls.push(`nodePower:${stat}:${ids.join(",")}`);
          await new Promise((r) => setTimeout(r, 15));
          if (fake.holdPower) await new Promise<void>((r) => gates.push(r));
          const factor = stat === "CombinedDPS" ? 10 : stat === "TotalEHP" ? 0 : 1;
          const power: Record<string, number | null> = {};
          for (const id of ids) power[String(id)] = (gain[id] ?? 0) * factor;
          return {
            status: "ok",
            value: {
              base: stats(dpsOf(allocated), allocated),
              power,
              attributes: { strength: 0, dexterity: 0, intelligence: 0 },
            },
          };
        },
        async evaluateMany(candidates: { add: number[]; remove: number[] }[]) {
          fake.calls.push(`evaluateMany:${candidates.length}`);
          await new Promise((r) => setTimeout(r, 5));
          if (fake.hold && fake.heldCalls++ >= 1) await new Promise<void>((r) => gates.push(r));
          return {
            status: "ok",
            value: candidates.map((c) =>
              stats(dpsOf([...allocated.filter((id) => !c.remove.includes(id)), ...c.add]), [
                ...allocated.filter((id) => !c.remove.includes(id)),
                ...c.add,
              ]),
            ),
          };
        },
      };
      (window as unknown as Record<string, unknown>).__fake = fake;
      (window as unknown as Record<string, unknown>).__plannerEngine = async (
        onProgress: (p: unknown) => void,
      ) => {
        onProgress("start");
        return pool;
      };
    },
    [needStr, CODE] as [number, string],
  );
}

/** The fixture with the nodes 103 and 104 as attribute nodes. */
function treeWithAttributeNodes(): string {
  const tree = JSON.parse(fixtureTree()) as { nodes: Record<string, object> };
  for (const id of [N.B1, N.B2]) {
    Object.assign(tree.nodes[String(id)] ?? {}, {
      isGenericAttribute: true,
      stats: ["+5 to any [Attributes|Attribute]"],
    });
  }
  return JSON.stringify(tree);
}

async function open(page: Page, needStr = 0) {
  await fakeEngine(page, needStr);
  await serveFixture(page, needStr > 0 ? { tree: treeWithAttributeNodes() } : {});
  await page.goto("/");
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__planner?.atlas())).toBe("ready");
}

async function importBuild(page: Page) {
  await (await action(page, "import-open")).click();
  await page.getByTestId("import-code").fill(CODE);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

const fakeCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.calls);
const setHold = (page: Page, key: "hold" | "holdPower", hold: boolean) =>
  page.evaluate(
    ([k, h]) => {
      const f = (window as unknown as { __fake: FakeHook }).__fake;
      f[k as "hold" | "holdPower"] = h as boolean;
      if (h) f.heldCalls = 0;
      else f.release();
    },
    [key, hold],
  );
const dps = (page: Page) => page.getByTestId("stat-TotalDPS-value");
const used = (page: Page) => page.getByTestId("points-passive-used");
const look = (page: Page, id: number) => page.evaluate((i) => window.__planner?.lookOf(i) ?? -1, id);
// NodeLook.add of src/tree/render/states.ts
const ADD = 2;

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

/** The panel lies inside the screen and not over the row of controls. */
async function expectPanelInside(page: Page, width: number, height: number) {
  const panel = await page.getByTestId("optimise-panel").boundingBox();
  expect(panel).not.toBeNull();
  if (!panel) return;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(width + 0.5);
  expect(panel.y + panel.height).toBeLessThanOrEqual(height + 0.5);
  const row = await page.locator(".heat-control").boundingBox();
  const button = await page.getByTestId("optimise-open").boundingBox();
  expect(row).not.toBeNull();
  expect(button).not.toBeNull();
  if (!row || !button) return;
  const overlapsRow = panel.y < row.y + row.height && panel.y + panel.height > row.y;
  const horizontal = panel.x < row.x + row.width && panel.x + panel.width > row.x;
  expect(overlapsRow && horizontal).toBe(false);
  expect(button.x).toBeGreaterThanOrEqual(0);
  expect(button.x + button.width).toBeLessThanOrEqual(width + 0.5);
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`optimiser, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("every phase lies inside the screen; screenshots", async ({ page }) => {
      await open(page);
      await importBuild(page);
      await page.getByTestId("optimise-open").click();
      const panel = page.getByTestId("optimise-panel");
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("Optimise the passive tree");
      await expectPanelInside(page, size.width, size.height);
      const startButton = await page.getByTestId("optimise-start").boundingBox();
      expect((startButton?.y ?? Infinity) + (startButton?.height ?? 0)).toBeLessThanOrEqual(size.height);
      await shot(page, `optimise-setup-${size.width}.png`);

      // running: hold the search after its first answer
      await setHold(page, "hold", true);
      await page.getByTestId("optimise-start").click();
      await expect(page.getByTestId("optimise-tried")).toContainText(/^Tried \d[\d,]* trees?$/);
      await expect(page.getByTestId("optimise-finish")).toBeVisible();
      await expectPanelInside(page, size.width, size.height);
      await shot(page, `optimise-running-${size.width}.png`);

      await setHold(page, "hold", false);
      await expect(page.getByTestId("optimise-headline")).toBeVisible();
      await expectPanelInside(page, size.width, size.height);
      await shot(page, `optimise-proposal-${size.width}.png`);

      // a notice: the build changes during a run
      await page.getByTestId("optimise-close").click();
      await expect(panel).toHaveCount(0);
      await page.getByTestId("optimise-open").click();
      await setHold(page, "hold", true);
      await page.getByTestId("optimise-start").click();
      await expect(page.getByTestId("optimise-tried")).toBeVisible();
      await openMore(page);
      await page.getByTestId("reset").click();
      await expect(page.getByTestId("optimise-notice")).toHaveText(
        "The build changed, so the search stopped.",
      );
      await expectPanelInside(page, size.width, size.height);
      await shot(page, `optimise-notice-${size.width}.png`);
      await setHold(page, "hold", false);
    });
  });
}

test.describe("optimiser, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the button is absent before an import and present after", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("optimise-open")).toHaveCount(0);
    await importBuild(page);
    await expect(page.getByTestId("optimise-open")).toBeVisible();
    await expect(page.getByTestId("optimise-open")).toHaveText("Optimise");
  });

  test("requirements: the quiet line says where points went, the warning says what is short", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 448, height: 900 });
    await open(page, 10);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-headline")).toBeVisible();
    await expect(page.getByTestId("optimise-requirements")).toHaveText(
      "2 attribute points go into Strength, so you can use your skill and gear.",
    );
    await expect(page.getByTestId("optimise-requirements-short")).toHaveCount(0);
    await shot(page, "optimise-requirements-448.png");
  });

  test("requirements: a gap that remains is a warning", async ({ page }) => {
    await open(page, 100);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    const short = page.getByTestId("optimise-requirements-short");
    await expect(short).toHaveText("Not enough free points for every requirement: still 90 Strength short.");
    await expect(short).toHaveAttribute("role", "status");
  });

  test("setup: choices, free points, and a start that waits when there is nothing to do", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await expect(page.getByTestId("optimise-goal-damage")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("optimise-goal-note")).toHaveText(
      "You get up to three proposals: one that loses no defence, one that keeps 90 % of it, one that keeps 75 %.",
    );
    await page.getByTestId("optimise-goal-defence").click();
    await expect(page.getByTestId("optimise-goal-note")).toHaveText(
      "You get up to three proposals: one that loses no damage, one that keeps 90 % of it, one that keeps 75 %.",
    );
    await page.getByTestId("optimise-goal-balanced").click();
    await expect(page.getByTestId("optimise-goal-balanced")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("optimise-goal-note")).toHaveText("Raises damage and defence together.");
    await expect(page.getByTestId("optimise-free")).toHaveText(/^\d+ free points? to spend$/);
    // free points are there, so nothing is moved by default
    await expect(page.getByTestId("optimise-move-0")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("optimise-move-10").click();
    await expect(page.getByTestId("optimise-move-10")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("optimise-start")).toBeEnabled();
    await expect(page.getByTestId("optimise-idle")).toHaveCount(0);
  });

  test("a run ends in a proposal; the tree marks it; Apply sets the numbers; Undo restores them", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await expect(dps(page)).toHaveText("10,000");
    const before = Number(await used(page).textContent());
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-headline")).toHaveText(/^\d+ nodes? added, 0 removed$/);
    const headline = (await page.getByTestId("optimise-headline").textContent()) ?? "";
    const added = Number(headline.split(" ")[0]);
    expect(added).toBeGreaterThan(0);
    const row = page.getByTestId("optimise-row-TotalDPS");
    await expect(row).toContainText("DPS");
    await expect(row).toContainText("10,000");
    const after = ((await row.getByTestId("optimise-row-values").textContent()) ?? "")
      .split("→")
      .pop()
      ?.replace(/[^\d]/g, "");
    expect(Number(after)).toBeGreaterThan(10_000);
    // a change of 1,000 % or more shows the two values and no per cent
    const change = row.locator(".optimise-change");
    if (Number(after) >= 11 * 10_000) await expect(change).toHaveText("");
    else await expect(change).toHaveText(/^\+\d+\.\d %$/);
    await expect(change).toHaveClass(/gain/);

    // the tree shows the proposal like a planned path; the build itself has not changed
    expect(await look(page, N.T)).toBe(ADD);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    await expect(used(page)).toHaveText(String(before));
    const camera = await page.evaluate(() => window.__planner?.camera());
    expect(camera?.scale ?? 0).toBeLessThanOrEqual(0.22 + 1e-9);

    await page.getByTestId("optimise-apply").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    await expect(used(page)).toHaveText(String(before + added));
    await expect(dps(page)).toHaveText(String(after).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
    expect(await look(page, N.T)).toBe(3);

    await page.getByTestId("undo").click();
    await expect(used(page)).toHaveText(String(before));
    await expect(dps(page)).toHaveText("10,000");
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
  });

  test("Discard leaves the build untouched", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-apply")).toBeVisible();
    await page.getByTestId("optimise-discard").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    await expect(dps(page)).toHaveText("10,000");
    // next to the build again, not planned
    expect(await look(page, N.T)).toBe(1);
    await expect(page.getByTestId("undo")).toBeDisabled();
  });

  test("Stop and show the best so far gives a proposal from a slow run", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await setHold(page, "hold", true);
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-tried")).toBeVisible();
    await expect(page.getByTestId("optimise-status")).toHaveAttribute("role", "status");
    await expect(page.getByTestId("optimise-cancel")).toBeVisible();
    await page.getByTestId("optimise-finish").click();
    await expect(page.getByTestId("optimise-apply").or(page.getByTestId("optimise-empty"))).toBeVisible();
    await setHold(page, "hold", false);
  });

  test("after the search the panel says it checks the result, never Preparing, until the proposal shows", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await page.evaluate(() => {
      const f = (window as unknown as { __fake: FakeHook }).__fake;
      f.useVerify();
      f.holdVerify = true;
    });
    await page.getByTestId("optimise-open").click();
    // the preparation shows what it values; collect every text the status line shows from now on
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __statusTexts: string[] }).__statusTexts = seen;
      const note = () => {
        const text = document.querySelector('[data-testid="optimise-status"]')?.textContent ?? "";
        if (text && seen[seen.length - 1] !== text) seen.push(text);
      };
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    await page.getByTestId("optimise-start").click();
    const checking = page.getByTestId("optimise-checking");
    await expect(checking).toHaveText("Checking the result");
    await expect(page.getByTestId("optimise-preparing")).toHaveCount(0);
    await expect(page.getByRole("progressbar", { name: "Checking the result" })).toHaveAttribute(
      "aria-valuenow",
      "100",
    );
    // it cannot be stopped to show the best so far any more, but it can still be cancelled
    await expect(page.getByTestId("optimise-finish")).toBeDisabled();
    await expect(page.getByTestId("optimise-cancel")).toBeEnabled();
    await page.evaluate(() => {
      const f = (window as unknown as { __fake: FakeHook }).__fake;
      f.holdVerify = false;
      f.release();
    });
    await expect(page.getByTestId("optimise-apply").or(page.getByTestId("optimise-empty"))).toBeVisible();
    const seen = await page.evaluate(() => (window as unknown as { __statusTexts: string[] }).__statusTexts);
    // Preparing (with a count) comes before the search, and never after the first "Checking the result"
    const firstChecking = seen.findIndex((t) => t.startsWith("Checking the result"));
    expect(firstChecking).toBeGreaterThan(-1);
    expect(seen.slice(firstChecking).some((t) => t.startsWith("Preparing"))).toBe(false);
    expect(seen.some((t) => /^Preparing: valuing nodes/.test(t))).toBe(true);
  });

  test("Cancel goes back to the setup", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await setHold(page, "hold", true);
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-tried")).toBeVisible();
    await page.getByTestId("optimise-cancel").click();
    await expect(page.getByTestId("optimise-start")).toBeVisible();
    await setHold(page, "hold", false);
  });

  test("a change of the tree during the run gives the notice", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await setHold(page, "hold", true);
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-tried")).toBeVisible();
    await page.getByTestId("reset").click();
    await expect(page.getByTestId("optimise-notice")).toHaveText("The build changed, so the search stopped.");
    await page.getByTestId("optimise-notice-close").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    await setHold(page, "hold", false);
  });

  test("a change of the tree drops a shown proposal", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-apply")).toBeVisible();
    await page.getByTestId("reset").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    // the build is empty after the reset, and nothing of the proposal is drawn
    expect(await look(page, N.T)).toBe(0);
  });

  test("the heat map waits during the search and keeps its picture after", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => page.evaluate(() => window.__planner?.heatSprites() ?? -1)).toBeGreaterThan(0);
    await page.getByTestId("optimise-open").click();
    await setHold(page, "hold", true);
    const before = (await fakeCalls(page)).filter((c) => c.startsWith("powerGroups")).length;
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-tried")).toBeVisible();
    // no heat work while the search runs
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    expect((await fakeCalls(page)).filter((c) => c.startsWith("powerGroups")).length).toBe(before);
    await setHold(page, "hold", false);
    await expect(page.getByTestId("optimise-apply")).toBeVisible();
    // nothing changed in the build, so the picture stays and is not calculated again
    await page.waitForTimeout(1000);
    expect((await fakeCalls(page)).filter((c) => c.startsWith("powerGroups")).length).toBe(before);
    expect(await page.evaluate(() => window.__planner?.heatSprites() ?? -1)).toBeGreaterThan(0);
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    await page.getByTestId("optimise-discard").click();
  });
});

const NODE_IDS = [103, 104, 105, 106, 107];
const addedLooks = (page: Page) =>
  page.evaluate((ids) => ids.filter((id) => (window.__planner?.lookOf(id) ?? 0) === 2), NODE_IDS);

/** Runs a search to its proposal. */
async function toProposal(page: Page) {
  await open(page);
  await importBuild(page);
  await page.getByTestId("optimise-open").click();
  await page.getByTestId("optimise-start").click();
  await expect(page.getByTestId("optimise-apply")).toBeVisible();
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`levelling order, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("Show the order lists the steps; a step shows alone on the tree; Apply takes everything", async ({
      page,
    }) => {
      await toProposal(page);
      const headline = (await page.getByTestId("optimise-headline").textContent()) ?? "";
      const added = Number(headline.split(" ")[0]);
      const before = Number(await used(page).textContent());
      await expect(page.getByTestId("optimise-order-list")).toHaveCount(0);
      expect((await addedLooks(page)).length).toBe(added);

      await page.getByTestId("optimise-order").click();
      const list = page.getByTestId("optimise-order-list");
      await expect(list).toBeVisible();
      await expect(page.getByText("You get about one point per level, and more from quests.")).toBeVisible();
      // nothing is taken back here, so there is no takeback row
      await expect(page.getByTestId("optimise-takeback")).toHaveCount(0);
      const steps = page.getByTestId("optimise-order-step");
      const count = await steps.count();
      expect(count).toBeGreaterThan(0);
      // the point numbers run from 1 up to the number of added nodes
      const labels = await steps.locator(".optimise-step-points").allTextContents();
      expect(labels[0]).toMatch(/^Point 1$|^Points 1 to \d+$/);
      expect(Number(labels[labels.length - 1]?.match(/(\d+)$/)?.[1])).toBe(added);
      await expect(steps.first().locator(".optimise-change")).toHaveText(/^[+-]\d+\.\d %$/);
      await shot(page, `order-${size.width}.png`);

      // a step alone on the tree
      await steps.first().click();
      await expect(steps.first()).toHaveAttribute("aria-pressed", "true");
      const one = await addedLooks(page);
      expect(one.length).toBeGreaterThan(0);
      expect(one.length).toBeLessThan(added);
      // the same row again shows the whole proposal
      await steps.first().click();
      await expect(steps.first()).toHaveAttribute("aria-pressed", "false");
      expect((await addedLooks(page)).length).toBe(added);

      // Apply and Discard stay in the viewport
      for (const id of ["optimise-apply", "optimise-discard"]) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height + 0.5);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width + 0.5);
      }
      const listBox = await list.boundingBox();
      expect(listBox?.height ?? 0).toBeLessThanOrEqual(size.height * 0.4 + 1);

      // Apply with a step selected still applies the whole proposal
      await steps.first().click();
      await page.getByTestId("optimise-apply").click();
      await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
      await expect(used(page)).toHaveText(String(before + added));

      // the order of the applied proposal stays reachable as a collapsed line, until the build changes again
      const kept = page.getByTestId("optimise-kept");
      await expect(kept).toBeVisible();
      await expect(page.getByTestId("optimise-order-list")).toHaveCount(0);
      await page.getByTestId("optimise-kept-toggle").click();
      await expect(page.getByTestId("optimise-order-list")).toBeVisible();
      await expect(page.getByTestId("optimise-order-step")).toHaveCount(count);
      await shot(page, `order-kept-${size.width}.png`);
      await page.getByTestId("optimise-kept-toggle").click();
      await expect(page.getByTestId("optimise-order-list")).toHaveCount(0);
      await openMore(page);
      await page.getByTestId("reset").click();
      await expect(kept).toHaveCount(0);
    });

    test("the Apply bar reaches the lower edge of the panel while the list scrolls under it", async ({
      page,
    }) => {
      await toProposal(page);
      await page.getByTestId("optimise-order").click();
      await expect(page.getByTestId("optimise-order-list")).toBeVisible();
      // a low window (the numbers above take 260 px of it), so that the panel scrolls; a safe area below, as a phone with a gesture bar has
      await page.setViewportSize({ width: size.width, height: 520 });
      await page.evaluate(() => document.documentElement.style.setProperty("--safe-bottom", "24px"));
      const edges = await page.getByTestId("optimise-panel").evaluate((panel) => {
        panel.scrollTop = 0;
        const bar = panel.querySelector(".optimise-sticky") as HTMLElement;
        const apply = panel.querySelector('[data-testid="optimise-apply"]') as HTMLElement;
        return {
          scrolls: panel.scrollHeight > panel.clientHeight + 40,
          panel: panel.getBoundingClientRect().bottom,
          bar: bar.getBoundingClientRect().bottom,
          apply: apply.getBoundingClientRect().bottom,
          background: getComputedStyle(bar).backgroundColor,
        };
      });
      expect(edges.scrolls).toBe(true);
      expect(Math.abs(edges.panel - edges.bar)).toBeLessThanOrEqual(1.5);
      expect(edges.background).toBe("rgb(26, 22, 18)");
      if (size.touch) expect(edges.apply).toBeLessThanOrEqual(edges.panel - 24);
      await shot(page, `order-bar-${size.width}.png`);
    });

    test("Discard drops the order with the proposal", async ({ page }) => {
      await toProposal(page);
      await page.getByTestId("optimise-order").click();
      await expect(page.getByTestId("optimise-order-list")).toBeVisible();
      await page.getByTestId("optimise-discard").click();
      await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
      expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    });
  });
}

test.describe("timings in the debug panel", () => {
  test.use({
    viewport: { width: 448, height: 900 },
    hasTouch: true,
    isMobile: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });

  test("a finished search shows in the text, and the button copies exactly that text", async ({ page }) => {
    await toProposal(page);
    await page.getByTestId("optimise-apply").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
    await page.getByTestId("debug-toggle").click();
    const text = page.getByTestId("timings-text");
    await expect(text).toBeVisible();
    await expect(text).toHaveValue(/^app: tree data /);
    await expect(text).toHaveValue(
      /\nsearch: goal damage, \d+\.\d\d s, \d+ evaluations \(\d+\/s\), \w+, gain [+-]\d+\.\d %, move \d+, free \d+, helpers \d+\n/,
    );
    await expect(text).toHaveValue(/\nimport: \d+\.\d\d s\n/);
    // the apply line fills in when the engine has answered
    await expect(text).toHaveValue(/\napply: \d+\.\d\d s$/);
    await expect(page.getByTestId("timings-copy")).toHaveText("Copy timings");
    await page.getByTestId("timings-copy").click();
    await expect(page.getByTestId("timings-copy")).toHaveText("Copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(await text.inputValue());
    // nothing about the content of the build
    expect(copied).not.toMatch(/Left One|Target Notable|Tester|Fireball/);
    await shot(page, "debug-timings-448.png");
    // the text area holds more than it shows and scrolls
    expect(await text.evaluate((el) => el.scrollHeight >= el.clientHeight)).toBe(true);
    const box = await page.getByTestId("debug-panel").boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 448.5).toBe(true);
  });
});

test.describe("support gems after an applied proposal, 360 px", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  const makeBuild = async (page: Page) => {
    await open(page);
    await (await action(page, "newbuild-open")).click();
    await page.getByTestId("newbuild-path-skill").click();
    await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
    await page.getByTestId("newbuild-level").fill("34");
    await page.getByTestId("newbuild-skill").filter({ hasText: "Alpha Slash" }).click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("optimise-panel")).toBeVisible();
  };
  const applyProposal = async (page: Page) => {
    // a new build opens the optimiser by itself; a pasted one does not
    if ((await page.getByTestId("optimise-panel").count()) === 0) {
      await page.getByTestId("optimise-open").click();
    }
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-headline")).toBeVisible();
    await page.getByTestId("optimise-apply").click();
    await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
  };
  const repicks = (page: Page) =>
    page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.repicks);
  const oneLine = async (page: Page) => {
    expect((await page.getByTestId("supports-toggle").boundingBox())?.height ?? 999).toBeLessThan(48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.getByTestId("gear-note").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  };

  test("Apply fits gems to the new tree; the line stays one line; Undo leaves the gems and offers Choose again", async ({
    page,
  }) => {
    await makeBuild(page);
    const toggle = page.getByTestId("supports-toggle");
    await expect(toggle).toContainText("Support gems: Alpha Support, Beta Support and Gamma Support");
    // the new build was fitted once, on its own tree
    expect(await repicks(page)).toHaveLength(1);
    await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0);
    await applyProposal(page);
    await expect(toggle).toContainText("Delta Support");
    expect(await repicks(page)).toEqual([
      { exclude: [], onlyIfBetter: false },
      { exclude: [], onlyIfBetter: false },
    ]);
    await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0);
    await oneLine(page);
    await shot(page, "supports-repicked-360.png");

    // Undo brings the tree back; the gems stay as they are, and the strip says they were chosen for another tree
    await page.getByTestId("undo").click();
    await expect(toggle).toContainText("Delta Support");
    await expect(page.getByTestId("gear-not-fitted")).toContainText(
      "Gear and gems were chosen for an earlier tree.",
    );
    await expect(page.getByTestId("gear-choose-again")).toBeVisible();
    expect(await repicks(page)).toHaveLength(2);
  });

  test("when the fit chooses the same gems, nothing changes", async ({ page }) => {
    await makeBuild(page);
    await page.evaluate(() => {
      (window as unknown as { __fake: FakeHook }).__fake.repickChanged = false;
    });
    await applyProposal(page);
    await expect.poll(() => repicks(page)).toHaveLength(2);
    const toggle = page.getByTestId("supports-toggle");
    await expect(toggle).toContainText("Support gems: Alpha Support, Beta Support and Gamma Support");
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await oneLine(page);
  });

  test("a pasted build is not touched by Apply", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await applyProposal(page);
    expect(await repicks(page)).toEqual([]);
    await expect(page.getByTestId("supports-toggle")).toHaveCount(0);
  });
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
]) {
  test.describe(`the build screen on a ${size.width} px desktop`, () => {
    test.use({ viewport: size });

    test("a left column with the tiles and the next action beside the tree; Builds and About in the top bar", async ({
      page,
    }) => {
      await open(page);
      await importBuild(page);
      const column = await page.getByTestId("build-sheet").boundingBox();
      const tree = await page.locator(".tree-area").boundingBox();
      expect((column?.x ?? 1) + (column?.width ?? 0)).toBeLessThanOrEqual((tree?.x ?? 0) + 1);
      expect(column?.width ?? 0).toBeLessThanOrEqual(421);
      for (const id of [
        "stat-TotalDPS",
        "stat-Life",
        "stat-TotalEHP",
        "lowest-resist",
        "next-action",
        "main-skill",
      ]) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box, id).not.toBeNull();
        expect((box?.x ?? -1) + (box?.width ?? 0), id).toBeLessThanOrEqual(
          (column?.x ?? 0) + (column?.width ?? 0) + 1,
        );
      }
      // Guide and Optimise side by side, Optimise first while points are free
      const optimise = await page.getByTestId("optimise-open").boundingBox();
      const guide = await page.getByTestId("guide-open").boundingBox();
      expect(Math.abs((optimise?.y ?? 0) - (guide?.y ?? 99))).toBeLessThanOrEqual(2);
      await expect(page.getByTestId("optimise-open")).not.toHaveClass(/secondary/);
      // Builds and About sit in the top bar; Debug in the footer
      const top = await page.locator("header.toolbar").boundingBox();
      for (const id of ["builds-open", "about-open"]) {
        const box = await page.getByTestId(id).boundingBox();
        expect((box?.y ?? 99) + (box?.height ?? 0), id).toBeLessThanOrEqual(
          (top?.y ?? 0) + (top?.height ?? 0) + 1,
        );
      }
      // the numbers beyond the four tiles are behind "All numbers"
      expect(((await page.getByTestId("stat-Mana").boundingBox())?.width ?? 99) <= 2).toBe(true);
      await page.getByTestId("stats-all-toggle").click();
      expect((await page.getByTestId("stat-Mana").boundingBox())?.width ?? 0).toBeGreaterThan(40);
      await page.getByTestId("stats-all-toggle").click();
      await shot(page, `b5-build-${size.width}.png`);
    });
  });
}

test.describe("optimise sheet and numbers on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("Start is inside the screen when the sheet opens, with the settings scrolling above it", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").tap();
    await expect(page.getByTestId("optimise-panel")).toBeVisible();
    const start = await page.getByTestId("optimise-start").boundingBox();
    expect(start).not.toBeNull();
    expect((start?.y ?? -1) + (start?.height ?? 0)).toBeLessThanOrEqual(780);
    expect(start?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect(start?.height ?? 0).toBeGreaterThanOrEqual(44);
    await shot(page, "ux2-optimise-360.png");
  });

  const sheetBox = async (page: Page) =>
    (await page.getByTestId("build-sheet").boundingBox()) ?? { y: 0, height: 0 };
  const hostHeight = async (page: Page) => (await page.getByTestId("canvas-host").boundingBox())?.height ?? 0;

  test("the sheet peeks with four tiles and the next action; pulled up it lists every number and the rows", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await shot(page, "b2-peek-360.png");
    const handle = page.getByTestId("sheet-handle");
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    const peek = await sheetBox(page);
    const tree = await hostHeight(page);
    const bottom = peek.y + peek.height;
    // the four tiles and the next-action card lie inside the peek, inside the screen
    for (const id of ["stat-TotalDPS", "stat-Life", "stat-TotalEHP", "lowest-resist", "next-action"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box, id).not.toBeNull();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
      expect((box?.y ?? 0) + (box?.height ?? 0), `${id} inside the peek`).toBeLessThanOrEqual(bottom + 1);
      expect(box?.y ?? 0, id).toBeGreaterThanOrEqual(peek.y);
    }
    // the damage tile says which gear the numbers assume only for a made build; here an import: no such line
    await expect(page.getByTestId("lowest-resist-label")).toHaveText("Lightning resistance");
    await expect(page.getByTestId("lowest-resist-value")).toHaveText("-10%");
    await expect(page.getByTestId("lowest-resist-note")).toHaveText("85% under its maximum of 75%");
    await expect(page.getByTestId("stat-Life-note")).toHaveText("Energy Shield 150");
    // the other numbers stay in the page, taking no room
    expect(((await page.getByTestId("stat-Mana").boundingBox())?.width ?? 99) <= 2).toBe(true);
    // the main skill select is below the peek
    expect((await page.getByTestId("main-skill").boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(bottom - 1);
    // the floating buttons are above the sheet
    for (const id of ["search-toggle", "fit", "undo", "redo"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0), id).toBeLessThanOrEqual(peek.y + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await handle.tap();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await shot(page, "b2-open-360.png");
    const pulled = await sheetBox(page);
    expect(pulled.height).toBeGreaterThan(peek.height + 100);
    expect(pulled.y + pulled.height).toBeLessThanOrEqual(780);
    // the tree keeps its size: the sheet lies over it
    expect(await hostHeight(page)).toBe(tree);
    for (const key of [
      "TotalDPS",
      "Life",
      "Mana",
      "Spirit",
      "TotalEHP",
      "Armour",
      "Evasion",
      "FireResist",
      "ColdResist",
      "LightningResist",
      "ChaosResist",
    ]) {
      const box = await page.getByTestId(`stat-${key}`).boundingBox();
      expect(box?.width ?? 0, key).toBeGreaterThan(40);
      expect((box?.x ?? 0) + (box?.width ?? 0), key).toBeLessThanOrEqual(360);
    }
    await expect(page.getByTestId("main-skill")).toBeVisible();
    await handle.tap();
    await expect(handle).toHaveAttribute("aria-expanded", "false");
  });

  test("the optimiser's panel is opaque: setup and proposal at 360 px", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("optimise-open").tap();
    await expect(page.getByTestId("optimise-panel")).toBeVisible();
    const colour = await page
      .getByTestId("optimise-panel")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(colour).toBe("rgb(26, 22, 18)");
    // nothing of the sheet shows above the panel
    const panel = await page.getByTestId("optimise-panel").boundingBox();
    const sheet = await page.getByTestId("build-sheet").boundingBox();
    expect(panel?.y ?? 0).toBeLessThanOrEqual((sheet?.y ?? 0) + 1);
    await shot(page, "b4-optimise-setup-360.png");
    await page.getByTestId("optimise-start").tap();
    await expect(page.getByTestId("optimise-apply")).toBeVisible();
    await shot(page, "b4-optimise-proposal-360.png");
  });

  test("with free points Optimise is the main action", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await expect(page.getByTestId("next-action")).toContainText("points not spent");
    await expect(page.getByTestId("next-action")).toContainText("Optimise looks for where they help most.");
    await expect(page.getByTestId("optimise-open")).not.toHaveClass(/secondary/);
    await expect(page.getByTestId("guide-open")).toHaveClass(/secondary/);
  });

  test("a jump to a node centres it in the free part: below the Node value row, above the buttons", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await page.evaluate((id) => window.__planner?.focus(id, 0.6), N.K);
    const p = await page.evaluate(async (id) => {
      const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
      await frame();
      await frame();
      return window.__planner?.nodeScreen(id) ?? null;
    }, N.K);
    const row = await page.locator(".heat-control").boundingBox();
    const floating = await page.locator(".float-actions").boundingBox();
    expect(p && row && floating).toBeTruthy();
    const top = (row?.y ?? 0) + (row?.height ?? 0);
    const bottom = floating?.y ?? 0;
    expect(p?.y ?? 0).toBeGreaterThan(top);
    expect(p?.y ?? 9999).toBeLessThan(bottom);
    // in the middle of that part, give or take a few pixels
    expect(Math.abs((p?.y ?? 0) - (top + bottom) / 2)).toBeLessThanOrEqual(12);
  });

  test("a selected node takes the sheet away and Close brings it back", async ({ page }) => {
    await open(page);
    await importBuild(page);
    const p = await nodePoint(page, N.A1);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId("selection-bar")).toBeVisible();
    await expect(page.getByTestId("build-sheet")).toBeHidden();
    await shot(page, "b2-node-selected-360.png");
    const buttons = await page
      .getByTestId("selection-bar")
      .locator("button")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    expect(buttons[0]).toBe("selection-close");
    await page.getByTestId("selection-close").tap();
    await expect(page.getByTestId("build-sheet")).toBeVisible();
  });

  test("a tapped allocated node offers Close first and Remove as the secondary button", async ({ page }) => {
    await open(page);
    await importBuild(page);
    // the imported build holds the node; tapping it once must offer Remove (tapping Apply first would remove it, and
    // the test then depended on when the import's own state came back)
    await expect.poll(() => allocatedIds(page)).toContain(N.A1);
    const p = await nodePoint(page, N.A1);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId("selection-apply")).toHaveText("Remove");
    await expect(page.getByTestId("selection-apply")).toHaveClass(/secondary/);
    await expect(page.getByTestId("selection-apply")).not.toHaveClass(/(^|\s)danger(\s|$)/);
    expect(await page.getByTestId("selection-close").evaluate((el) => el.matches(".secondary"))).toBe(true);
    const close = await page.getByTestId("selection-close").boundingBox();
    const apply = await page.getByTestId("selection-apply").boundingBox();
    expect(close?.y ?? 99).toBeLessThan(apply?.y ?? 0);
  });

  test("Fit frames every allocated node, clear of the rows above and the buttons below", async ({ page }) => {
    await open(page);
    await importBuild(page);
    for (const id of [N.A1, N.A2, N.B1]) {
      const p = await nodePoint(page, id);
      await page.touchscreen.tap(p.x, p.y);
      await page.getByTestId("selection-apply").tap();
      await page.getByTestId("selection-close").tap();
    }
    // look at a far corner, then fit
    await page.evaluate((id) => window.__planner?.focus(id, 0.6), N.K);
    await page.getByTestId("fit").tap();
    await expect(page.getByTestId("fit")).toBeVisible();
    await page.waitForTimeout(400);
    const host = await page.getByTestId("canvas-host").boundingBox();
    const row = await page.locator(".heat-control").boundingBox();
    const floating = await page.locator(".float-actions").boundingBox();
    expect(host && row && floating).toBeTruthy();
    for (const id of [N.S, N.A1, N.A2, N.B1]) {
      const p = await nodePoint(page, id);
      expect(p.x, `node ${id} x`).toBeGreaterThanOrEqual(host?.x ?? 0);
      expect(p.x, `node ${id} x`).toBeLessThanOrEqual((host?.x ?? 0) + (host?.width ?? 0));
      expect(p.y, `node ${id} below the row`).toBeGreaterThanOrEqual((row?.y ?? 0) + (row?.height ?? 0));
      expect(p.y, `node ${id} above the buttons`).toBeLessThanOrEqual(floating?.y ?? 0);
    }
    await shot(page, "tr-fit-360.png");
  });
});
