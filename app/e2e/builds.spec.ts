import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  action,
  allocatedIds,
  closeMore,
  N,
  nodePoint,
  openMore,
  ready,
  serveFixture,
  storedValue,
} from "./support";

// The list of builds, with a scripted engine whose builds are described by their XML (class, level, main skill).
// Screenshots go to this directory when it is set (outside the repository). Every build name here is invented.
const out = process.env.E2E_OUT;

const toCode = (xml: string) =>
  deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const IMPORTED = toCode('<PathOfBuilding2><Build className="Tester" level="77" main="1"/></PathOfBuilding2>');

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
    const attr = (xml: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(xml)?.[1] ?? "";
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
    const skill = (name: string, attribute: string) => ({
      id: `Skill${name.replace(/\W/g, "")}`,
      name,
      gemType: "Attack",
      tags: ["Melee"],
      weaponTypes: [],
      minLevel: 1,
      attribute,
    });
    const skills = [skill("Alpha Slash", "str"), skill("Zeta Bolt", "int")];
    const pool = {
      size: 2,
      async loadBuild(xml: string) {
        return {
          status: "ok",
          value: {
            className: attr(xml, "className") || "Tester",
            ascendancyName: "",
            level: Number(attr(xml, "level") || 60),
            nodes: [],
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: [
              { index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] },
              { index: 2, label: "Ice Nova", enabled: true, skills: ["Ice Nova"] },
            ],
            mainSkillGroup: Number(attr(xml, "main") || 1),
            stats: stats(1000),
            points: { extra: 0, freeNodes: [] },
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
          value: {
            stats: stats(1000 + tree.nodes.length),
            unknownNodes: [],
            points: { extra: 0, freeNodes: [] },
          },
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
    };
    (window as unknown as Record<string, unknown>).__plannerEngine = async (
      onProgress: (p: unknown) => void,
    ) => {
      onProgress("start");
      return pool;
    };
  });
}

async function clickNode(page: Page, id: number) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

interface Entry {
  id: string;
  name: string;
  deleted?: boolean;
  level: number;
  skillName: string | null;
  origin: string;
}

/** The entries the library's index holds (without those marked as deleted), as stored. */
async function entries(page: Page): Promise<Entry[]> {
  const index = (await storedValue(page, "library:index")) as { entries?: Entry[] } | undefined;
  return (index?.entries ?? []).filter((e) => !e.deleted);
}

async function openPage(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

async function showBuilds(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) > 640) await page.getByTestId("builds-open").click();
  else {
    await openMore(page);
    await page.getByTestId("builds-more").click();
  }
  await expect(page.getByTestId("builds-dialog")).toBeVisible();
}

const rows = (page: Page) => page.getByTestId("build-row");
const ready_ = (page: Page) => expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");

/** Makes a build with the New build dialog (from the list or the stats bar). */
async function newBuild(page: Page, level: number, skillName: string, fromList: boolean) {
  if (fromList) await page.getByTestId("builds-new").click();
  else await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
  await page.getByTestId("newbuild-class").selectOption({ label: "Tester" });
  await page.getByTestId("newbuild-level").fill(String(level));
  await page.getByTestId("newbuild-skill").filter({ hasText: skillName }).click();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
  await ready_(page);
}

async function importCode(page: Page, code: string) {
  await page.getByTestId("builds-import").click();
  await page.getByTestId("import-code").fill(code);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("import-dialog")).toBeHidden();
  await ready_(page);
}

async function levelOf(page: Page): Promise<string> {
  await openMore(page);
  const value = await page.getByTestId("level-input").inputValue();
  await closeMore(page);
  return value;
}

async function shot(target: Page | Locator, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await target.screenshot({ path: join(out, name) });
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`list of builds, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("the first New build of a fresh install leaves exactly one entry", async ({ page }) => {
      await openPage(page);
      await newBuild(page, 30, "Alpha Slash", false);
      await expect.poll(async () => (await entries(page)).length).toBe(1);
      const [only] = await entries(page);
      expect(only).toMatchObject({ origin: "new-build", level: 30 });
      expect(only?.name).toContain("Tester");
      await page.reload();
      await ready(page);
      await ready_(page);
      expect(await entries(page)).toHaveLength(1);
    });

    test("two builds: switch, reload, each keeps its tree, level and main skill", async ({ page }) => {
      await openPage(page);
      // build A: level 30, one node, the second main skill
      await newBuild(page, 30, "Alpha Slash", false);
      await clickNode(page, N.A1);
      await page.getByTestId("main-skill").selectOption("2");
      await expect(page.getByTestId("main-skill")).toHaveValue("2");
      await expect.poll(async () => (await entries(page))[0]?.skillName).toBe("Ice Nova");

      // build B from the list: level 50, another node
      await showBuilds(page);
      await newBuild(page, 50, "Zeta Bolt", true);
      await expect.poll(async () => (await entries(page)).length).toBe(2);
      expect(await allocatedIds(page)).toEqual([]);
      await clickNode(page, N.B1);
      await expect(page.getByTestId("main-skill")).toHaveValue("1");
      expect(await levelOf(page)).toBe("50");
      await expect.poll(async () => (await entries(page)).map((e) => e.level).sort()).toEqual([30, 50]);

      // the list: B (open) first, then A
      await showBuilds(page);
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).first()).toHaveAttribute("data-open", "true");
      await expect(rows(page).first().getByTestId("build-open-mark")).toHaveText("Open");
      await expect(rows(page).first().getByTestId("build-meta")).toContainText("Level 50");
      await expect(rows(page).nth(1).getByTestId("build-meta")).toContainText("Level 30");
      await expect(rows(page).nth(1).getByTestId("build-meta")).toContainText("Ice Nova");
      // one tap on a row opens the build and closes the dialog
      await rows(page).nth(1).getByTestId("build-select").click();
      await expect(page.getByTestId("builds-dialog")).toBeHidden();
      await ready_(page);
      await expect.poll(() => allocatedIds(page)).toEqual([N.A1]);
      await expect(page.getByTestId("main-skill")).toHaveValue("2");
      expect(await levelOf(page)).toBe("30");

      // a reload: both builds are there and A is the open one
      await page.reload();
      await ready(page);
      await ready_(page);
      expect(await allocatedIds(page)).toEqual([N.A1]);
      await expect(page.getByTestId("main-skill")).toHaveValue("2");
      expect(await levelOf(page)).toBe("30");
      await showBuilds(page);
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).first()).toHaveAttribute("data-open", "true");
      await rows(page).nth(1).getByTestId("build-select").click();
      await ready_(page);
      await expect.poll(() => allocatedIds(page)).toEqual([N.B1]);
      await expect(page.getByTestId("main-skill")).toHaveValue("1");
      expect(await levelOf(page)).toBe("50");
      // nothing was lost on the way
      expect(await entries(page)).toHaveLength(2);

      // the time to the numbers is in the Debug panel
      await page.getByTestId("debug-toggle").click();
      await expect(page.getByTestId("timings-text")).toHaveValue(/open build: \d+\.\d+ s/);
    });

    test("Import adds an entry and replaces nothing; rename, copy, delete with Undo, delete and reload", async ({
      page,
    }) => {
      await openPage(page);
      await newBuild(page, 30, "Alpha Slash", false);
      await clickNode(page, N.A1);
      await expect.poll(async () => (await entries(page)).length).toBe(1);

      await showBuilds(page);
      await importCode(page, IMPORTED);
      await expect.poll(async () => (await entries(page)).length).toBe(2);
      expect((await entries(page)).map((e) => e.origin)).toEqual(["new-build", "import"]);
      expect(await levelOf(page)).toBe("77");

      await showBuilds(page);
      await expect(rows(page)).toHaveCount(2);
      // the open build cannot be deleted
      await expect(rows(page).first().getByTestId("build-delete")).toHaveCount(0);

      // rename: Escape leaves the name, Enter stores it
      const other = rows(page).nth(1);
      const before = await other.getByTestId("build-name").textContent();
      await other.getByTestId("build-rename").click();
      await other.getByTestId("build-name-field").fill("Cold Tester");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("builds-dialog")).toBeVisible();
      await expect(other.getByTestId("build-name")).toHaveText(before ?? "");
      await other.getByTestId("build-rename").click();
      await other.getByTestId("build-name-field").fill("  Cold Tester  ");
      await page.keyboard.press("Enter");
      await expect(other.getByTestId("build-name")).toHaveText("Cold Tester");
      await other.getByTestId("build-rename").click();
      await other.getByTestId("build-name-field").fill("Warm Tester");
      await other.getByTestId("build-rename-save").click();
      await expect(other.getByTestId("build-name")).toHaveText("Warm Tester");

      // copy: "Name (copy)" below, not opened
      await other.getByTestId("build-copy").click();
      await expect(rows(page)).toHaveCount(3);
      await expect(rows(page).nth(2).getByTestId("build-name")).toHaveText("Warm Tester (copy)");
      await expect(rows(page).first()).toHaveAttribute("data-open", "true");
      await other.getByTestId("build-copy").click();
      await expect(rows(page)).toHaveCount(4);
      await expect.poll(async () => (await entries(page)).length).toBe(4);

      // delete the last copy: the row stays as "Deleted: name" with Undo
      await rows(page).nth(3).getByTestId("build-delete").click();
      await expect(page.getByTestId("build-row-deleted")).toHaveCount(1);
      await expect(page.getByTestId("build-row-deleted")).toContainText("Deleted: ");
      await shot(page, `builds-${size.name}.png`);
      await page.getByTestId("build-undo").click();
      await expect(page.getByTestId("build-row-deleted")).toHaveCount(0);
      await expect(rows(page)).toHaveCount(4);
      await rows(page).nth(3).getByTestId("build-delete").click();
      await expect(page.getByTestId("build-row-deleted")).toHaveCount(1);

      // closed and opened again: gone from the list; after a reload gone from the store
      await page.getByTestId("builds-close").click();
      await expect(page.getByTestId("builds-dialog")).toBeHidden();
      await showBuilds(page);
      await expect(rows(page)).toHaveCount(3);
      await page.getByTestId("builds-close").click();
      await page.reload();
      await ready(page);
      await ready_(page);
      expect(await entries(page)).toHaveLength(3);
      const index = (await storedValue(page, "library:index")) as { entries: Entry[] };
      expect(index.entries).toHaveLength(3);
      // the first build still has its tree after the import and the reload
      await showBuilds(page);
      await expect(rows(page)).toHaveCount(3);
      await expect(rows(page).first().getByTestId("build-name")).toHaveText(/Tester/);
      await rows(page).filter({ hasNotText: "Open" }).first().getByTestId("build-select").click();
      await ready_(page);
      await expect.poll(() => allocatedIds(page)).toEqual([N.A1]);
    });

    test("long names are cut and the controls are easy to hit", async ({ page }) => {
      await openPage(page);
      await newBuild(page, 30, "Alpha Slash", false);
      await showBuilds(page);
      await importCode(page, IMPORTED);
      if (size.touch) {
        await openMore(page);
        await shot(page, "builds-more-phone.png");
        await closeMore(page);
      }
      await showBuilds(page);
      await rows(page).first().getByTestId("build-rename").click();
      await rows(page).first().getByTestId("build-name-field").fill("A".repeat(60));
      await page.keyboard.press("Enter");
      await expect(rows(page).first().getByTestId("build-name")).toHaveText("A".repeat(60));
      const dialog = await page.getByTestId("builds-dialog").boundingBox();
      expect(dialog?.width ?? 0).toBeLessThanOrEqual(size.width);
      if (size.touch) {
        for (const id of ["build-select", "build-rename", "build-copy"]) {
          const box = await rows(page).nth(1).getByTestId(id).boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        }
        const a = await rows(page).nth(1).getByTestId("build-rename").boundingBox();
        const b = await rows(page).nth(1).getByTestId("build-copy").boundingBox();
        expect((b?.x ?? 0) - ((a?.x ?? 0) + (a?.width ?? 0))).toBeGreaterThanOrEqual(8);
      }
      await page.getByTestId("builds-close").click();
      if (!size.touch) {
        await shot(page.locator("header.toolbar"), "builds-header-desktop.png");
      } else {
        // the longest name stays inside the sheet
        await openMore(page);
        const sheet = await page.getByTestId("more-sheet").boundingBox();
        expect((sheet?.x ?? -1) + (sheet?.width ?? 999)).toBeLessThanOrEqual(size.width);
        expect(sheet?.x ?? -1).toBeGreaterThanOrEqual(0);
        await closeMore(page);
      }
    });
  });
}
