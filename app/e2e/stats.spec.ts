import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, N, nodePoint, ready, serveFixture } from "./support";

// The stats bar and the import dialog. The fixed tests use a fake engine (window.__plannerEngine, no network); the
// @live test downloads Path of Building 2 and imports a reference build.
const out = process.env.E2E_OUT;
const here = dirname(fileURLToPath(import.meta.url));
const reference = resolve(here, "../engine/reference");

const encode = (xml: string) =>
  deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const decode = (code: string) =>
  inflateSync(Buffer.from(code.replace(/-/g, "+").replace(/_/g, "/"), "base64")).toString("utf8");

const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const EXPORT_XML = '<PathOfBuilding2><Build className="Tester" level="60" exported="yes"/></PathOfBuilding2>';
const CODE = encode(XML);

interface FakeOptions {
  /** Node ids the fake build lists; default two nodes of the invented tree. */
  nodes?: number[];
  unknown?: number[];
  /** What PoB2's own point count says (api.lua points); default none granted, none free. */
  points?: { extra: number; freeNodes: number[] };
  /** The clipboard refuses writes. */
  noClipboard?: boolean;
  /** The Runic Ward the fake build has; default 0. */
  ward?: number;
  /** The highest Fire resistance the fake engine says; default 75 (the other three stay 75). */
  resistMax?: number;
  /** The Energy Shield the fake build has; default 150. */
  energyShield?: number;
  /** What the fake engine says the damage figure is; default: nothing (an older answer). */
  damageKind?: "hit" | "damage over time" | "per minion";
  /** The fake build's CombinedDPS is three times its TotalDPS (damage over time counts); default: 0 (nothing). */
  combined?: boolean;
  /** PoB2's limit of active minions, with `damageKind: "per minion"`. */
  minionLimit?: number;
  /** The lines PoB2 did not count (api.lua uncounted); default none. */
  uncounted?: Array<{ source: string; name: string; line: string; part?: string }>;
}

/** An engine in the page that answers by script: DPS is 1000 per listed node. */
async function fakeEngine(page: Page, options: FakeOptions = {}): Promise<void> {
  await page.addInitScript((o) => {
    const stats = (dps: number) => ({
      TotalDPS: dps,
      CombinedDPS: o.combined ? dps * 3 : 0,
      AverageDamage: 0,
      Life: 4321.4,
      Mana: 812,
      EnergyShield: o.energyShield ?? 150,
      Spirit: 100,
      TotalEHP: 123456.6,
      Armour: 2500,
      Evasion: 900,
      FireResist: 75,
      ColdResist: 75,
      LightningResist: -10,
      ChaosResist: 0,
      FireResistMax: o.resistMax ?? 75,
      ColdResistMax: 75,
      LightningResistMax: 75,
      ChaosResistMax: 75,
      Str: 0,
      Dex: 0,
      Int: 0,
      ...(o.damageKind ? { DamageKind: o.damageKind, MinionLimit: o.minionLimit ?? null } : {}),
      Ward: o.ward ?? 0,
      ReqStr: 0,
      ReqDex: 0,
      ReqInt: 0,
      SpiritUnreserved: 100,
    });
    const nodes = o.nodes ?? [101, 102];
    const gates: Array<() => void> = [];
    const fake = {
      hold: false,
      startHold: false,
      starts: [] as Array<() => void>,
      calls: [] as string[],
      /** How often the app asked for the uncounted lines (kept out of `calls`). */
      asked: 0,
      release() {
        for (const g of gates.splice(0)) g();
      },
      startStageHold: false,
      onProgress: null as null | ((p: unknown) => void),
      releaseStart() {
        for (const g of fake.starts.splice(0)) g();
      },
    };
    const gate = () => (fake.hold ? new Promise<void>((r) => gates.push(r)) : Promise.resolve());
    const skills = [
      { index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] },
      { index: 2, label: "", enabled: true, skills: ["Frost Bolt", "Ice Nova"] },
      { index: 3, label: "Disabled", enabled: false, skills: ["Nope"] },
    ];
    const pool = {
      async loadBuild() {
        fake.calls.push("loadBuild");
        await gate();
        return {
          status: "ok",
          value: {
            className: "Tester",
            ascendancyName: "",
            level: 60,
            nodes,
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: skills,
            mainSkillGroup: 1,
            stats: stats(1234567.4),
            points: o.points ?? { extra: 0, freeNodes: [] },
          },
        };
      },
      async setTree(tree: { nodes: number[] }) {
        fake.calls.push(`setTree:${tree.nodes.join(",")}`);
        await gate();
        return {
          status: "ok",
          value: {
            stats: stats(tree.nodes.length * 1000),
            unknownNodes: o.unknown ?? [],
            points: o.points ?? { extra: 0, freeNodes: [] },
          },
        };
      },
      async setMainSkill(index: number) {
        fake.calls.push(`setMainSkill:${index}`);
        await gate();
        return { status: "ok", value: stats(index * 4242) };
      },
      async uncounted() {
        fake.asked++;
        return { status: "ok", value: o.uncounted ?? [] };
      },
      async exportGameFile() {
        fake.calls.push("exportGameFile");
        return {
          json: '{\n  "name": "Tester build",\n  "passives": []\n}',
          fileName: "Tester build [0.5].build",
        };
      },
      async exportBuild() {
        fake.calls.push("exportBuild");
        return '<PathOfBuilding2><Build className="Tester" level="60" exported="yes"/></PathOfBuilding2>';
      },
    };
    (window as unknown as Record<string, unknown>).__fake = fake;
    (window as unknown as Record<string, unknown>).__plannerEngine = async (
      onProgress: (p: unknown) => void,
    ) => {
      fake.onProgress = onProgress;
      onProgress({ done: 1, total: 3 });
      if (fake.startHold) await new Promise<void>((r) => fake.starts.push(r));
      onProgress("start");
      if (fake.startStageHold) await new Promise<void>((r) => fake.starts.push(r));
      return pool;
    };
    if (o.noClipboard) {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("denied")) },
        configurable: true,
      });
    }
  }, options);
}

async function open(page: Page, options: FakeOptions = {}) {
  await fakeEngine(page, options);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

async function importCode(page: Page, code = CODE) {
  await (await action(page, "import-open")).click();
  await page.getByTestId("import-code").fill(code);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

const value = (page: Page, key: string) => page.getByTestId(`stat-${key}-value`);

const UNCOUNTED = [
  { source: "node", name: "Invented Notable", line: "Frobnicates the quux by 7%" },
  {
    source: "node",
    name: "Invented Notable",
    line: "5% chance to zorble while humming",
    part: "while humming",
  },
  { source: "item", name: "Invented Ring", line: "Gain a flimflam when you blink" },
];

test.describe("effects not counted", () => {
  test("no button while the list is empty", async ({ page }) => {
    await open(page);
    await importCode(page);
    await expect(page.getByTestId("stat-TotalDPS-value")).toBeVisible();
    await expect(page.getByTestId("uncounted")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __fake: { asked: number } }).__fake.asked),
    ).toBeGreaterThan(0);
  });

  test.describe("desktop", () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("the button counts the lines and the sheet lists them by source", async ({ page }) => {
      await open(page, { uncounted: UNCOUNTED });
      await importCode(page);
      const button = page.getByTestId("uncounted");
      await expect(button).toHaveText("3 effects not counted");
      await button.click();
      const sheet = page.getByTestId("uncounted-sheet");
      await expect(sheet).toBeVisible();
      await expect(page.getByTestId("uncounted-intro")).toHaveText(
        "Path of Building does not calculate these lines yet, so the numbers leave them out.",
      );
      await expect(page.getByTestId("uncounted-node")).toContainText("Frobnicates the quux by 7%");
      await expect(page.getByTestId("uncounted-node")).toContainText('Left out: "while humming"');
      await expect(page.getByTestId("uncounted-item")).toContainText("Invented Ring");
      await expect(page.getByTestId("uncounted-gem")).toHaveCount(0);
      if (out) {
        mkdirSync(out, { recursive: true });
        await page.screenshot({ path: join(out, "uncounted-sheet-1280.png") });
      }
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await page.getByTestId("uncounted").click();
      await page.getByTestId("uncounted-close").click();
      await expect(sheet).toBeHidden();
    });

    test("one line reads in the singular", async ({ page }) => {
      await open(page, { uncounted: UNCOUNTED.slice(0, 1) });
      await importCode(page);
      await expect(page.getByTestId("uncounted")).toHaveText("1 effect not counted");
    });
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 448, height: 900 }, hasTouch: true });

    test("the button is 44 px high and the sheet fits the screen", async ({ page }) => {
      await open(page, { uncounted: UNCOUNTED });
      await importCode(page);
      const button = page.getByTestId("uncounted");
      await expect(button).toBeVisible();
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      if (out) {
        mkdirSync(out, { recursive: true });
        await page.screenshot({ path: join(out, "uncounted-button-448.png") });
      }
      await button.tap();
      await expect(page.getByTestId("uncounted-sheet")).toBeVisible();
      const box = await page.getByTestId("uncounted-sheet").boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(448);
      expect((await page.getByTestId("uncounted-close").boundingBox())?.height).toBeGreaterThanOrEqual(44);
      if (out) await page.screenshot({ path: join(out, "uncounted-sheet-448.png") });
    });
  });
});

test.describe("stats bar, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the start screen has the headline and the line, in the left column", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("start-lead")).toContainText("the gear to look for and a leveling guide");
    await expect(page.getByRole("heading", { name: "Plan a build you can play" })).toBeVisible();
    const column = await page.getByTestId("build-sheet").boundingBox();
    const lead = await page.getByTestId("start-lead").boundingBox();
    expect((lead?.x ?? 999) + (lead?.width ?? 999)).toBeLessThanOrEqual(
      (column?.x ?? 0) + (column?.width ?? 0) + 1,
    );
    await expect(page.getByTestId("about-open")).toBeVisible();
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "b5-start-1280.png") });
    }
  });

  test("idle: says where the numbers come from and offers the import", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("stats-idle")).toHaveText(
      "Start here: New build picks a class and makes its build.",
    );
    await expect(page.getByTestId("import-open")).toHaveText("Import a build");
    await expect(page.getByTestId("stats-notice")).toHaveCount(0);
    // nothing was started
    expect(
      await page.evaluate(() => (window as unknown as { __fake: { calls: string[] } }).__fake.calls),
    ).toEqual([]);
  });

  test("dialog by keyboard: focus, damaged code, Escape, Ctrl+Enter", async ({ page }) => {
    await open(page);
    await page.getByTestId("import-open").focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByTestId("import-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("import-code")).toBeFocused();
    await expect(dialog).toContainText("Paste a Path of Building 2 code");

    await page.keyboard.type("this is not a code!");
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("import-error")).not.toHaveText("");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "idle");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(CODE);
    await page.keyboard.press("Control+Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("import-error")).toHaveText("");
  });

  test("Cancel closes the dialog without importing", async ({ page }) => {
    await open(page);
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-cancel").click();
    await expect(page.getByTestId("import-dialog")).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "idle");
  });

  test("progress shows while the engine starts; the dialog is already closed", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const fake = (window as unknown as { __fake: { startHold: boolean; startStageHold: boolean } }).__fake;
      fake.startHold = true;
      fake.startStageHold = true;
    });
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(CODE);
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("import-dialog")).toBeHidden();

    // loading the files: the phase and a count
    const note = page.getByTestId("stats-progress");
    await expect(note).toHaveText("Loading Path of Building 2: 1 of 3 files");
    const bar = page.getByTestId("stats-bar");
    const before = { bar: await bar.boundingBox(), note: await note.boundingBox() };
    await page.evaluate(() =>
      (window as unknown as { __fake: { onProgress(p: unknown): void } }).__fake.onProgress({
        done: 3,
        total: 3,
      }),
    );
    await expect(note).toHaveText("Loading Path of Building 2: 3 of 3 files");
    const after = { bar: await bar.boundingBox(), note: await note.boundingBox() };
    expect(after, "the numbers arrive without a layout jump").toEqual(before);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-starting-1280.png") });
    }

    // the files are there, PoB2 starts
    await page.evaluate(() =>
      (window as unknown as { __fake: { releaseStart(): void } }).__fake.releaseStart(),
    );
    await expect(note).toHaveText("Starting Path of Building 2…");
    expect((await bar.boundingBox())?.height).toBe(before.bar?.height);
    await page.evaluate(() =>
      (window as unknown as { __fake: { releaseStart(): void } }).__fake.releaseStart(),
    );
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
  });

  test("shows the numbers of the engine, formatted, and puts the build on the tree", async ({ page }) => {
    await open(page, { resistMax: 78 });
    await importCode(page);
    await expect(value(page, "TotalDPS")).toHaveText("1,234,567");
    await expect(value(page, "Life")).toHaveText("4,321");
    await expect(value(page, "TotalEHP")).toHaveText("123,457");
    await expect(value(page, "FireResist")).toHaveText("75%");
    await expect(value(page, "LightningResist")).toHaveText("-10%");
    // the highest value of each resistance comes with the numbers; a row at its maximum has no line
    await expect(page.getByTestId("stat-FireResist-note")).toHaveText("3% under its maximum of 78%");
    await expect(page.getByTestId("stat-ColdResist-note")).toHaveCount(0);
    await expect(page.getByTestId("stat-LightningResist-note")).toHaveText("85% under its maximum of 75%");
    const tile = page.getByTestId("lowest-resist-note");
    await expect(tile).toBeVisible();
    await expect(tile).toHaveText("85% under its maximum of 75%");
    await expect(page.getByTestId("stat-pairs").locator(".counter-label")).toHaveText([
      "DPS",
      "Life",
      "Mana",
      "Energy Shield",
      "Spirit",
      "EHP",
      "Armour",
      "Evasion",
      "Fire",
      "Cold",
      "Lightning",
      "Chaos",
    ]);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    await expect(page.getByTestId("level-input")).toHaveValue("60");
    await expect(page.getByTestId("main-skill").locator("option")).toHaveText([
      "Fireball",
      "Frost Bolt, Ice Nova",
    ]);
    // no setTree right after the import
    const calls = await page.evaluate(
      () => (window as unknown as { __fake: { calls: string[] } }).__fake.calls,
    );
    expect(calls).toEqual(["loadBuild"]);
    await expect(page.getByTestId("stats-notice")).toHaveCount(0);
  });

  test("an edit sends the tree and the numbers follow; dimmed and busy while it calculates", async ({
    page,
  }) => {
    await open(page);
    await importCode(page);
    await page.evaluate(() => {
      (window as unknown as { __fake: { hold: boolean } }).__fake.hold = true;
    });
    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    const pairs = page.getByTestId("stat-pairs");
    await expect(pairs).toHaveAttribute("aria-busy", "true");
    await expect(pairs).toHaveCSS("opacity", /^0\.4/);
    await expect(value(page, "TotalDPS")).toHaveText("1,234,567");
    await page.evaluate(() => {
      const f = (window as unknown as { __fake: { hold: boolean; release(): void } }).__fake;
      f.hold = false;
      f.release();
    });
    await expect(pairs).toHaveAttribute("aria-busy", "false");
    await expect(pairs).toHaveCSS("opacity", "1");
    await expect(value(page, "TotalDPS")).toHaveText("3,000");
    await page.getByTestId("undo").click();
    await expect(value(page, "TotalDPS")).toHaveText("2,000");
  });

  test("the main skill is chosen in the select", async ({ page }) => {
    await open(page);
    await importCode(page);
    await page.evaluate(() => {
      (window as unknown as { __fake: { hold: boolean } }).__fake.hold = true;
    });
    await page.getByTestId("main-skill").selectOption({ label: "Frost Bolt, Ice Nova" });
    // the choice shows at once, the numbers are dimmed and old until the engine answers
    await expect(page.getByTestId("main-skill")).toHaveValue("2");
    await expect(page.getByTestId("stat-pairs")).toHaveAttribute("aria-busy", "true");
    await expect(value(page, "TotalDPS")).toHaveText("1,234,567");
    await page.evaluate(() => {
      const f = (window as unknown as { __fake: { hold: boolean; release(): void } }).__fake;
      f.hold = false;
      f.release();
    });
    await expect(value(page, "TotalDPS")).toHaveText("8,484");
    await expect(page.getByTestId("stat-pairs")).toHaveAttribute("aria-busy", "false");
  });

  test("a node without a connection counts, is read-only and is named in the notice", async ({ page }) => {
    // K (107) exists in the tree but hangs off nothing the build has
    await open(page, { nodes: [101, 102, N.K] });
    await importCode(page);
    await expect(page.getByTestId("stats-notice")).toHaveText(
      "1 node is allocated without a connection and cannot be edited yet.",
    );
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    expect(await page.evaluate(() => window.__planner?.build()?.detached)).toEqual([N.K]);
    expect(await page.evaluate((id) => window.__planner?.lookOf(id), N.K)).toBe(3);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    const p = await nodePoint(page, N.K);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip")).toContainText(
      "Allocated without a connection (jewel effect); it cannot be edited yet",
    );
    await page.mouse.click(p.x, p.y);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
    expect(await page.evaluate(() => window.__planner?.build()?.detached)).toEqual([N.K]);
  });

  test("nodes the tree cannot hold and unknown nodes are said in one notice line", async ({ page }) => {
    await open(page, { nodes: [101, 102, 9999], unknown: [9999] });
    await importCode(page);
    await expect(page.getByTestId("stats-notice")).toHaveText(
      "1 node of this build is not shown on the tree.",
    );
    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId("stats-notice")).toHaveText(
      "1 node of this build is not shown on the tree. 1 node is unknown to Path of Building 2.",
    );
    // the extra node is sent along
    const calls = await page.evaluate(
      () => (window as unknown as { __fake: { calls: string[] } }).__fake.calls,
    );
    expect(calls.at(-1)).toBe(`setTree:${[N.A1, N.A2, N.T, 9999].join(",")}`);
  });

  test("the point counter follows PoB2's own count: its extra points and its free nodes", async ({
    page,
  }) => {
    await open(page, { points: { extra: 5, freeNodes: [N.A2] } });
    await importCode(page);
    // level 60: 59 + 24 quest points + 5 extra; the free node costs nothing
    await expect(page.getByTestId("points-passive-max")).toHaveText("88");
    await expect(page.getByTestId("points-passive-used")).toHaveText("1");
  });

  test("a build with a point more than PoB2 counts is not over; spending another one is", async ({
    page,
  }) => {
    // level 60: PoB2's maximum is 59 + 24 - 82 = 1 for the two nodes of the build, so it arrives one point over
    await open(page, { points: { extra: -82, freeNodes: [] } });
    await importCode(page);
    await expect(page.getByTestId("points-passive-used")).toHaveText("2");
    await expect(page.getByTestId("points-passive-max")).toHaveText("2");
    await expect(page.getByTestId("points-passive")).not.toHaveClass(/over/);
    await expect(page.getByTestId("extra-points-note")).toHaveText(
      "This character has 1 passive point more than Path of Building counts. The planner keeps it.",
    );
    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    await expect(page.getByTestId("points-passive")).toHaveClass(/over/);
  });

  test("a class change drops the nodes without a connection and their notice; Undo brings them back", async ({
    page,
  }) => {
    await open(page, { nodes: [101, 102, N.K] });
    await importCode(page);
    await expect(page.getByTestId("stats-notice")).toContainText("allocated without a connection");
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    await page.getByTestId("class-select").selectOption({ label: "Mocker" });
    await expect(page.getByTestId("stats-notice")).toHaveCount(0);
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
    expect(await page.evaluate(() => window.__planner?.build()?.detached)).toEqual([]);
    expect(await page.evaluate((id) => window.__planner?.lookOf(id), N.K)).not.toBe(3);
    await page.getByTestId("undo").click();
    await expect(page.getByTestId("stats-notice")).toContainText("allocated without a connection");
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    // Reset does the same
    await page.getByTestId("reset").click();
    await expect(page.getByTestId("stats-notice")).toHaveCount(0);
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
  });

  test("Copy code: the original when nothing changed, the engine's export after an edit", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await importCode(page);
    await page.getByTestId("copy-code").click();
    await expect(page.getByTestId("copy-code")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CODE);
    await expect(page.getByTestId("copy-code")).toHaveText("Copy code", { timeout: 5_000 });

    const p = await nodePoint(page, N.T);
    await page.mouse.click(p.x, p.y);
    await page.getByTestId("copy-code").click();
    await expect(page.getByTestId("copy-code")).toHaveText("Copied");
    expect(decode(await page.evaluate(() => navigator.clipboard.readText()))).toBe(EXPORT_XML);
  });

  test("Copy code shows the code in a read-only box when the clipboard refuses", async ({ page }) => {
    await open(page, { noClipboard: true });
    await importCode(page);
    await page.getByTestId("copy-code").click();
    const box = page.getByTestId("copy-fallback");
    await expect(box).toBeVisible();
    await expect(box).toHaveAttribute("readonly", "");
    await expect(box).toHaveValue(CODE);
  });

  test("Runic Ward shows after Energy Shield, only when it is above 0", async ({ page }) => {
    await open(page, { ward: 321 });
    await importCode(page);
    await expect(page.getByTestId("stat-pairs").locator(".counter-label")).toHaveText([
      "DPS",
      "Life",
      "Mana",
      "Energy Shield",
      "Runic Ward",
      "Spirit",
      "EHP",
      "Armour",
      "Evasion",
      "Fire",
      "Cold",
      "Lightning",
      "Chaos",
    ]);
    await expect(value(page, "Ward")).toHaveText("321");
  });

  test("without Energy Shield, Runic Ward comes right after Mana", async ({ page }) => {
    await open(page, { energyShield: 0, ward: 321 });
    await importCode(page);
    await expect(value(page, "Ward")).toHaveText("321");
    const labels = await page.getByTestId("stat-pairs").locator(".counter-label").allTextContents();
    expect(labels).not.toContain("Energy Shield");
    expect(labels.indexOf("Runic Ward")).toBe(labels.indexOf("Mana") + 1);
  });

  test("screenshot with a build", async ({ page }) => {
    await open(page);
    await importCode(page);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-fake-1280.png") });
    }
  });
});

const GAME_JSON = '{\n  "name": "Tester build",\n  "passives": []\n}';

test.describe("export for the game", () => {
  for (const size of [
    { width: 448, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    test(`a download with the file name, and the sentence about where it goes (${size.width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await open(page);
      await importCode(page);
      const button = await action(page, "export-game");
      await expect(button).toHaveText("Export for the game");
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByTestId("export-game-done")).toHaveCount(0);
      const download = page.waitForEvent("download");
      await button.click();
      const file = await download;
      expect(file.suggestedFilename()).toBe("Tester build [0.5].build");
      expect(readFileSync((await file.path()) as string, "utf8")).toBe(GAME_JSON);
      await expect(page.getByTestId("export-game-done")).toHaveText(
        "Saved. Put the file into Documents/My Games/Path of Exile 2/BuildPlanner, then open the build planner in the game.",
      );
      if (out) {
        mkdirSync(join(out), { recursive: true });
        await page.screenshot({ path: join(out, `export-game-${size.width}.png`) });
      }
    });
  }
});

test.describe("stats bar, narrow phone (448 px)", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true });

  test("before an import the button is in the visible part, without scrolling", async ({ page }) => {
    await open(page);
    const button = page.getByTestId("import-open");
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 448, "inside the viewport").toBe(true);
    expect(await page.getByTestId("stats-bar").evaluate((el) => el.scrollLeft)).toBe(0);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-idle-448.png") });
    }
  });

  test("a build with Runic Ward, as the phone shows it", async ({ page }) => {
    await open(page, { ward: 321 });
    await importCode(page);
    await expect(value(page, "Ward")).toHaveText("321");
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-ward-448.png") });
    }
  });

  test("Runic Ward is fully in view without Energy Shield, without scrolling", async ({ page }) => {
    await open(page, { energyShield: 0, ward: 321 });
    await importCode(page);
    await expect(value(page, "Ward")).toHaveText("321");
    const box = await page.getByTestId("stat-Ward").boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x, `x ${box?.x}, width ${box?.width}`).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0), `x ${box?.x}, width ${box?.width}`).toBeLessThanOrEqual(448);
  });

  test("the note about a point more than PoB2 counts, as the phone shows it", async ({ page }) => {
    await open(page, { points: { extra: -82, freeNodes: [] } });
    await importCode(page);
    await expect(page.getByTestId("extra-points-note")).toBeVisible();
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "extra-points-448.png") });
    }
  });

  test("disabled Undo and Redo look inactive, not like the accent", async ({ page }) => {
    await open(page);
    for (const id of ["undo", "redo"]) {
      const b = page.getByTestId(id);
      await expect(b).toBeDisabled();
      const [bg, accent] = await b.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
      ]);
      expect(bg, `${id} is not the accent colour`).not.toBe(accent);
      expect(bg).toBe("rgb(38, 31, 24)");
    }
  });
});

test.describe("stats bar, phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test("four numbers in a grid that fits, All numbers for the rest, buttons 44 px high", async ({ page }) => {
    await open(page);
    const idle = await page.getByTestId("import-open").boundingBox();
    expect(idle?.height).toBeGreaterThanOrEqual(44);
    await importCode(page);

    const bar = page.getByTestId("stats-bar");
    expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // damage, life, EHP and the lowest resistance lie inside the screen
    for (const id of ["stat-TotalDPS", "stat-Life", "stat-TotalEHP", "lowest-resist"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box, id).not.toBeNull();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 390, id).toBe(true);
    }
    // two columns: damage and life on one row, EHP and the resistance on the next
    const dps = await page.getByTestId("stat-TotalDPS").boundingBox();
    const life = await page.getByTestId("stat-Life").boundingBox();
    const ehp = await page.getByTestId("stat-TotalEHP").boundingBox();
    expect(Math.round(dps?.y ?? 0)).toBe(Math.round(life?.y ?? -1));
    expect(ehp?.y ?? 0).toBeGreaterThan(dps?.y ?? 0);
    const skill = await page.getByTestId("main-skill").boundingBox();
    expect((skill?.x ?? 999) + (skill?.width ?? 999)).toBeLessThanOrEqual(390);
    // every other number stays in the page, for the sheet
    await expect(page.getByTestId("stat-Mana-value")).toHaveCount(1);
    await page.getByTestId("sheet-handle").tap();
    await expect(page.getByTestId("stat-Mana-value")).toBeVisible();
    expect((await page.getByTestId("stat-Mana").boundingBox())?.width ?? 0).toBeGreaterThan(40);
    await page.getByTestId("sheet-handle").tap();

    // the action row is in the More sheet on a phone
    await page.getByTestId("more-toggle").tap();
    for (const id of ["copy-code", "import-open", "newbuild-open", "export-game"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box?.height, id).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId("more-backdrop").dispatchEvent("click");
    // the page itself does not scroll sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-fake-390.png") });
    }
  });
});

test.describe("live", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("imports a reference build, follows an edit and an undo, copies the code", { tag: "@live" }, async ({
    page,
    context,
  }) => {
    test.setTimeout(8 * 60_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const xml = readFileSync(resolve(reference, "druid-oracle.xml"), "utf8");
    const expected = (
      JSON.parse(readFileSync(resolve(reference, "druid-oracle.expected.json"), "utf8")) as {
        numbers: Record<string, number>;
      }
    ).numbers;
    const code = encode(xml);
    // the header shows the damage figure: the larger of TotalDPS and CombinedDPS. The reference file holds TotalDPS only, so
    // the header is that value or, where damage over time counts, a larger one that says so in its label.
    const dps = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(
      expected.TotalDPS as number,
    );
    const header = async (): Promise<void> => {
      const shown = (await value(page, "TotalDPS").textContent()) ?? "";
      const label = (await page.getByTestId("stat-TotalDPS-label").textContent()) ?? "";
      if (label === "DPS") expect(shown).toBe(dps);
      else {
        expect(label).toBe("DPS with damage over time");
        expect(Number(shown.replace(/,/g, ""))).toBeGreaterThan(Math.round(expected.TotalDPS as number));
      }
    };

    await page.goto("/");
    await ready(page);
    // The reference build was saved on PoB2's tree 0_5 and its numbers are those of that tree, so it is played on the 0.5.5
    // export, which PoB2 still holds. On the newest tree the app converts such a build first (the next test).
    const loaded = page.waitForEvent("load");
    await page.getByTestId("version-select").selectOption("0.5.5");
    await loaded;
    await ready(page);
    await expect(page.getByTestId("stats-idle")).toBeVisible();
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(code);
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    await expect(header).toPass({ timeout: 30_000 });
    // tree against tree: on the pinned state the check ran, and found nothing, so no new sentence shows
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __plannerTreeCheck?: unknown }).__plannerTreeCheck),
      )
      .toMatchObject({ differs: false, exportOnly: { count: 0 }, pobOnly: { count: 0 } });
    // the pinned manifest's own note shows alone (no tree-difference sentence joins it); a manifest without one shows none
    const pinnedNote = (
      JSON.parse(readFileSync(resolve(here, "../src/engine/pob-manifest.json"), "utf8")) as {
        dataNote?: string;
      }
    ).dataNote;
    if (pinnedNote) await expect(page.getByTestId("data-note")).toHaveText(pinnedNote);
    else await expect(page.getByTestId("data-note")).toHaveCount(0);
    console.log(
      "notice:",
      await page
        .getByTestId("stats-notice")
        .textContent()
        .catch(() => "(none)"),
    );
    const numbers = async () => (await page.getByTestId("stat-pairs").textContent()) ?? "";
    const original = await numbers();
    const ids = await allocatedIds(page);
    console.log(`allocated on the tree: ${ids.length}`);
    expect(ids.length).toBe(109);
    // the nodes without a connection are drawn as allocated, counted, and named in the notice. On the pinned PoB2 the reference's
    // list is the build as PoB2 holds it: the 109 connected nodes, these, and the two start nodes (the list's length checks it)
    const reference0 = JSON.parse(readFileSync(resolve(reference, "druid-oracle.nodes.json"), "utf8")) as {
      nodes: number[];
      points: { passiveUsed: number };
    };
    const noConnection = reference0.nodes.length - ids.length - 2;
    expect(noConnection).toBe(16);
    const detached = (await page.evaluate(() => window.__planner?.build()?.detached)) as number[];
    expect(detached).toHaveLength(noConnection);
    const looks = await page.evaluate((all) => all.map((id) => window.__planner?.lookOf(id)), detached);
    expect(looks.every((l) => l === 3)).toBe(true);
    await expect(page.getByTestId("stats-notice")).toHaveText(
      `${noConnection} nodes are allocated without a connection and cannot be edited yet.`,
    );
    await expect(page.getByTestId("points-passive-used")).toHaveText(String(reference0.points.passiveUsed));
    await expect(page.getByTestId("points-passive-max")).toHaveText("125");
    await expect
      .poll(() => page.evaluate(() => window.__planner?.atlas()), { timeout: 60_000 })
      .toBe("ready");
    if (out) {
      await page.evaluate((id) => window.__planner?.focus(id, 0.45), detached[0] as number);
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, "stats-bar-detached-1280.png") });
      await page.evaluate(() => window.__planner?.fitAll());
      await page.waitForTimeout(200);
    }

    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "stats-bar-1280.png") });
    }

    // remove one leaf at a time until the numbers change
    const leaves = (await page.evaluate(() => window.__planner?.removableLeaves() ?? [])) as number[];
    expect(leaves.length).toBeGreaterThan(0);
    let removed = -1;
    for (const id of leaves) {
      await page.evaluate((n) => window.__planner?.focus(n, 0.6), id);
      await page.waitForTimeout(250);
      const p = await nodePoint(page, id);
      await page.mouse.click(p.x, p.y);
      expect(await allocatedIds(page)).not.toContain(id);
      try {
        await expect.poll(numbers, { timeout: 6_000 }).not.toBe(original);
        removed = id;
        break;
      } catch {
        await page.getByTestId("undo").click();
      }
    }
    expect(removed, "a leaf whose removal changes a number").toBeGreaterThan(0);
    await expect(page.getByTestId("stat-pairs")).toHaveAttribute("aria-busy", "false");
    const changed = await numbers();
    console.log(`removed node ${removed}\nbefore: ${original}\nafter:  ${changed}`);

    // the export now holds the edited tree
    await page.getByTestId("copy-code").click();
    const exported = await copied(page);
    expect(decode(exported)).toMatch(/<PathOfBuilding2>/);
    expect(decode(exported)).not.toBe(xml);

    await page.getByTestId("undo").click();
    await expect(header).toPass({ timeout: 30_000 });
    expect(await numbers()).toBe(original);

    // unedited again: the code as pasted
    await page.getByTestId("copy-code").click();
    expect(await copied(page)).toBe(code);

    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(400);
    if (out) await page.screenshot({ path: join(out, "stats-bar-390.png") });
  });
});

test.describe("live, a build saved on an older tree", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("is converted to the tree on screen first, says what was dropped, and has numbers", {
    tag: "@live",
  }, async ({ page }) => {
    test.setTimeout(8 * 60_000);
    const xml = readFileSync(resolve(reference, "druid-oracle.xml"), "utf8");
    const saved = /<Spec[^>]*?treeVersion="([^"]*)"/.exec(xml)?.[1] ?? "";
    await page.goto("/");
    await ready(page);
    await expect(page.getByTestId("stats-idle")).toBeVisible();
    // the tree on screen is the newest export; its PoB2 folder is the version's first two numbers
    const shown = (await page.getByTestId("data-version").textContent()) ?? "";
    const folder = shown.split(".").slice(0, 2).join("_");
    expect(folder, "the reference build must be older than the tree on screen").not.toBe(saved);
    await (await action(page, "import-open")).click();
    await page.getByTestId("import-code").fill(encode(xml));
    await page.getByTestId("import-submit").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    await expect(page.getByTestId("stats-notice")).toContainText(
      `This build was saved on passive tree ${saved}; it was converted to tree ${folder}`,
    );
    const damage = Number(((await value(page, "TotalDPS").textContent()) ?? "").replace(/[^\d]/g, ""));
    expect(damage).toBeGreaterThan(0);
    // the build is held on the tree on screen: every node it has is one the engine knows, so a tree command works on it
    expect((await allocatedIds(page)).length).toBeGreaterThan(0);
  });
});

/** The code the last "Copy code" produced: from the clipboard, or from the box that shows it when the clipboard refused. */
async function copied(page: Page): Promise<string> {
  const box = page.getByTestId("copy-fallback");
  await expect(page.getByTestId("copy-code"))
    .toHaveText("Copied")
    .catch(() => {});
  if (await box.count()) return box.inputValue();
  return page.evaluate(() => navigator.clipboard.readText());
}

// The damage figure of a minion skill is one minion's: the stat line says so, in one line, on desktop and phone.
for (const [name, size] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 780 }],
] as const) {
  test.describe(`damage kind, ${name}`, () => {
    test.use({ viewport: size });

    test("a minion skill says per minion beside the damage figure, in one line", async ({ page }) => {
      await open(page, { damageKind: "per minion", minionLimit: 9 });
      await importCode(page);
      const label = page.getByTestId("stat-TotalDPS-label");
      await expect(label).toHaveText("DPS per minion");
      await expect(page.getByTestId("stat-TotalDPS")).toHaveAttribute("data-kind", "per minion");
      await expect(value(page, "TotalDPS")).toHaveText("1,234,567");
      const lineHeight = await label.evaluate(
        (el) => Number.parseFloat(getComputedStyle(el).lineHeight) || 0,
      );
      const box = await label.boundingBox();
      expect(box?.height ?? 999, "one line").toBeLessThan((lineHeight || 20) * 1.6);
      const tile = await page.getByTestId("stat-TotalDPS").boundingBox();
      expect((tile?.x ?? -1) >= 0 && (tile?.x ?? 0) + (tile?.width ?? 0) <= size.width, "in view").toBe(true);
      if (out) {
        mkdirSync(out, { recursive: true });
        await page.screenshot({ path: join(out, `damage-per-minion-${name}.png`) });
      }
    });

    test("a larger CombinedDPS is the figure, and the label says it includes damage over time", async ({
      page,
    }) => {
      await open(page, { combined: true });
      await importCode(page);
      const label = page.getByTestId("stat-TotalDPS-label");
      await expect(label).toHaveText("DPS with damage over time");
      await expect(page.getByTestId("stat-TotalDPS")).toHaveAttribute("data-over-time", "true");
      await expect(value(page, "TotalDPS")).toHaveText("3,703,702");
      const tile = await page.getByTestId("stat-TotalDPS").boundingBox();
      expect((tile?.x ?? -1) >= 0 && (tile?.x ?? 0) + (tile?.width ?? 0) <= size.width, "in view").toBe(true);
    });

    test("without CombinedDPS the figure is TotalDPS and there are no extra words", async ({ page }) => {
      await open(page, {});
      await importCode(page);
      await expect(page.getByTestId("stat-TotalDPS-label")).toHaveText("DPS");
      await expect(page.getByTestId("stat-TotalDPS")).not.toHaveAttribute("data-over-time", /.+/);
      await expect(value(page, "TotalDPS")).toHaveText("1,234,567");
    });

    for (const kind of ["hit", "damage over time"] as const) {
      test(`${kind} keeps the plain label`, async ({ page }) => {
        await open(page, { damageKind: kind });
        await importCode(page);
        await expect(page.getByTestId("stat-TotalDPS-label")).toHaveText("DPS");
        await expect(page.getByTestId("stat-TotalDPS")).not.toHaveAttribute("data-kind", /.+/);
      });
    }
  });
}
