import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { ready, serveFixture } from "./support";

// Screenshots go to this directory when it is set (outside the repository).
const out = process.env.E2E_OUT;

const toCode = (xml: string) =>
  deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const PASTED = toCode('<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>');
const CREATED = toCode('<PathOfBuilding2><Build created="1"/></PathOfBuilding2>');

interface FakeHook {
  /** The next createBuild fails with this text. */
  newBuildError: string | null;
  requests: unknown[];
}

/** A fake engine with invented skills; `createBuild` answers with a code whose XML says it was created. */
async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript((created: string) => {
    const stats = (dps: number) => ({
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
      Str: 0,
      Dex: 0,
      Int: 0,
      Ward: 0,
      ReqStr: 0,
      ReqDex: 0,
      ReqInt: 0,
      SpiritUnreserved: 100,
    });
    const skill = (name: string, gemType: string, tags: string[], minLevel = 1) => ({
      id: `Skill${name.replace(/\W/g, "")}`,
      name,
      gemType,
      tags,
      weaponTypes: [],
      minLevel,
      attribute: null,
    });
    const skills = [
      skill("Alpha Slash", "Attack", ["Melee"]),
      skill("Bow Volley", "Attack", ["Bow", "Projectile"]),
      skill("Crush Test", "Attack", ["Melee", "Slam"], 12),
      skill("Dash Strike", "Attack", ["Melee", "Movement"]),
      skill("Zeta Bolt", "Spell", ["Fire", "Projectile"]),
      skill("Frost Wave", "Spell", ["Cold", "Area"]),
      skill("Storm Test", "Spell", ["Lightning", "Area"]),
      skill("High Spell", "Spell", ["Chaos"], 30),
      skill("Spark Test", "Spell", ["Lightning", "Projectile"]),
      skill("Test Aura", "Buff", ["Aura"]),
      skill("Test Totem", "Totem", ["Totem"]),
      skill("Test Minion", "Minion", ["Minion"]),
    ];
    let current = { className: "Tester", level: 60 };
    const fake: { newBuildError: string | null; requests: unknown[] } = { newBuildError: null, requests: [] };
    const pool = {
      size: 2,
      async loadBuild(xml: string) {
        // the created XML stands for what the request said; a reload keeps it in the session storage
        if (!xml.includes('created="1"')) current = { className: "Tester", level: 60 };
        else current = JSON.parse(sessionStorage.getItem("fakeCurrent") ?? JSON.stringify(current));
        return {
          status: "ok",
          value: {
            className: current.className,
            ascendancyName: "",
            level: current.level,
            nodes: [],
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: [{ index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] }],
            mainSkillGroup: 1,
            stats: stats(1000),
            points: { extra: 0, freeNodes: [] },
          },
        };
      },
      async listSkills() {
        await new Promise((r) => setTimeout(r, 30));
        return skills;
      },
      async createBuildCode(request: { className: string; level: number }) {
        fake.requests.push(request);
        if (fake.newBuildError) throw new Error(fake.newBuildError);
        current = { className: request.className, level: request.level };
        sessionStorage.setItem("fakeCurrent", JSON.stringify(current));
        return { status: "ok", value: { code: created, gear: [], skillDisabled: null } };
      },
      async setTree() {
        return {
          status: "ok",
          value: { stats: stats(1000), unknownNodes: [], points: { extra: 0, freeNodes: [] } },
        };
      },
      async setMainSkill() {
        return { status: "ok", value: stats(1) };
      },
      async exportBuild() {
        return "<PathOfBuilding2/>";
      },
      async powerGroups() {
        return { status: "ok", value: [[103]] };
      },
      async nodePower(_stat: string, ids: number[]) {
        const power: Record<string, number | null> = {};
        for (const id of ids) power[String(id)] = 100;
        return {
          status: "ok",
          value: { base: stats(1000), power, attributes: { strength: 0, dexterity: 0, intelligence: 0 } },
        };
      },
      async evaluateMany(candidates: unknown[]) {
        return { status: "ok", value: candidates.map(() => stats(1000)) };
      },
    };
    (window as unknown as Record<string, unknown>).__fake = fake;
    (window as unknown as Record<string, unknown>).__plannerEngine = async (
      onProgress: (p: unknown) => void,
    ) => {
      onProgress("start");
      return pool;
    };
  }, CREATED);
}

async function open(page: Page) {
  await fakeEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

const names = (page: Page) => page.getByTestId("newbuild-skill").locator(".newbuild-skill-name");
const skill = (page: Page, name: string) => page.getByTestId("newbuild-skill").filter({ hasText: name });

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

async function openDialog(page: Page) {
  await page.getByTestId("newbuild-open").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeVisible();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
}

async function importPasted(page: Page) {
  await page.getByTestId("import-open").click();
  await page.getByTestId("import-code").fill(PASTED);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`new build, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("the dialog lists attacks and spells, filters, and locks skills by level", async ({ page }) => {
      await open(page);
      await expect(page.getByTestId("newbuild-open")).toBeVisible();
      await openDialog(page);
      await expect(page.getByTestId("newbuild-create")).toBeDisabled();
      // nothing imported yet: the level starts at 1, not at the level of the empty build on screen
      await expect(page.getByTestId("newbuild-level")).toHaveValue("1");
      await page.getByTestId("newbuild-level").fill("1");
      await expect(names(page)).toHaveText([
        "Alpha Slash",
        "Bow Volley",
        "Dash Strike",
        "Frost Wave",
        "Spark Test",
        "Storm Test",
        "Zeta Bolt",
        "Crush Test",
        "High Spell",
      ]);
      await expect(skill(page, "Test Aura")).toHaveCount(0);
      await expect(skill(page, "High Spell")).toBeDisabled();
      await expect(skill(page, "High Spell")).toContainText("from level 30");

      await page.getByTestId("newbuild-skill-filter").fill("lightning area");
      await expect(names(page)).toHaveText(["Storm Test"]);
      await page.getByTestId("newbuild-skill-filter").fill("");
      await page.getByTestId("newbuild-level").fill("30");
      await expect(skill(page, "High Spell")).toBeEnabled();
      await skill(page, "High Spell").click();
      await expect(skill(page, "High Spell")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByTestId("newbuild-create")).toBeEnabled();
      // lowering the level drops a choice the level cannot use
      await page.getByTestId("newbuild-level").fill("5");
      await expect(page.getByTestId("newbuild-create")).toBeDisabled();

      await page.getByTestId("newbuild-skill-filter").fill("fire");
      await page.getByTestId("newbuild-level").fill("20");
      await shot(page, `newbuild-dialog-${size.width}.png`);
      const box = await page.getByTestId("newbuild-dialog").boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width + 0.5);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height + 0.5);
      await page.getByTestId("newbuild-cancel").click();
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    });

    test("the keys move through the list", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("1");
      await page.getByTestId("newbuild-skill-filter").focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("newbuild-skill").first()).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(skill(page, "Bow Volley")).toHaveAttribute("aria-selected", "true");
    });

    test("Create makes the build, closes the dialog, notes the gear and opens the optimiser", async ({
      page,
    }) => {
      await open(page);
      await expect(page.getByTestId("gear-note")).toHaveCount(0);
      await openDialog(page);
      await page.getByTestId("newbuild-class").selectOption({ label: "Mocker" });
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText("1,000");
      await expect(page.getByTestId("class-select")).toHaveValue(/\d+/);
      await expect(page.getByTestId("class-select").locator("option:checked")).toHaveText("Mocker");
      await expect(page.getByTestId("level-input")).toHaveValue("34");
      await expect(page.getByTestId("gear-note")).toHaveText(
        "Numbers assume typical rare gear for level 34.",
      );
      await expect(page.getByTestId("optimise-panel")).toBeVisible();
      await expect(page.getByTestId("optimise-free")).toHaveText(/^\d+ free points? to spend$/);
      const request = await page.evaluate(
        () => (window as unknown as { __fake: FakeHook }).__fake.requests[0],
      );
      expect(request).toMatchObject({ className: "Mocker", level: 34, skill: "SkillZetaBolt" });
      await shot(page, `newbuild-created-${size.width}.png`);

      // the note is one line, not cut off
      const note = await page.getByTestId("gear-note").boundingBox();
      expect(note?.height ?? 0).toBeLessThan(40);
      expect(await page.getByTestId("gear-note").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
        true,
      );

      // a reload keeps the build and the note, and does not open the optimiser again
      await page.reload();
      await ready(page);
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("gear-note")).toContainText("level 34");
      await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
      await expect(page.getByTestId("level-input")).toHaveValue("34");

      // a pasted import afterwards removes the note
      await importPasted(page);
      await expect(page.getByTestId("gear-note")).toHaveCount(0);
    });

    test("an engine error keeps the dialog open with the text", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await skill(page, "Alpha Slash").click();
      await page.evaluate(() => {
        (window as unknown as { __fake: FakeHook }).__fake.newBuildError = "The gem table is missing";
      });
      await page.getByTestId("newbuild-level").fill("20");
      await skill(page, "Alpha Slash").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("newbuild-error")).toHaveText("The gem table is missing");
      await expect(page.getByTestId("newbuild-dialog")).toBeVisible();
      await expect(page.getByTestId("newbuild-create")).toBeEnabled();
    });
  });
}

test.describe("new build, loaded build", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true, isMobile: true });

  test("both buttons are reachable next to a loaded build", async ({ page }) => {
    await open(page);
    await importPasted(page);
    const strip = page.getByTestId("stats-bar");
    await page.getByTestId("newbuild-open").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("newbuild-open")).toBeVisible();
    await expect(page.getByTestId("import-open")).toBeVisible();
    const box = await page.getByTestId("newbuild-open").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    // a loaded build gives its level as the default
    await page.getByTestId("newbuild-open").click();
    await expect(page.getByTestId("newbuild-level")).toHaveValue("60");
    await page.getByTestId("newbuild-cancel").click();
    expect(await strip.evaluate((el) => el.scrollWidth >= el.clientWidth)).toBe(true);
  });
});
