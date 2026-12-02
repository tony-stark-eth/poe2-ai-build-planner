import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, N, nodePoint, ready, serveFixture } from "./support";

// Screenshots go to this directory when it is set (outside the repository).
const out = process.env.E2E_OUT;

const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

interface FakeHook {
  hold: boolean;
  heldCalls: number;
  holdPower: boolean;
  release(): void;
  calls: string[];
  /** Every candidate the search asked for. */
  asked: { add: number[]; remove: number[] }[];
}

/**
 * A fake engine where node 102 (the second node of the player's own arm) hurts the damage, so a search that may move
 * points takes it back, and node 106 pays a lot, so a search takes it. What it asks for is recorded in `asked`.
 */
async function fakeEngine(page: Page, needStr = 0): Promise<void> {
  await page.addInitScript((needStr: number) => {
    const gain: Record<number, number> = { 102: -500, 103: 1000, 104: 1000, 105: 500, 106: 8000, 107: 2000 };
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
      release(): void;
      calls: string[];
      asked: { add: number[]; remove: number[] }[];
    } = {
      hold: false,
      heldCalls: 0,
      holdPower: false,
      release() {
        for (const g of gates.splice(0)) g();
      },
      calls: [],
      asked: [],
    };
    const pool = {
      size: 2,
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
        fake.asked.push(...candidates);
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
  }, needStr);
}

async function open(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__planner?.atlas())).toBe("ready");
  await (await action(page, "import-open")).click();
  await page.getByTestId("import-code").fill(CODE);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

const look = (page: Page, id: number) => page.evaluate((i) => window.__planner?.lookOf(i) ?? -1, id);
const ADD = 2;
const REMOVE = 4;
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.asked);
const clearAsked = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __fake: FakeHook }).__fake.asked = [];
  });

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

/** Taps a node (touch) and presses the pin button of the selection bar. */
async function pin(page: Page, id: number, label: string) {
  const p = await nodePoint(page, id);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.getByTestId("selection-pin")).toHaveText(label);
  await page.getByTestId("selection-pin").click();
}

async function search(page: Page) {
  await clearAsked(page);
  await page.getByTestId("optimise-open").click();
  await page.getByTestId("optimise-move-10").click();
  await page.getByTestId("optimise-start").click();
  await expect(page.getByTestId("optimise-apply")).toBeVisible();
}

test.describe("keep and avoid nodes", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true, isMobile: true });

  test("without marks the search takes node 106 and gives node 102 back", async ({ page }) => {
    await open(page);
    await search(page);
    expect(await look(page, N.T)).toBe(ADD);
    expect(await look(page, N.A2)).toBe(REMOVE);
    await expect(page.getByTestId("pins-line")).toHaveCount(0);
  });

  test("a kept node stays, an avoided node is not taken; the line and Clear; a reload keeps the marks", async ({
    page,
  }) => {
    await open(page);
    // keep the node the search would give back, avoid the one it would take
    await pin(page, N.A2, "Keep");
    await expect(page.getByTestId("node-pin")).toHaveText("Kept: the search leaves it in");
    await page.getByTestId("selection-close").click();
    await pin(page, N.T, "Avoid");
    await expect(page.getByTestId("node-pin")).toHaveText("Avoided: the search does not take it");
    // both marked nodes above the selection bar
    await page.evaluate((id) => window.__planner?.focus(id, 0.14), N.T);
    await shot(page, "pins-tree-448.png");
    await page.getByTestId("selection-close").click();

    await clearAsked(page);
    await page.getByTestId("optimise-open").click();
    await expect(page.getByTestId("pins-line")).toContainText("1 node kept, 1 avoided");
    await shot(page, "pins-line-448.png");
    await page.getByTestId("optimise-move-10").click();
    await page.getByTestId("optimise-start").click();
    // a proposal, or "no better tree" when the marks leave nothing worth doing
    await expect(page.getByTestId("optimise-apply").or(page.getByTestId("optimise-empty"))).toBeVisible();
    expect(await look(page, N.A2)).not.toBe(REMOVE);
    expect(await look(page, N.T)).not.toBe(ADD);
    const calls = await asked(page);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.remove).not.toContain(N.A2);
      expect(c.add).not.toContain(N.T);
    }
    await page.getByTestId("optimise-close").click();

    // the marks survive a reload
    await page.waitForTimeout(400);
    await page.reload();
    await ready(page);
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await page.getByTestId("optimise-open").click();
    await expect(page.getByTestId("pins-line")).toContainText("1 node kept, 1 avoided");

    // Clear takes both away, and the search is free again
    await page.getByTestId("pins-clear").click();
    await expect(page.getByTestId("pins-line")).toHaveCount(0);
    await page.getByTestId("optimise-close").click();
    const p = await nodePoint(page, N.A2);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId("selection-pin")).toHaveText("Keep");
  });

  test("removing a kept node by hand releases it, and a new import clears the marks", async ({ page }) => {
    await open(page);
    await pin(page, N.A2, "Keep");
    await page.getByTestId("selection-close").click();
    await pin(page, N.T, "Avoid");
    await page.getByTestId("selection-close").click();
    // take the avoided node by hand: it is allowed again
    const t = await nodePoint(page, N.T);
    await page.touchscreen.tap(t.x, t.y);
    await page.getByTestId("selection-apply").click();
    await expect(page.getByTestId("selection-pin")).toHaveText("Keep");
    await page.getByTestId("selection-close").click();
    // remove the kept node by hand: it is released
    const a = await nodePoint(page, N.A2);
    await page.touchscreen.tap(a.x, a.y);
    await expect(page.getByTestId("selection-pin")).toHaveText("Release");
    await page.getByTestId("undo").click();
    await page.getByTestId("selection-close").click();
    expect((await allocatedIds(page)).length).toBeGreaterThan(0);

    // a new import clears everything
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(CODE);
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await page.getByTestId("optimise-open").click();
    await expect(page.getByTestId("pins-line")).toHaveCount(0);
  });
});

test.describe("keep and avoid with the mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the key K marks the node under the pointer", async ({ page }) => {
    await open(page);
    // The view may still settle after the import, so ask for the node's place again until the pointer is on it.
    await expect(async () => {
      const p = await nodePoint(page, N.A2);
      await page.mouse.move(p.x + 2, p.y + 2);
      await page.mouse.move(p.x, p.y);
      await expect(page.getByTestId("tooltip")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.press("k");
    await expect(page.getByTestId("node-pin")).toHaveText("Kept: the search leaves it in");
    await page.keyboard.press("k");
    await expect(page.getByTestId("node-pin")).toHaveCount(0);
  });
});
