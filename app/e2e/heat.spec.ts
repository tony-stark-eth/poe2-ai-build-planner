import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, N, nodePoint, ready, serveFixture } from "./support";

// The heat map of node value, with a fake engine in the page (no network). The fake builds hold A1 and A2; every
// other node gets a value that does not depend on anything but its id, so the tests know what to expect.
const out = process.env.E2E_OUT;

const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

interface FakeHook {
  /** Answers of nodePower wait for `release()` while this is true. */
  holdPower: boolean;
  release(): void;
  calls: string[];
}

async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const stats = (dps: number) => ({
      TotalDPS: dps,
      CombinedDPS: 100000,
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
    let allocated = [101, 102];
    const gates: Array<() => void> = [];
    const fake: { holdPower: boolean; release(): void; calls: string[] } = {
      holdPower: false,
      release() {
        for (const g of gates.splice(0)) g();
      },
      calls: [],
    };
    // Gain of each node on the damage number; the defence numbers are half of them.
    const gain: Record<number, number> = { 103: 1000, 104: 1000, 105: 500, 106: 8000, 107: 2000 };
    const pool = {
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
            stats: stats(1000),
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
            stats: stats(tree.nodes.length * 1000),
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
      // 103 and 104 do the same, so they are one group.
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
        const factor = stat === "TotalEHP" ? 0.5 : 1;
        const power: Record<string, number | null> = {};
        for (const id of ids) power[String(id)] = (gain[id] ?? 0) * factor;
        return {
          status: "ok",
          value: {
            base: stats(1000),
            power,
            attributes: { strength: 200 * factor, dexterity: 0, intelligence: 1100 * factor },
          },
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
  });
}

async function open(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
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

const sprites = (page: Page) => page.evaluate(() => window.__planner?.heatSprites() ?? -1);
const glow = (page: Page, id: number) => page.evaluate((i) => window.__planner?.heatOf(i) ?? null, id);
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.calls);
const setHold = (page: Page, hold: boolean) =>
  page.evaluate((h) => {
    const f = (window as unknown as { __fake: FakeHook }).__fake;
    f.holdPower = h;
    if (!h) f.release();
  }, hold);

/** The screenshot goes to the output directory when there is one. */
async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

test.describe("heat map, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the control is absent before an import and present after", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("heat-control")).toHaveCount(0);
    await importBuild(page);
    const control = page.getByTestId("heat-control");
    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute("role", "radiogroup");
    await expect(control).toContainText("Node value");
    await expect(page.getByRole("radio")).toHaveText(["Off", "Damage", "Defence"]);
    await expect(page.getByTestId("heat-off")).toHaveAttribute("aria-checked", "true");
    expect(await sprites(page)).toBe(0);
    expect(await calls(page)).not.toContain("powerGroups");
  });

  test("Damage: progress, glows, the strongest node is the brightest, node line shows the gain", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await setHold(page, true);
    await page.getByTestId("heat-damage").click();
    await expect(page.getByTestId("heat-damage")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("heat-progress")).toBeVisible();
    expect(await sprites(page)).toBe(0);
    await setHold(page, false);
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    await expect.poll(() => sprites(page)).toBe(5);

    // close up, so that the glows can be seen
    await page.evaluate((id) => window.__planner?.focus(id, 0.3), N.B3);
    // 103 and 104 are one group: both have the value of the first
    const a = await glow(page, N.B1);
    const b = await glow(page, N.B2);
    expect(a?.alpha).toBeCloseTo(b?.alpha ?? -1);
    // the glows of allocated nodes do not exist
    expect(await glow(page, N.A1)).toBeNull();
    const strongest = await glow(page, N.T);
    const weakest = await glow(page, N.B3);
    expect(strongest?.alpha).toBeCloseTo(0.9);
    expect(strongest?.alpha ?? 0).toBeGreaterThan(weakest?.alpha ?? 1);
    expect(strongest?.diameter ?? 0).toBeGreaterThan(weakest?.diameter ?? Number.POSITIVE_INFINITY);
    expect(strongest?.tint).toBe(0xb4ffd0);
    expect(await glow(page, N.K)).not.toBeNull();

    // the node line: gain in percent of the build's number
    const p = await nodePoint(page, N.T);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip")).toBeVisible();
    await expect(page.getByTestId("node-value")).toHaveText("Damage +8.0 %");
    const k = await nodePoint(page, N.K);
    await page.mouse.move(k.x, k.y);
    await expect(page.getByTestId("node-value")).toHaveText("Damage +2.0 %");
    await shot(page, "heat-map-1280.png");
    // nodes of the build have no value line
    const own = await nodePoint(page, N.A1);
    await page.mouse.move(own.x, own.y);
    await expect(page.getByTestId("tooltip")).toBeVisible();
    await expect(page.getByTestId("node-value")).toHaveCount(0);
    await page.mouse.move(5, 5);
  });

  test("Defence asks for the other number and replaces the picture", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => sprites(page)).toBe(5);
    await page.getByTestId("heat-defence").click();
    await expect
      .poll(async () => (await calls(page)).some((c) => c.startsWith("nodePower:TotalEHP")))
      .toBe(true);
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    const p = await nodePoint(page, N.T);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("node-value")).toHaveText("Defence +2.0 %");
  });

  test("a change of the tree calculates again, and the new node has no glow", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => sprites(page)).toBe(5);
    const before = (await calls(page)).filter((c) => c.startsWith("nodePower")).length;

    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect.poll(() => glow(page, N.T)).toBeNull();
    await expect
      .poll(async () => (await calls(page)).filter((c) => c.startsWith("nodePower")).length)
      .toBeGreaterThan(before);
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    await expect.poll(() => sprites(page)).toBe(4);
    expect(await glow(page, N.K)).not.toBeNull();
  });

  test("while it recalculates after a change the old glows stay, marked as updating", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => sprites(page)).toBe(5);

    await setHold(page, true);
    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId("heat-progress")).toBeVisible();
    // the allocated node has lost its glow at once, the others keep theirs
    await expect.poll(() => glow(page, N.T)).toBeNull();
    expect(await sprites(page)).toBe(4);
    expect(await glow(page, N.K)).not.toBeNull();
    // the value of a node is not shown as a number before it is calculated again
    await page.evaluate((id) => window.__planner?.focus(id, 0.3), N.B3);
    const k = await nodePoint(page, N.K);
    await page.mouse.move(k.x, k.y);
    await expect(page.getByTestId("node-value")).toHaveText("Damage: updating");
    await expect(page.getByTestId("node-value")).toHaveAttribute("data-stale", "true");

    await setHold(page, false);
    await expect(page.getByTestId("heat-progress")).toHaveCount(0);
    await expect(page.getByTestId("node-value")).toHaveText("Damage +2.0 %");
    await expect(page.getByTestId("node-value")).not.toHaveAttribute("data-stale", "true");
    expect(await sprites(page)).toBe(4);
  });

  test("Off removes every glow", async ({ page }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => sprites(page)).toBe(5);
    await page.getByTestId("heat-off").click();
    await expect(page.getByTestId("heat-off")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => sprites(page)).toBe(0);
    const p = await nodePoint(page, N.T);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip")).toBeVisible();
    await expect(page.getByTestId("node-value")).toHaveCount(0);
  });
});

test.describe("heat map, phone", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true, isMobile: true });

  test("the control stays inside the screen and clear of the selection bar and the target bar", async ({
    page,
  }) => {
    await open(page);
    await importBuild(page);
    await page.getByTestId("heat-damage").click();
    await expect.poll(() => sprites(page)).toBe(5);
    const control = page.getByTestId("heat-control");
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(448);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    for (const id of ["heat-off", "heat-damage", "heat-defence"]) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b?.height ?? 0).toBeGreaterThanOrEqual(40);
    }

    // tap a node: the selection bar opens at the bottom
    const p = await nodePoint(page, N.T);
    await page.touchscreen.tap(p.x, p.y);
    const bar = page.getByTestId("selection-bar");
    await expect(bar).toBeVisible();
    await expect(page.getByTestId("node-value")).toHaveText("Damage +8.0 %");
    const barBox = await bar.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(barBox?.y ?? 0);

    // mark it as a target: the target bar sits below the control
    await page.getByTestId("selection-target").click();
    await page.getByTestId("selection-close").click();
    const target = page.getByTestId("target-bar");
    await expect(target).toBeVisible();
    const tBox = await target.boundingBox();
    expect(tBox?.y ?? 0).toBeGreaterThanOrEqual((box?.y ?? 0) + (box?.height ?? 0));
    await page.evaluate((id) => window.__planner?.focus(id, 0.22), N.B3);
    await shot(page, "heat-map-448.png");
  });
});
