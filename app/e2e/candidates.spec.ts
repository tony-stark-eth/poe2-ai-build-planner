import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, ready, serveFixture } from "./support";

// Screenshots go to this directory when it is set (outside the repository).
const out = process.env.E2E_OUT;

const XML = '<PathOfBuilding2><Build className="Tester" level="1"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

// Three arms of seven nodes, each ending in a notable that pays, and the player's own arm of four nodes that pays nothing.
// The arms cost 21 points, the build has 20 free: one point must come from the old arm.
const START = 100;
const ARMS = [
  { first: 111, name: "Alpha Peak", angle: -2.4, gain: 6000 },
  { first: 121, name: "Beta Peak", angle: -1.6, gain: 4000 },
  { first: 131, name: "Gamma Peak", angle: -0.8, gain: 2000 },
];
const OLD = [141, 142, 143, 144];
const PEAK = (arm: (typeof ARMS)[number]) => arm.first + 6;

function branchTree(): string {
  interface Spec {
    id: number;
    name: string;
    x: number;
    y: number;
    notable?: boolean;
  }
  const specs: Spec[] = [{ id: START, name: "TESTER", x: 0, y: 0 }];
  const links: [number, number][] = [];
  for (const arm of ARMS) {
    for (let k = 0; k < 7; k++) {
      const id = arm.first + k;
      const r = 300 * (k + 1);
      specs.push({
        id,
        name: k === 6 ? arm.name : `${arm.name} step ${k + 1}`,
        x: Math.round(r * Math.cos(arm.angle)),
        y: Math.round(-r * Math.sin(arm.angle)),
        ...(k === 6 && { notable: true }),
      });
      links.push([k === 0 ? START : id - 1, id]);
    }
  }
  OLD.forEach((id, k) => {
    specs.push({ id, name: `Old ${k + 1}`, x: 300 * (k + 1), y: 900 });
    links.push([k === 0 ? START : id - 1, id]);
  });
  const nodes: Record<string, unknown> = {
    root: { group: 0, orbit: 0, orbitIndex: 0, out: [], in: [], edges: [] },
  };
  for (const s of specs) {
    nodes[String(s.id)] = {
      id: `branch_${s.id}`,
      skill: s.id,
      name: s.name,
      icon: "Art/Fixture/icon.png",
      stats: [],
      group: 1,
      orbit: 0,
      orbitIndex: 0,
      x: s.x,
      y: s.y,
      out: links.filter(([a]) => a === s.id).map(([, b]) => String(b)),
      in: links.filter(([, b]) => b === s.id).map(([a]) => String(a)),
      edges: [],
      ...(s.notable ? { isNotable: true } : {}),
      ...(s.id === START ? { classStartIndex: [0] } : {}),
    };
  }
  return JSON.stringify({
    tree: "Fixture",
    classes: [{ name: "Tester", base_str: 10, base_dex: 10, base_int: 10, ascendancies: [] }],
    groups: { "1": { x: 0, y: 0, orbits: [0], nodes: specs.map((s) => String(s.id)) } },
    nodes,
    edges: links.map(([from, to]) => ({ from, to })),
    jewelSlots: [],
    min_x: -3000,
    min_y: -3000,
    max_x: 3000,
    max_y: 3000,
  });
}

/** A fake engine whose damage is the sum of the values of the nodes the tree holds. */
async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript(
    (setup: { gains: Record<number, number>; old: number[] }) => {
      const gain = setup.gains;
      const dpsOf = (nodes: number[]) => 1000 + nodes.reduce((sum, id) => sum + (gain[id] ?? 0), 0);
      // taking a peak costs defence: Alpha nothing, Beta 8 %, Gamma 12 % (a trade-off the floors cut at different places)
      const defenceCost: Record<number, number> = { 127: 0.08, 137: 0.12 };
      const ehpOf = (nodes: number[]) =>
        Math.round(
          100000 * (1 - nodes.reduce((sum, id) => sum + (fake.trade ? (defenceCost[id] ?? 0) : 0), 0)),
        );
      const stats = (dps: number, nodes: number[] = []) => ({
        TotalDPS: dps,
        CombinedDPS: dps * 10,
        AverageDamage: 0,
        Life: 4321,
        Mana: 812,
        EnergyShield: 150,
        Spirit: 100,
        TotalEHP: ehpOf(nodes),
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
      let allocated = [...setup.old];
      const fake = { calls: [] as string[], delayMs: 5, trade: true };

      const pool = {
        size: 2,
        async loadBuild() {
          return {
            status: "ok",
            value: {
              className: "Tester",
              ascendancyName: "",
              level: 1,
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
          fake.calls.push(`setTree:${tree.nodes.length}`);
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
          return { status: "ok", value: [] };
        },
        async nodePower(stat: string, ids: number[]) {
          await new Promise((r) => setTimeout(r, 5));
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
          await new Promise((r) => setTimeout(r, fake.delayMs));
          return {
            status: "ok",
            value: candidates.map((c) => {
              const nodes = [...allocated.filter((id) => !c.remove.includes(id)), ...c.add];
              return stats(dpsOf(nodes), nodes);
            }),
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
    {
      gains: Object.fromEntries(ARMS.map((a) => [PEAK(a), a.gain])),
      old: OLD,
    },
  );
}

async function toProposal(page: Page) {
  await fakeEngine(page);
  await serveFixture(page, { tree: branchTree() });
  await page.goto("/");
  await ready(page);
  await (await action(page, "import-open")).click();
  await page.getByTestId("import-code").fill(CODE);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
  await page.getByTestId("optimise-open").click();
  await page.getByTestId("optimise-move-5").click();
  await page.getByTestId("optimise-start").click();
  await expect(page.getByTestId("optimise-apply")).toBeVisible();
  // the figures have come
  await expect(page.getByTestId("optimise-branch-figure").first()).not.toHaveText("…");
}

const dps = (page: Page) => page.getByTestId("stat-TotalDPS-value");
const look = (page: Page, id: number) => page.evaluate((i) => window.__planner?.lookOf(i) ?? -1, id);
const ADD = 2;

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

const row = (page: Page, key: string) => page.getByTestId(`optimise-row-${key}`);

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`proposals of one search, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("three choices; Bold changes totals, tree and branches; Apply takes the chosen one", async ({
      page,
    }) => {
      await toProposal(page);
      const choices = page.getByTestId("candidates");
      await expect(choices).toBeVisible();
      await expect(choices.getByRole("radio")).toHaveCount(3);
      await expect(page.getByTestId("candidate-balanced")).toHaveAttribute("aria-checked", "true");
      // each choice names its two figures
      await expect(page.getByTestId("candidate-safe")).toContainText(/^Safe\+\d+ % damage, [+-]0 % defence$/);
      await expect(page.getByTestId("candidate-bold")).toContainText(/damage, -\d+ % defence/);
      const box = await page.getByTestId("candidate-bold").boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

      // balanced: Alpha and Beta
      await expect(row(page, "TotalDPS")).toContainText("110,000");
      await expect(page.getByTestId("optimise-headline")).toHaveText(/^14 nodes added, \d+ removed$/);
      await expect(page.locator('[data-testid="optimise-branch"][data-kind="added"]')).toHaveCount(2);
      expect(await look(page, PEAK(ARMS[2] as (typeof ARMS)[number]))).not.toBe(ADD);

      await page.getByTestId("candidate-bold").click();
      await expect(page.getByTestId("candidate-bold")).toHaveAttribute("aria-checked", "true");
      await expect(row(page, "TotalDPS")).toContainText("130,000");
      await expect(page.getByTestId("optimise-headline")).toHaveText(/^21 nodes added, \d+ removed$/);
      await expect(page.locator('[data-testid="optimise-branch"][data-kind="added"]')).toHaveCount(3);
      expect(await look(page, PEAK(ARMS[2] as (typeof ARMS)[number]))).toBe(ADD);
      await shot(page, `candidates-bold-${size.width}.png`);

      await page.getByTestId("candidate-safe").click();
      await expect(row(page, "TotalDPS")).toContainText("70,000");
      await expect(page.locator('[data-testid="optimise-branch"][data-kind="added"]')).toHaveCount(1);

      // Apply takes the chosen proposal: bold again
      await page.getByTestId("candidate-bold").click();
      await expect(row(page, "TotalDPS")).toContainText("130,000");
      await page.getByTestId("optimise-apply").click();
      await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
      await expect(dps(page)).toHaveText("130,000");
      expect(await allocatedIds(page)).toContain(PEAK(ARMS[2] as (typeof ARMS)[number]));
    });

    test("a search with one distinct tree shows no row", async ({ page }) => {
      await fakeEngine(page);
      await serveFixture(page, { tree: branchTree() });
      await page.goto("/");
      await ready(page);
      await page.evaluate(() => {
        (window as unknown as { __fake: { trade: boolean } }).__fake.trade = false;
      });
      await (await action(page, "import-open")).click();
      await page.getByTestId("import-code").fill(CODE);
      await page.getByTestId("import-submit").click();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await page.getByTestId("optimise-open").click();
      await page.getByTestId("optimise-move-5").click();
      await page.getByTestId("optimise-start").click();
      await expect(page.getByTestId("optimise-apply")).toBeVisible();
      await expect(page.getByTestId("candidates")).toHaveCount(0);
    });
  });
}
