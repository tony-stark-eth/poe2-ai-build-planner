import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import {
  action,
  allocatedIds,
  closeMore,
  fixtureTree,
  N,
  nodePoint,
  openMore,
  ready,
  serveFixture,
} from "./support";

// Tree mode: a tree version Path of Building 2 does not know yet. The app shows the tree without numbers and starts
// no engine. The invented source "9.9.0" stands for such a version; the real source 0.5.5 is known to the manifest.

const out = process.env.E2E_OUT;
const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

const BASE = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export";
const UNKNOWN = { version: "9.9.0", commit: "9999999999999999999999999999999999999999", baseUrl: BASE };
const KNOWN = { version: "0.5.5", commit: "bd87e6512c92b868542eddfb1ba4ea8b6dc2da36", baseUrl: BASE };

/** Replaces the list of sources (test hook) and fakes the engine; counts how often the app starts it. */
async function setup(page: Page, sources: unknown[]): Promise<void> {
  await page.addInitScript((list) => {
    const w = window as unknown as Record<string, unknown>;
    w.__plannerSources = list;
    w.__engineStarts = 0;
    const stats = {
      TotalDPS: 1000,
      CombinedDPS: 0,
      AverageDamage: 0,
      Life: 4321,
      Mana: 812,
      EnergyShield: 150,
      Spirit: 100,
      TotalEHP: 100000,
      Armour: 0,
      Evasion: 0,
      FireResist: 0,
      ColdResist: 0,
      LightningResist: 0,
      ChaosResist: 0,
      Str: 0,
      Dex: 0,
      Int: 0,
      Ward: 0,
      ReqStr: 0,
      ReqDex: 0,
      ReqInt: 0,
      SpiritUnreserved: 100,
    };
    const pool = {
      size: 1,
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
            skillGroups: [{ index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] }],
            mainSkillGroup: 1,
            stats,
            points: { extra: 0, freeNodes: [] },
          },
        };
      },
      async setTree() {
        return { status: "ok", value: { stats, unknownNodes: [], points: { extra: 0, freeNodes: [] } } };
      },
      async uncounted() {
        return { status: "ok", value: [] };
      },
    };
    w.__plannerEngine = async (onProgress: (p: unknown) => void) => {
      (w.__engineStarts as number)++;
      onProgress("start");
      return pool;
    };
  }, sources);
  await serveFixture(page);
}

/** Requests that would download Path of Building 2 files. */
function watchEngineFiles(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (/PathOfBuilding|\.wasm$|engine\//.test(r.url())) seen.push(r.url());
  });
  return seen;
}

const starts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __engineStarts: number }).__engineStarts);

async function clickNode(page: Page, id: number) {
  // Let the layout settle (a notice row above the tree moves the canvas) before the point is read.
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

async function open(page: Page) {
  await page.goto("/");
  await ready(page);
}

/** Choosing a version stores the choice and reloads the page; the More sheet is gone with the reload. */
async function pickVersion(page: Page, version: string): Promise<void> {
  await openMore(page);
  const loaded = page.waitForEvent("load");
  await page.getByTestId("version-select").selectOption(version);
  await loaded;
  await ready(page);
}

test.describe("tree mode", () => {
  test.use({ viewport: { width: 448, height: 900 } });

  test("a tree PoB2 does not know: one sentence, no numbers, no engine, and the planner works", async ({
    page,
  }) => {
    const engineFiles = watchEngineFiles(page);
    await setup(page, [UNKNOWN]);
    await open(page);
    await expect(page.getByTestId("tree-mode")).toHaveText(
      "Path of Building 2 does not know this version of the tree yet, so there are no numbers. Planning, search and the export for the game work; the numbers come with an update of the app, usually within days of a new game version.",
    );
    for (const id of [
      "stat-pairs",
      "main-skill",
      "import-open",
      "newbuild-open",
      "copy-code",
      "uncounted",
      "heat-control",
      "optimise-open",
      "stats-progress",
      "stats-retry",
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }
    await expect(page.getByTestId("version-select")).toHaveCount(0);
    await expect(page.getByTestId("tree-mode-switch")).toHaveCount(0);
    await expect(page.getByTestId("data-version")).toHaveText("9.9.0");

    await clickNode(page, N.T);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    await shot(page, "treemode-448.png");
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot(page, "treemode-1280.png");
    await page.setViewportSize({ width: 448, height: 900 });

    // It survives a reload, and still no engine.
    await page.waitForTimeout(400);
    await page.reload();
    await ready(page);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(page.getByTestId("tree-mode")).toBeVisible();

    await page.getByTestId("debug-toggle").click();
    await expect(page.getByTestId("engine-off")).toContainText("engine: off (tree 9.9.0 not known to PoB2 ");
    await expect(page.getByTestId("engine-start")).toHaveCount(0);

    expect(await starts(page)).toBe(0);
    expect(engineFiles).toEqual([]);
  });

  test("Export for the game writes the allocated passives of the tree alone, and asks for no engine file", async ({
    page,
  }) => {
    const engineFiles = watchEngineFiles(page);
    await setup(page, [UNKNOWN]);
    await open(page);
    const button = page.getByTestId("export-game");
    await expect(button).toHaveText("Export for the game");
    await expect(button).toBeDisabled();
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await clickNode(page, N.T);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(button).toBeEnabled();
    const download = page.waitForEvent("download");
    await button.click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("Tester build [9.9.0].build");
    const json = JSON.parse(readFileSync((await file.path()) as string, "utf8"));
    expect(json.name).toBe("Tester build");
    expect(json).not.toHaveProperty("ascendancy");
    expect(json.passives).toEqual([N.A1, N.A2, N.T].map((id) => ({ id: `fixture_${id}`, weapon_set: 0 })));
    await expect(page.getByTestId("export-game-done")).toHaveText(
      "Saved. Put the file into Documents/My Games/Path of Exile 2/BuildPlanner, then open the build planner in the game.",
    );
    await shot(page, "export-game-tree-448.png");
    // the next change of the build takes the notice away
    await clickNode(page, N.T);
    await expect(page.getByTestId("export-game-done")).toHaveCount(0);
    await clickNode(page, N.T);
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId("export-game").click();
    await expect(page.getByTestId("export-game-done")).toBeVisible();
    await shot(page, "export-game-tree-1280.png");
    // nothing allocated: disabled again
    await page.getByTestId("reset").click();
    await expect(page.getByTestId("export-game")).toBeDisabled();
    expect(await starts(page)).toBe(0);
    expect(engineFiles).toEqual([]);
  });

  test("with one source, no version setting and the numbers are there", async ({ page }) => {
    await setup(page, [KNOWN]);
    await open(page);
    await expect(page.getByTestId("version-select")).toHaveCount(0);
    await expect(page.getByTestId("tree-mode")).toHaveCount(0);
    await expect(page.getByTestId("import-open")).toBeVisible();
  });

  test("with two sources the player chooses; each version keeps its own build", async ({ page }) => {
    // about 27 s on a quiet machine, with fixed waits and a viewport change: it needs more when the machine is busy
    test.slow();
    await page.setViewportSize({ width: 448, height: 900 });
    await setup(page, [UNKNOWN, KNOWN]);
    await open(page);
    // The newest is the default; PoB2 does not know it.
    const select = page.getByTestId("version-select");
    await openMore(page);
    await expect(select).toHaveValue("9.9.0");
    await expect(page.getByTestId("tree-mode")).toBeVisible();
    expect((await select.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await closeMore(page);
    await clickNode(page, N.A1);
    await page.waitForTimeout(400);
    await shot(page, "treemode-version-setting-448.png");
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot(page, "treemode-version-setting-1280.png");
    await page.setViewportSize({ width: 448, height: 900 });
    expect(await starts(page)).toBe(0);

    // The known version brings the numbers back and has its own, empty, build.
    await pickVersion(page, "0.5.5");
    await expect(page.getByTestId("data-version")).toHaveText("0.5.5");
    await expect(page.getByTestId("tree-mode")).toHaveCount(0);
    await expect(page.getByTestId("import-open")).toBeVisible();
    expect(await allocatedIds(page)).toEqual([]);
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(CODE);
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await clickNode(page, N.B1);
    await page.waitForTimeout(400);

    // Back: the first version has its build, and the choice stays over a reload.
    await pickVersion(page, "9.9.0");
    await expect(page.getByTestId("tree-mode")).toBeVisible();
    expect(await allocatedIds(page)).toEqual([N.A1]);
    await page.reload();
    await ready(page);
    await openMore(page);
    await expect(page.getByTestId("version-select")).toHaveValue("9.9.0");
  });

  test("a note about the data shows as a warning line, in tree mode and with numbers, on a phone too", async ({
    page,
  }) => {
    const note =
      "Invented note: the skill gems are still from the old game version, so numbers may be wrong.";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((text) => {
      (window as unknown as Record<string, unknown>).__plannerDataNote = text;
    }, note);
    await setup(page, [UNKNOWN, KNOWN]);
    await open(page);
    await expect(page.getByTestId("tree-mode")).toBeVisible();
    await expect(page.getByTestId("data-note")).toHaveText(note);
    await expect(page.getByTestId("data-note")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, "data-note-390.png");
    await page.getByTestId("tree-mode-switch").click();
    await ready(page);
    await expect(page.getByTestId("tree-mode")).toHaveCount(0);
    await expect(page.getByTestId("data-note")).toHaveText(note);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("a build stored before builds were kept per version belongs to 0.5.5", async ({ page }) => {
    await setup(page, [UNKNOWN, KNOWN]);
    await open(page);
    // Tree mode offers the way to a version with numbers.
    await expect(page.getByTestId("tree-mode-switch")).toHaveText("Use 0.5.5 with numbers");
    await expect(page.getByTestId("tree-mode")).toContainText(
      'To see numbers now, press "Use 0.5.5 with numbers".',
    );
    await page.getByTestId("tree-mode-switch").click();
    await expect(page.getByTestId("data-version")).toHaveText("0.5.5");
    await ready(page);
    await expect(page.getByTestId("tree-mode-switch")).toHaveCount(0);
    await clickNode(page, N.A1);
    await page.waitForTimeout(400);
    // Move the stored build to the old key.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open("poe2planner-app");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("kv", "readwrite");
            const store = tx.objectStore("kv");
            // The library holds the build now: take it back to the old key and drop the library, so that the takeover runs.
            const index = store.get("library:index");
            index.onsuccess = () => {
              const id = (index.result as { active: Record<string, string> }).active["0.5.5"];
              const get = store.get(`library:tree:${id}`);
              get.onsuccess = () => {
                store.put(get.result, "build:current");
                const keys = store.getAllKeys();
                keys.onsuccess = () => {
                  for (const k of keys.result) if (String(k).startsWith("library:")) store.delete(k);
                };
              };
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await page.reload();
    await ready(page);
    expect(await allocatedIds(page)).toEqual([N.A1]);
  });

  test("an export with new fields and values is drawn, and the Debug panel lists what was ignored", async ({
    page,
  }) => {
    const raw = JSON.parse(fixtureTree());
    raw.somethingNew = { a: 1 };
    raw.groups["1"].jewelSockets = [{ id: 1, x: 0, y: 0 }];
    raw.nodes[String(N.A1)].isTrinket = true;
    raw.nodes[String(N.K)].isKeystone = "yes";
    delete raw.nodes[String(N.B1)].stats;
    delete raw.nodes[String(N.B2)].icon;
    await setup(page, [UNKNOWN]);
    await serveFixture(page, { tree: JSON.stringify(raw) });
    await open(page);
    await expect(page.getByTestId("error-message")).toHaveCount(0);
    await clickNode(page, N.T);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await page.getByTestId("debug-toggle").click();
    const notes = page.getByTestId("format-notes");
    await expect(notes).toContainText("somethingNew: unknown field, ignored");
    await expect(notes).toContainText("groups.1.jewelSockets: unknown field, ignored");
    await expect(notes).toContainText(`nodes.${N.A1}.isTrinket: unknown field, ignored`);
    await expect(notes).toContainText(`nodes.${N.K}.isKeystone: is not true or false`);
    await expect(notes).toContainText(`nodes.${N.B1}.stats: is missing`);
    await expect(notes).toContainText(`nodes.${N.B2}.icon: is missing`);
    await shot(page, "treemode-format-notes-448.png");
  });

  test("an export with a broken required field shows the error with the path, not a blank page", async ({
    page,
  }) => {
    const raw = JSON.parse(fixtureTree());
    raw.nodes[String(N.A1)].x = "left";
    await setup(page, [UNKNOWN]);
    await serveFixture(page, { tree: JSON.stringify(raw) });
    await page.goto("/");
    await expect(page.getByTestId("error-message")).toContainText(`field "nodes.${N.A1}.x" must be a number`);
  });
});
