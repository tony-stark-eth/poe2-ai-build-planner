import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, closeMore, N, nodePoint, openMore, openSheet, ready, serveFixture } from "./support";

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
  /** Figures added to every answer: attribute requirements and what the build has. */
  figures: Record<string, number>;
  /** Ids the engine says give a figure; null: the engine cannot say. */
  usable: string[] | null;
  /** The support gems createBuild answers with. */
  supports: { id: string; name: string; tier: number; adds?: number }[];
  /** The next setGearTier and setSupports fail with this text. */
  gearTierError: string | null;
  /** The ids setSupports was asked to leave out, one list per call. */
  excludes: string[][];
  /** How many fits the engine has answered. */
  fits: number;
  /** The tiers setGearTier was asked for. */
  tiers: string[];
  /** The helper skills createBuild answers with when it was asked for them; null: the engine says nothing of them. */
  companions:
    | { id: string; name: string; role: string; gemLevel: number; spirit: number; gain: number }[]
    | null;
  /** The helper skills the engine rejected. */
  rejected: { id: string; name: string; role: string; gain: number; reason: string }[];
  /** The ids setCompanions was asked to leave out, one list per call. */
  companionExcludes: string[][];
  /** Milliseconds between the step reports of a create or a fit; 0: the fake reports none. */
  stepDelay: number;
  /** The tree version the fake rules name; null: the engine cannot say the rules. */
  rulesTree: string | null;
  /** Names of skills added to the list. */
  extraSkills: string[];
}

/** A fake engine with invented skills; `createBuild` answers with a code whose XML says it was created. */
async function fakeEngine(page: Page): Promise<void> {
  await page.addInitScript((created: string) => {
    const fake: {
      newBuildError: string | null;
      requests: unknown[];
      figures: Record<string, number>;
      usable: string[] | null;
      supports: { id: string; name: string; tier: number; adds?: number }[];
      gearTierError: string | null;
      tiers: string[];
      excludes: string[][];
      fits: number;
      companions:
        | { id: string; name: string; role: string; gemLevel: number; spirit: number; gain: number }[]
        | null;
      rejected: { id: string; name: string; role: string; gain: number; reason: string }[];
      companionExcludes: string[][];
      stepDelay: number;
      rulesTree: string | null;
      extraSkills: string[];
    } = {
      newBuildError: null,
      requests: [],
      figures: {},
      usable: null,
      supports: [],
      gearTierError: null,
      tiers: [],
      excludes: [],
      fits: 0,
      companions: null,
      rejected: [],
      companionExcludes: [],
      stepDelay: 0,
      rulesTree: null,
      extraSkills: [],
    };
    // the gear plan the fake engine answers with: invented stats, tiers and requirements
    const gearPlan = () => [
      {
        slot: "Weapon 1",
        base: "Invented Wand",
        mods: [
          {
            id: "a",
            text: "Invented spell stat 20",
            kind: "prefix",
            why: "damage",
            damage: 0.2,
            ehp: 0,
            tier: 2,
            tiers: 6,
            itemLevel: 60,
          },
          {
            id: "b",
            text: "Invented template stat",
            kind: "suffix",
            why: "template",
            damage: null,
            ehp: null,
            tier: 3,
            tiers: 5,
            itemLevel: 40,
          },
        ],
        damage: 0.3,
        ehp: 0,
        requires: { level: 30, str: 0, dex: 0, int: 55 },
      },
      {
        slot: "Helmet",
        base: "Invented Helm",
        mods: [
          {
            id: "c",
            text: "+12% to Invented Resistance",
            kind: "suffix",
            why: "resistance",
            damage: null,
            ehp: 0.1,
            tier: 1,
            tiers: 8,
            itemLevel: 72,
          },
          {
            id: "d",
            text: "Invented life stat 90",
            kind: "prefix",
            why: "defence",
            damage: 0,
            ehp: 0.2,
            tier: 4,
            tiers: 9,
            itemLevel: 44,
          },
        ],
        damage: 0,
        ehp: 0.3,
        requires: { level: 28, str: 40, dex: 0, int: 0 },
      },
    ];
    const gearCheck = () => [
      { element: "fire", resist: 75, cap: 75, atCap: true },
      { element: "cold", resist: 60, cap: 75, atCap: false },
      { element: "lightning", resist: 75, cap: 75, atCap: true },
    ];
    const gearFacts = { prefixes: 3, suffixes: 2, roll: 0.5, below: 2, belowPicked: 1, resists: 1, picks: 3 };
    // the damage the fake engine finds for the gear of a tier
    const DAMAGE: Record<string, number> = { starter: 100, typical: 1000, strong: 2000 };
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
      ...fake.figures,
    });
    const skill = (
      name: string,
      gemType: string,
      tags: string[],
      minLevel = 1,
      attribute: string | null = null,
    ) => ({
      id: `Skill${name.replace(/\W/g, "")}`,
      name,
      gemType,
      tags,
      weaponTypes: [],
      minLevel,
      attribute,
    });
    const skills = [
      skill("Alpha Slash", "Attack", ["Melee"], 1, "str"),
      skill("Bow Volley", "Attack", ["Bow", "Projectile"], 1, "dex"),
      skill("Crush Test", "Attack", ["Melee", "Slam"], 12, "str"),
      skill("Dash Strike", "Attack", ["Melee", "Movement"]),
      skill("Zeta Bolt", "Spell", ["Fire", "Projectile"], 1, "int"),
      skill("Frost Wave", "Spell", ["Cold", "Area"]),
      skill("Storm Test", "Spell", ["Lightning", "Area"]),
      skill("High Spell", "Spell", ["Chaos"], 30, "dex"),
      skill("Spark Test", "Spell", ["Lightning", "Projectile"]),
      skill("Test Aura", "Buff", ["Aura"]),
      skill("Test Totem", "Totem", ["Totem"]),
      skill("Test Minion", "Minion", ["Minion"]),
    ];
    let current = { className: "Tester", level: 60, tier: "typical" };
    // what the last fit left out; kept over a reload like the build itself
    let lastFit: { exclude: string[]; companions: string[] } = JSON.parse(
      sessionStorage.getItem("fakeLastFit") ?? '{"exclude":[],"companions":[]}',
    );

    // the step reports of a running command (the pool's onStep); null when it has answered
    const stepListeners: Array<(step: unknown) => void> = [];
    const reporting = async (): Promise<void> => {
      if (!fake.stepDelay) return;
      const steps = [
        { key: "gear", done: 2, total: 9 },
        { key: "supports", done: 1, total: 5 },
        { key: "numbers", done: 0, total: 1 },
      ];
      for (const step of steps) {
        for (const listener of stepListeners) listener(step);
        await new Promise((r) => setTimeout(r, fake.stepDelay));
      }
    };
    const ended = (): void => {
      if (fake.stepDelay) for (const listener of stepListeners) listener(null);
    };

    const pool = {
      size: 2,
      onStep(listener: (step: unknown) => void) {
        stepListeners.push(listener);
        return () => {
          stepListeners.splice(stepListeners.indexOf(listener), 1);
        };
      },
      async loadBuild(xml: string) {
        // the created XML stands for what the request said; a reload keeps it in the session storage
        if (!xml.includes('created="1"')) current = { className: "Tester", level: 60, tier: "typical" };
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
            stats: stats(DAMAGE[current.tier] ?? 1000),
            points: { extra: 0, freeNodes: [] },
          },
        };
      },
      async listSkills() {
        await new Promise((r) => setTimeout(r, 30));
        return [...skills, ...fake.extraSkills.map((n) => skill(n, "Attack", ["Melee"]))];
      },
      async rules() {
        if (fake.rulesTree === null) throw new Error("not available");
        return JSON.stringify({ gameVersion: { latestTreeVersion: fake.rulesTree } });
      },
      async usableSkills() {
        await new Promise((r) => setTimeout(r, 2500));
        if (!fake.usable) throw new Error("not available");
        return fake.usable;
      },
      async createBuildCode(request: {
        className: string;
        level: number;
        gear?: boolean | string;
        companions?: boolean;
      }) {
        fake.requests.push(request);
        if (fake.newBuildError) throw new Error(fake.newBuildError);
        await reporting();
        ended();
        const tier = typeof request.gear === "string" ? request.gear : "typical";
        current = { className: request.className, level: request.level, tier };
        sessionStorage.setItem("fakeCurrent", JSON.stringify(current));
        return {
          status: "ok",
          value: {
            code: created,
            gear: [],
            gearTier: tier,
            gearPlan: gearPlan(),
            gearCheck: gearCheck(),
            gearFacts,
            supports: fake.supports,
            ...(request.companions &&
              fake.companions !== null && {
                companions: fake.companions,
                companionsRejected: fake.rejected,
                companionsExcluded: [],
              }),
            skillDisabled: null,
          },
        };
      },
      // The fit (the engine's checkpoint). The fake notes what changed against the last fit: a tier, the Support Gems or the
      // helper skills left out, so that the specs read one entry per change the player made.
      async fitCode(request: {
        tier: string;
        exclude: string[];
        companions?: { exclude: string[] } | boolean;
      }) {
        const left = typeof request.companions === "object" ? request.companions.exclude : [];
        const same = (a: string[], b: string[]) => a.join() === b.join();
        if (request.tier !== current.tier) fake.tiers.push(request.tier);
        if (!same(request.exclude, lastFit.exclude)) fake.excludes.push(request.exclude);
        if (typeof request.companions === "object" && !same(left, lastFit.companions))
          fake.companionExcludes.push(left);
        lastFit = { exclude: request.exclude, companions: left };
        sessionStorage.setItem("fakeLastFit", JSON.stringify(lastFit));
        await reporting();
        ended();
        await new Promise((r) => setTimeout(r, 150));
        if (fake.gearTierError) throw new Error(fake.gearTierError);
        current = { ...current, tier: request.tier };
        sessionStorage.setItem("fakeCurrent", JSON.stringify(current));
        fake.fits++;
        // the engine picks as many Support Gems as before from the chosen ones and one more gem it had not picked
        const all = [...fake.supports, { id: "SupportDelta", name: "Delta Support", tier: 1 }];
        const supports =
          request.exclude.length === 0
            ? fake.supports
            : all.filter((x) => !request.exclude.includes(x.id)).slice(0, fake.supports.length);
        const companions = fake.companions ?? [];
        return {
          status: "ok",
          value: {
            code: created,
            gear: [],
            gearTier: request.tier,
            gearPlan: gearPlan(),
            gearCheck: gearCheck(),
            gearFacts,
            supports,
            ...(typeof request.companions === "object" &&
              fake.companions !== null && {
                companions: companions.filter((c) => !left.includes(c.id)),
                companionsRejected: fake.rejected,
                companionsExcluded: left.map((id) => ({
                  id,
                  name: companions.find((c) => c.id === id)?.name ?? id,
                })),
              }),
            skillDisabled: null,
          },
        };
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
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeVisible();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
}

async function importPasted(page: Page) {
  await (await action(page, "import-open")).click();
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
      await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText("10,000");
      await expect(page.getByTestId("class-select")).toHaveValue(/\d+/);
      await expect(page.getByTestId("class-select").locator("option:checked")).toHaveText("Mocker");
      await openMore(page);
      await expect(page.getByTestId("level-input")).toHaveValue("34");
      await closeMore(page);
      await expect(page.getByTestId("gear-note")).toContainText("for level 34");
      await expect(page.getByTestId("gear-tier-typical")).toBeChecked();
      await expect(page.getByTestId("gear-supports")).toHaveCount(0);
      await expect(page.getByTestId("optimise-panel")).toBeVisible();
      await expect(page.getByTestId("optimise-free")).toHaveText(/^\d+ free points? to spend$/);
      const request = await page.evaluate(
        () => (window as unknown as { __fake: FakeHook }).__fake.requests[0],
      );
      expect(request).toMatchObject({ className: "Mocker", level: 34, skill: "SkillZetaBolt" });
      await shot(page, `newbuild-created-${size.width}.png`);

      // the row is one line, not cut off
      const note = await page.getByTestId("gear-note").boundingBox();
      expect(note?.height ?? 0).toBeLessThan(90);
      expect(await page.getByTestId("gear-note").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
        true,
      );
      // the check of the chosen tier stands before the word, not over its last letter
      const chosen = page.getByTestId("gear-note").locator('.gear-tier-option[data-checked="true"]');
      const fit = await chosen.evaluate((label) => {
        const box = label.getBoundingClientRect();
        const name = label.querySelector(".gear-tier-name")?.getBoundingClientRect();
        const mark = getComputedStyle(label, "::after");
        const markWidth = Number.parseFloat(mark.width);
        const markMargin = Number.parseFloat(mark.marginRight);
        return {
          nameLeft: name?.left ?? 0,
          nameRight: name?.right ?? 0,
          boxLeft: box.left,
          boxRight: box.right,
          markWidth,
          markMargin,
          position: mark.position,
          fits: label.scrollWidth <= label.clientWidth,
        };
      });
      expect(fit.position).toBe("static");
      expect(fit.fits).toBe(true);
      // the check (width plus margin) lies between the box edge and the word
      expect(fit.nameLeft - fit.boxLeft).toBeGreaterThanOrEqual(fit.markWidth + fit.markMargin);
      expect(fit.nameRight).toBeLessThanOrEqual(fit.boxRight);

      // a reload keeps the build and the note, and does not open the optimiser again
      await page.reload();
      await ready(page);
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("gear-note")).toContainText("level 34");
      await expect(page.getByTestId("optimise-panel")).toHaveCount(0);
      await openMore(page);
      await expect(page.getByTestId("level-input")).toHaveValue("34");
      await closeMore(page);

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
    // with a build on screen the action buttons are in the More sheet
    await openMore(page);
    await expect(page.getByTestId("newbuild-open")).toBeVisible();
    await expect(page.getByTestId("import-open")).toBeVisible();
    const box = await page.getByTestId("newbuild-open").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    // a loaded build gives its level as the default
    await (await action(page, "newbuild-open")).click();
    await page.getByTestId("newbuild-path-skill").click();
    await expect(page.getByTestId("newbuild-level")).toHaveValue("60");
    await page.getByTestId("newbuild-cancel").click();
  });
});

const setFigures = (page: Page, figures: Record<string, number>) =>
  page.evaluate((f) => {
    (window as unknown as { __fake: FakeHook }).__fake.figures = f;
  }, figures);

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`skills that fit, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("a class with two main attributes lists its skills first and the others say what they need", async ({
      page,
    }) => {
      await open(page);
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("1");
      // the first class has the same base in all three attributes: everything fits, order by name
      await expect(names(page).first()).toHaveText("Alpha Slash");
      await expect(page.getByText(/needs (Strength|Dexterity|Intelligence)/)).toHaveCount(0);

      // the second class is strongest in Strength and Intelligence: the Dexterity skill moves behind the fitting ones
      await skill(page, "Bow Volley").click();
      await page.getByTestId("newbuild-class").selectOption({ label: "Mocker" });
      await expect(names(page)).toHaveText([
        "Alpha Slash",
        "Dash Strike",
        "Frost Wave",
        "Spark Test",
        "Storm Test",
        "Zeta Bolt",
        "Bow Volley",
        "Crush Test",
        "High Spell",
      ]);
      await expect(skill(page, "Bow Volley")).toContainText("needs Dexterity");
      await expect(skill(page, "Alpha Slash")).not.toContainText("needs");
      // the chosen skill stays chosen over the class change
      await expect(skill(page, "Bow Volley")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByTestId("newbuild-hint")).toContainText(
        "Skills of other classes work too; they cost a few extra points.",
      );
      await expect(page.getByTestId("newbuild-hint")).toContainText(
        "Auras, curses and other buffs cannot be the main skill.",
      );
      const create = await page.getByTestId("newbuild-create").boundingBox();
      expect((create?.y ?? 0) + (create?.height ?? 0)).toBeLessThanOrEqual(size.height + 0.5);
      await shot(page, `fit-dialog-${size.width}.png`);
    });

    test("the requirement line shows what is missing, follows a recalculation and stays away without figures", async ({
      page,
    }) => {
      await open(page);
      await importPasted(page);
      await expect(page.getByTestId("requirement-note")).toHaveCount(0);

      await setFigures(page, { Str: 50, ReqStr: 75, Dex: 40, ReqDex: 40, Int: 10, ReqInt: 25 });
      // a change of the tree makes the engine answer again
      const a1 = await nodePoint(page, N.A1);
      await page.mouse.click(a1.x, a1.y);
      const note = page.getByTestId("requirement-note");
      await expect(note).toHaveText(
        "Your skill and gear need 25 more Strength and 15 more Intelligence. In the game you cannot use them until then.",
      );
      await expect(note).toHaveAttribute("role", "status");
      await shot(page, `fit-requirement-${size.width}.png`);

      await setFigures(page, { Str: 80, ReqStr: 75, Dex: 40, ReqDex: 40, Int: 30, ReqInt: 25 });
      await page.getByTestId("undo").click();
      await expect(note).toHaveCount(0);
    });
  });
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`gear tiers, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    const makeBuild = async (page: Page, tier?: "starter" | "strong", waitFirstFit = true) => {
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      if (tier) await page.getByTestId(`newbuild-gear-${tier}`).check({ force: true });
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      if (waitFirstFit) await waitForFirstFit(page);
    };
    const requests = (page: Page) =>
      page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.requests);
    const damage = (page: Page) => page.getByTestId("stat-TotalDPS-value");

    test("the dialog offers three gear tiers, Typical first chosen, and sends the choice", async ({
      page,
    }) => {
      await open(page);
      await openDialog(page);
      const group = page.getByTestId("newbuild-gear");
      await expect(group).toBeVisible();
      for (const [tier, label, line] of [
        ["starter", "Starter", "What drops while levelling and in the first maps"],
        ["typical", "Typical", "Solid gear after some weeks, bought cheaply or crafted simply"],
        ["strong", "Strong", "What characters at the top of the ladder wear"],
      ]) {
        await expect(page.getByTestId(`newbuild-gear-${tier}`)).toHaveAttribute("value", tier ?? "");
        await expect(group.locator("label").filter({ hasText: label ?? "" })).toContainText(line ?? "");
      }
      await expect(page.getByTestId("newbuild-gear-typical")).toBeChecked();
      await shot(page, `gear-dialog-${size.width}.png`);
      await page.getByTestId("newbuild-cancel").click();

      await makeBuild(page, "strong");
      expect((await requests(page))[0]).toMatchObject({ skill: "SkillZetaBolt", level: 34, gear: "strong" });
      await expect(page.getByTestId("gear-note")).toContainText("level 34");
      await expect(damage(page)).toHaveText("20,000");
      await expect(page.getByTestId("gear-tier-strong")).toBeChecked();
    });

    test("the dialog starts at Typical every time and sends it when nothing is chosen", async ({ page }) => {
      await open(page);
      await makeBuild(page, "starter");
      await openDialog(page);
      await expect(page.getByTestId("newbuild-gear-typical")).toBeChecked();
      await page.getByTestId("newbuild-cancel").click();
      await makeBuild(page);
      expect((await requests(page))[1]).toMatchObject({ gear: "typical" });
    });

    test("the switch under the numbers changes the tier and the numbers, and survives a reload", async ({
      page,
    }) => {
      await open(page);
      await makeBuild(page);
      await expect(page.getByTestId("gear-note")).toContainText("for level 34");
      await expect(page.getByTestId("gear-tier-typical")).toBeChecked();
      await expect(damage(page)).toHaveText("10,000");

      // the new build is fitted once on its own tree first
      await expect(page.getByTestId("gear-tier-starter")).toBeEnabled();
      await openSheet(page);
      await page.getByTestId("gear-tier-starter").check({ force: true });
      // while the engine chooses, the buttons are disabled and a text says so
      // (read in one snapshot: the fit can end between two separate checks)
      await expect
        .poll(() =>
          page.evaluate(() => {
            const busy = document.querySelector('[data-testid="gear-tier-busy"]');
            const strong = document.querySelector(
              '[data-testid="gear-tier-strong"]',
            ) as HTMLInputElement | null;
            return busy ? [busy.textContent, strong?.disabled] : null;
          }),
        )
        .toEqual(["Choosing gear and gems…", true]);
      await expect(damage(page)).toHaveText("1,000");
      await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
      await expect(page.getByTestId("gear-tier-starter")).toBeChecked();
      await shot(page, `gear-switch-${size.width}.png`);

      await openSheet(page);
      await page.getByTestId("gear-tier-strong").check({ force: true });
      await expect(damage(page)).toHaveText("20,000");
      expect(await page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.tiers)).toEqual([
        "starter",
        "strong",
      ]);
      // the level of the build did not change with the gear
      await openMore(page);
      await expect(page.getByTestId("level-input")).toHaveValue("34");
      await closeMore(page);

      await page.reload();
      await ready(page);
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("gear-tier-strong")).toBeChecked();
      await expect(page.getByTestId("gear-note")).toContainText("level 34");

      // a pasted build has no assumed gear, so no switch
      await importPasted(page);
      await expect(page.getByTestId("gear-tier")).toHaveCount(0);
    });

    test("the dialog and the gear line say which step the engine is at", async ({ page }) => {
      await open(page);
      // each step stays 1.5 s: with 500 ms a loaded runner missed a step between two polls (1 in 4 at load 30)
      await page.evaluate(() => {
        (window as unknown as { __fake: FakeHook }).__fake.stepDelay = 1500;
      });
      await openDialog(page);
      await page.getByTestId("newbuild-class").selectOption({ label: "Mocker" });
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      const progress = page.getByTestId("newbuild-progress");
      await expect(progress).toHaveAttribute("role", "status");
      await expect(progress).not.toHaveText("");
      await expect(progress).toHaveText("Choosing gear (3 of 9)");
      await expect(page.getByRole("progressbar", { name: "Making the build" })).toBeVisible();
      await expect(progress).toHaveText("Choosing Support Gems (2 of 5)");
      await expect(progress).toHaveText("Calculating the numbers");
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden({ timeout: 20_000 });
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");

      // the gear change shows the step instead of the fixed text
      await expect(page.getByTestId("gear-tier-starter")).toBeEnabled();
      await openSheet(page);
      await page.getByTestId("gear-tier-starter").check({ force: true });
      await expect(page.getByTestId("gear-tier-busy")).toHaveText("Choosing gear (3 of 9)");
      await expect(page.getByTestId("gear-tier-busy")).toHaveText("Choosing Support Gems (2 of 5)");
      await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 10_000 });
    });

    test("the row is never enabled between the build showing and its first fit ending, then Strong applies", async ({
      page,
    }) => {
      await open(page);
      // Polling cannot catch a gap of a few frames, so the page itself looks at every change of the document: a moment with
      // the numbers shown ("ready"), the Strong button enabled and no fit answered yet is the gap in which a tap would meet
      // a row that a fit then takes away, or start a second fit beside the first.
      await page.evaluate(() => {
        const w = window as unknown as { __fake: { fits: number }; __gap: boolean };
        w.__gap = false;
        const look = () => {
          const bar = document.querySelector('[data-testid="stats-bar"]');
          const strong = document.querySelector<HTMLInputElement>('[data-testid="gear-tier-strong"]');
          if (
            bar?.getAttribute("data-state") === "ready" &&
            strong &&
            !strong.disabled &&
            w.__fake.fits === 0
          )
            w.__gap = true;
        };
        new MutationObserver(look).observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
        });
      });
      await makeBuild(page, undefined, false);
      await expect(page.getByTestId("gear-tier-strong")).toBeEnabled();
      expect(await page.evaluate(() => (window as unknown as { __gap: boolean }).__gap)).toBe(false);
      expect(await page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.fits)).toBe(1);
      // the input itself takes no taps (its label does)
      await openSheet(page);
      await page.getByTestId("gear-tier").locator("label").filter({ hasText: "Strong" }).click();
      await expect(page.getByTestId("gear-tier-strong")).toBeChecked();
      await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 10_000 });
      await expect(damage(page)).toHaveText("20,000");
      expect(await page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.tiers)).toEqual([
        "strong",
      ]);
    });

    test("an engine refusal shows its sentence and keeps the tier", async ({ page }) => {
      await open(page);
      await makeBuild(page);
      await page.evaluate(() => {
        (window as unknown as { __fake: FakeHook }).__fake.gearTierError =
          "This build has its own items; only the gear that was assumed for a new build can be changed.";
      });
      await expect(page.getByTestId("gear-tier-strong")).toBeEnabled();
      await openSheet(page);
      await page.getByTestId("gear-tier-strong").check({ force: true });
      await expect(page.getByTestId("gear-tier-error")).toContainText("has its own items");
      await expect(page.getByTestId("gear-tier-typical")).toBeChecked();
      await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
      await expect(page.getByTestId("gear-tier-typical")).toBeEnabled();
      await expect(damage(page)).toHaveText("10,000");
    });
  });
}

test.describe("gear choice on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test("fits the dialog without sideways scrolling and keeps the Create button on screen", async ({
    page,
  }) => {
    await open(page);
    await openDialog(page);
    const group = page.getByTestId("newbuild-gear");
    const box = await group.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360.5);
    for (const tier of ["starter", "typical", "strong"]) {
      const label = group.locator("label").filter({ has: page.getByTestId(`newbuild-gear-${tier}`) });
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const create = await page.getByTestId("newbuild-create").boundingBox();
    expect((create?.y ?? 0) + (create?.height ?? 0)).toBeLessThanOrEqual(640.5);
    await shot(page, "gear-dialog-360.png");
  });
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 360, height: 640 },
]) {
  test.describe(`view of the assumed gear at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: size.width < 600, isMobile: size.width < 600 });

    test("opens from the gear line, shows per slot the piece, what it requires and each stat with its tier", async ({
      page,
    }) => {
      await open(page);
      await expect(page.getByTestId("gear-view-open")).toHaveCount(0);
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("gear-view")).toBeHidden();
      await openSheet(page);
      await page.getByTestId("gear-view-open").click();
      const view = page.getByTestId("gear-view");
      await expect(view).toBeVisible();
      await expect(view.getByRole("heading", { name: "Assumed gear" })).toBeVisible();
      await expect(page.getByTestId("gear-view-intro")).toContainText("(tier typical)");
      // what the tier means is folded under its own heading
      const how = page.getByTestId("gear-view-how");
      await expect(how.locator("> summary")).toHaveText("How this gear is chosen");
      await expect(how).not.toHaveAttribute("open", "");
      await shot(page, `gear-view-fold-${size.width}.png`);
      await how.locator("> summary").click();
      await expect(how).toContainText(
        "Typical: five stats per piece, the three that help your build most one tier below the best your level allows, the others two tiers below, average rolls.",
      );
      const slots = page.getByTestId("gear-view-slot");
      await expect(slots).toHaveCount(2);
      await expect(slots.nth(0)).toContainText("Weapon 1: Invented Wand");
      await expect(slots.nth(0).getByTestId("gear-view-requires")).toHaveText(
        "Requires level 30, 55 Intelligence",
      );
      const stats = slots.nth(0).getByTestId("gear-view-stat");
      await expect(stats).toHaveCount(2);
      await expect(stats.nth(0)).toContainText("Invented spell stat 20");
      await expect(stats.nth(0)).toContainText("about 20 % more damage");
      await expect(how).toContainText("A percentage is what the stat adds");
      await expect(stats.nth(0)).toContainText("tier 2 of 6, item level 60");
      await expect(stats.nth(1)).toContainText("extra");
      await expect(stats.nth(1)).toContainText("tier 3 of 5, item level 40");
      await expect(page.getByTestId("gear-view-resistances")).toContainText(
        "Cold: 60%, under the cap of 75%",
      );
      // nothing sticks out sideways, and the dialog fits the screen
      const box = await view.boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 9999) <= size.width + 0.5).toBe(true);
      expect((box?.y ?? -1) >= 0 && (box?.y ?? 0) + (box?.height ?? 9999) <= size.height + 0.5).toBe(true);
      expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(
        await page.getByTestId("gear-view-body").evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await shot(page, `gear-view-${size.width}.png`);
      // the close button stays reachable after scrolling to the end
      await page.getByTestId("gear-view-body").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const close = page.getByTestId("gear-view-close");
      await expect(close).toBeInViewport();
      const closeBox = await close.boundingBox();
      expect(closeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      await close.click();
      await expect(view).toBeHidden();
      // while the gear is chosen again the button is disabled
      await expect(page.getByTestId("gear-tier-starter")).toBeEnabled();
      await page.evaluate(() => {
        (window as unknown as { __fake: FakeHook }).__fake.stepDelay = 500;
      });
      await openSheet(page);
      await page.getByTestId("gear-tier-starter").check({ force: true });
      await expect(page.getByTestId("gear-tier-busy")).toBeVisible();
      await expect(page.getByTestId("gear-view-open")).toBeDisabled();
      await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
      await expect(page.getByTestId("gear-view-open")).toBeEnabled();
      // a reload keeps the build and its gear view
      await page.reload();
      await ready(page);
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      await openSheet(page);
      await page.getByTestId("gear-view-open").click();
      await expect(page.getByTestId("gear-view-slot")).toHaveCount(2);
      await page.getByTestId("gear-view-close").click();
      await expect(page.getByTestId("gear-view")).toBeHidden();
    });
  });
}

/**
 * A new build is fitted once on its own tree right after it shows; the gear row is disabled while that runs, but the fit starts
 * a moment after the build shows, so "ready" and "enabled" can both be true before it has begun. A test that changes the
 * fake's answer or taps the row right after making a build waits for the fake's own count first.
 */
async function waitForFirstFit(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.fits))
    .toBeGreaterThan(0);
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
}

test.describe("gear row on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  const makeBuild = async (page: Page, skillName: string) => {
    await openDialog(page);
    await page.getByTestId("newbuild-level").fill("34");
    await skill(page, skillName).click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("gear-note")).toBeVisible();
  };

  /** Label and the three buttons on one line: the same vertical centre within 2 px, nothing cut off. The label is
   * short so that this holds with a wide font too (CI's font is wider than the local image's). */
  const expectOneLine = async (page: Page) => {
    const row = page.getByTestId("gear-note");
    const label = await row.locator(".gear-tier-label").boundingBox();
    const buttons = await row.locator(".gear-tier-option").evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { centre: r.y + r.height / 2, right: r.right };
      }),
    );
    expect(label).not.toBeNull();
    expect(buttons).toHaveLength(3);
    const labelCentre = (label?.y ?? 0) + (label?.height ?? 0) / 2;
    for (const b of buttons) expect(Math.abs(b.centre - labelCentre)).toBeLessThanOrEqual(2);
    expect(buttons[2]?.right ?? 999).toBeLessThanOrEqual(360);
    // "for level N" follows the buttons where it fits and wraps alone where the font is wider; it never sticks out.
    const level = await row.getByTestId("gear-level").boundingBox();
    expect((level?.x ?? 0) + (level?.width ?? 999)).toBeLessThanOrEqual(360);
    test.info().annotations.push({
      type: "gear-row-360",
      description: JSON.stringify({
        label: await row.locator(".gear-tier-label").textContent(),
        labelWidth: label?.width,
        lastButtonRight: buttons[2]?.right,
      }),
    });
  };

  test("while the gear is chosen the numbers say they are a first guess and Optimise waits", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as { __fake: FakeHook }).__fake.stepDelay = 800;
    });
    await openDialog(page);
    await page.getByTestId("newbuild-level").fill("34");
    await skill(page, "Zeta Bolt").click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    await expect(page.getByTestId("fit-guess")).toHaveText(
      "These numbers are a first guess and will change.",
    );
    await expect(page.getByTestId("optimise-open")).toBeDisabled();
    await expect(page.getByTestId("optimise-why")).toContainText("Gear and gems are being chosen.");
    await shot(page, "b4-first-guess-360.png");
    await expect(page.getByTestId("fit-guess")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("optimise-why")).toHaveCount(0);
  });

  test("the label and the three buttons sit on one line", async ({ page }) => {
    await open(page);
    await makeBuild(page, "Zeta Bolt");
    await expect(page.getByTestId("gear-supports")).toHaveCount(0);
    await expectOneLine(page);
    await shot(page, "gear-row-360.png");
  });

  test("with support gems one more line of the same block names them, and a tap opens the buttons", async ({
    page,
  }) => {
    await open(page);
    await setFake(page, {
      supports: [
        { id: "SupportAlpha", name: "Alpha Support", tier: 1, adds: 0.18 },
        { id: "SupportBeta", name: "Beta Support", tier: 2, adds: 0 },
      ],
    });
    await makeBuild(page, "Zeta Bolt");
    const toggle = page.getByTestId("supports-toggle");
    await expect(toggle).toContainText("Support gems: Alpha Support and Beta Support");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("gear-supports")).toHaveCount(0);
    await expectOneLine(page);
    const row = await page.getByTestId("gear-note").boundingBox();
    const line = await toggle.boundingBox();
    expect(line?.y ?? 0).toBeGreaterThan((await page.getByTestId("gear-tier").boundingBox())?.y ?? 0);
    expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual((row?.y ?? 0) + (row?.height ?? 0));
    await openSheet(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("support-SupportAlpha")).toHaveText("Alpha Support");
    await expect(page.getByTestId("support-SupportBeta")).toHaveText("Beta Support");
    await expect(page.getByTestId("support-why-SupportAlpha")).toHaveText(
      "Alpha Support: about 18 % more damage with it.",
    );
    await expect(page.getByTestId("support-why-SupportBeta")).toHaveText("Beta Support: almost nothing now.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, "gear-row-supports-360.png");
  });
});

test.describe("leaving out support gems", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  const three = [
    { id: "SupportAlpha", name: "Alpha Support", tier: 1 },
    { id: "SupportBeta", name: "Beta Support", tier: 2 },
    { id: "SupportGamma", name: "Gamma Support", tier: 1 },
  ];
  const makeBuild = async (page: Page) => {
    await open(page);
    await setFake(page, { supports: three });
    await openDialog(page);
    await page.getByTestId("newbuild-level").fill("34");
    await skill(page, "Zeta Bolt").click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await waitForFirstFit(page);
  };
  const openToggle = async (page: Page) => {
    await openSheet(page);
    await page.getByTestId("supports-toggle").click();
    await expect(page.getByTestId("supports-toggle")).toHaveAttribute("aria-expanded", "true");
  };
  const excludes = (page: Page) =>
    page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.excludes);
  const noSidewaysScroll = async (page: Page) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.getByTestId("gear-note").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  };

  test("a tap leaves a gem out, the engine chooses again, and a tap takes it back", async ({ page }) => {
    // three fits in a row; under load on two cores it took 30 to 44 s of the default 60
    test.setTimeout(120_000);
    await makeBuild(page);
    const toggle = page.getByTestId("supports-toggle");
    await expect(toggle).toHaveText("Support gems: Alpha Support, Beta Support and Gamma SupportChange");
    await expect(page.getByTestId("support-SupportAlpha")).toHaveCount(0);
    await openToggle(page);
    await expect(toggle).toContainText("Done");
    const buttons = page.getByTestId("gear-supports").locator("button");
    await expect(buttons).toHaveText(["Alpha Support", "Beta Support", "Gamma Support"]);
    await expect(page.getByTestId("support-SupportAlpha")).toHaveAttribute(
      "aria-label",
      "Leave out Alpha Support",
    );
    await expect(page.getByTestId("gear-left-out")).toHaveCount(0);
    const height = (await page.getByTestId("support-SupportAlpha").boundingBox())?.height ?? 0;
    expect(height).toBeGreaterThanOrEqual(29.5);

    await page.getByTestId("support-SupportAlpha").click();
    // while the engine works the buttons wait
    await expect(page.getByTestId("support-SupportBeta")).toBeDisabled();
    await expect(buttons).toHaveText(["Beta Support", "Gamma Support", "Delta Support"]);
    await expect(page.getByTestId("support-SupportBeta")).toBeEnabled();
    expect(await excludes(page)).toEqual([["SupportAlpha"]]);
    await expect(page.getByTestId("gear-left-out")).toContainText("Left out:");
    await expect(page.getByTestId("support-back-SupportAlpha")).toHaveAttribute(
      "aria-label",
      "Use Alpha Support again",
    );
    await expect(page.getByTestId("gear-tier-typical")).toBeChecked();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await noSidewaysScroll(page);
    await shot(page, "supports-open-360.png");

    // a second gem out: both stay listed, the buttons stay open
    await page.getByTestId("support-SupportBeta").click();
    await expect(page.getByTestId("support-back-SupportBeta")).toBeVisible();
    expect((await excludes(page)).at(-1)).toEqual(["SupportAlpha", "SupportBeta"]);
    await expect(toggle).toContainText("2 left out");

    // closed again: one line that says what is left out
    await openSheet(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("gear-supports")).toHaveCount(0);

    // a reload keeps the list, closed
    await page.reload();
    await ready(page);
    await expect(page.getByTestId("support-back-SupportAlpha")).toHaveCount(0);
    await expect(page.getByTestId("supports-toggle")).toContainText("2 left out");
    await openToggle(page);
    await expect(page.getByTestId("support-back-SupportAlpha")).toBeVisible();
    await expect(page.getByTestId("support-back-SupportBeta")).toBeVisible();

    await page.getByTestId("support-back-SupportAlpha").click();
    await expect(page.getByTestId("support-back-SupportAlpha")).toHaveCount(0);
    await expect(page.getByTestId("support-back-SupportBeta")).toBeVisible();
    expect((await excludes(page)).at(-1)).toEqual(["SupportBeta"]);
    await noSidewaysScroll(page);
  });

  test("an engine error shows as text and keeps the list", async ({ page }) => {
    await makeBuild(page);
    await openToggle(page);
    await page.evaluate(() => {
      (window as unknown as { __fake: FakeHook }).__fake.gearTierError =
        "The support gems could not be chosen.";
    });
    await page.getByTestId("support-SupportAlpha").click();
    const error = page.getByTestId("supports-error");
    await expect(error).toHaveText("The support gems could not be chosen.");
    await expect(error).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("gear-supports").locator("button")).toHaveText([
      "Alpha Support",
      "Beta Support",
      "Gamma Support",
    ]);
    await expect(page.getByTestId("support-SupportAlpha")).toBeEnabled();
    await noSidewaysScroll(page);
  });

  test("a build whose gems were all left out shows only the left-out line", async ({ page }) => {
    await open(page);
    await setFake(page, { supports: [three[0] as (typeof three)[number]] });
    await openDialog(page);
    await skill(page, "Zeta Bolt").click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    // the new build is fitted once first; the engine's answer changes after that. The fit starts a moment after the build
    // shows, so "not busy" alone can be true before it has begun: wait for the fake's own count.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake.fits))
      .toBeGreaterThan(0);
    await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { __fake: FakeHook }).__fake.supports = [];
    });
    await openToggle(page);
    await page.getByTestId("support-SupportAlpha").click();
    await expect(page.getByTestId("gear-supports")).toHaveCount(0);
    await expect(page.getByTestId("supports-toggle")).toHaveText("Support gems: none · 1 left outDone");
    await expect(page.getByTestId("support-back-SupportAlpha")).toBeVisible();
  });

  test("collapsed, long names stay on one line and nothing sticks out sideways", async ({ page }) => {
    await open(page);
    await setFake(page, {
      supports: [
        { id: "SupportA", name: "Extraordinarily Long Support Gem Name One", tier: 1 },
        { id: "SupportB", name: "Extraordinarily Long Support Gem Name Two", tier: 2 },
        { id: "SupportC", name: "Extraordinarily Long Support Gem Name Three", tier: 1 },
      ],
    });
    await openDialog(page);
    await skill(page, "Zeta Bolt").click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    const toggle = page.getByTestId("supports-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect((await toggle.boundingBox())?.height ?? 999).toBeLessThan(48);
    await noSidewaysScroll(page);
    await openToggle(page);
    await noSidewaysScroll(page);
    await page.getByTestId("support-SupportA").click();
    await expect(page.getByTestId("support-back-SupportA")).toBeVisible();
    await openSheet(page);
    await toggle.click();
    expect((await toggle.boundingBox())?.height ?? 999).toBeLessThan(48);
    await shot(page, "supports-360.png");
  });
});

test.describe("requirement line and gear note together", () => {
  test.use({ viewport: { width: 448, height: 900 }, hasTouch: true, isMobile: true });

  test("push the tree down by at most five lines", async ({ page }) => {
    await open(page);
    await setFigures(page, { Str: 10, ReqStr: 60, Dex: 10, ReqDex: 40, Int: 10, ReqInt: 30 });
    await openDialog(page);
    await page.getByTestId("newbuild-level").fill("30");
    await skill(page, "Alpha Slash").click();
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("requirement-note")).toBeVisible();
    await expect(page.getByTestId("gear-note")).toBeVisible();
    // the lines are counted once the gear is chosen: the text while it is being chosen is longer
    await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0);
    const lines = await page.evaluate(() => {
      const count = (id: string) => {
        const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
        const style = getComputedStyle(el);
        const pad = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
        return (el.getBoundingClientRect().height - pad) / Number.parseFloat(style.lineHeight);
      };
      return { gear: count("gear-note"), requirement: count("requirement-note") };
    });
    test.info().annotations.push({ type: "lines", description: JSON.stringify(lines) });
    // one line more than before: the three tier buttons are 44 px high (a tap target), not 30
    expect(Math.round(lines.gear) + Math.round(lines.requirement)).toBeLessThanOrEqual(5);
    await shot(page, "fit-notes-448.png");
  });
});

const setFake = (
  page: Page,
  patch: {
    usable?: string[] | null;
    supports?: { id: string; name: string; tier: number; adds?: number }[];
    companions?: FakeHook["companions"];
    rejected?: FakeHook["rejected"];
    rulesTree?: string | null;
    extraSkills?: string[];
  },
) =>
  page.evaluate((p) => {
    Object.assign((window as unknown as { __fake: FakeHook }).__fake, p);
  }, patch);

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`usable skills and supports, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("the check shows and goes; a skill without a figure is greyed out; a minion skill can be created, with its supports", async ({
      page,
    }) => {
      await open(page);
      // one attack is left out, the minion and the totem skill are in
      await setFake(page, {
        usable: [
          "SkillAlphaSlash",
          "SkillBowVolley",
          "SkillCrushTest",
          "SkillFrostWave",
          "SkillZetaBolt",
          "SkillStormTest",
          "SkillSparkTest",
          "SkillHighSpell",
          "SkillTestMinion",
        ],
        supports: [
          { id: "SupportAlpha", name: "Alpha Support", tier: 1, adds: 0.12 },
          { id: "SupportBeta", name: "Beta Support", tier: 2, adds: 0.05 },
          { id: "SupportGamma", name: "Gamma Support", tier: 1, adds: 0.004 },
        ],
      });
      await (await action(page, "newbuild-open")).click();
      await page.getByTestId("newbuild-path-skill").click();
      await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
      await page.getByTestId("newbuild-level").fill("20");
      // until the answer is there the old rule decides: the attack can be picked, the minion is not listed
      await expect(page.getByTestId("newbuild-checking")).toHaveText(
        "Checking which skills can be a main skill…",
      );
      await expect(page.getByTestId("newbuild-checking")).toHaveAttribute("role", "status");
      await expect(skill(page, "Dash Strike")).toBeEnabled();
      await expect(skill(page, "Test Minion")).toHaveCount(0);

      await expect(page.getByTestId("newbuild-checking")).toHaveCount(0);
      await expect(skill(page, "Dash Strike")).toBeDisabled();
      await expect(skill(page, "Dash Strike")).toContainText("cannot be a main skill");
      await expect(skill(page, "Test Minion")).toBeEnabled();
      await expect(skill(page, "Test Totem")).toHaveCount(0);
      await expect(page.getByTestId("newbuild-hint")).toContainText(
        "Auras, curses and other buffs cannot be the main skill.",
      );
      // a skill that is also too high for the level keeps the level reason
      await page.getByTestId("newbuild-level").fill("1");
      await expect(skill(page, "High Spell")).toContainText("from level 30");
      await page.getByTestId("newbuild-level").fill("20");
      await shot(page, `supports-dialog-${size.width}.png`);

      await skill(page, "Test Minion").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
      await expect(page.getByTestId("gear-note")).toContainText("for level 20");
      await expect(page.getByTestId("gear-tier-typical")).toBeChecked();
      await expect(page.getByTestId("supports-toggle")).toContainText(
        "Support gems: Alpha Support, Beta Support and Gamma Support",
      );
      // the optimiser opens once the build is stored (and lies over the sheet until it is closed)
      await expect(page.getByTestId("optimise-panel")).toBeVisible();
      await openSheet(page);
      await page.getByTestId("supports-toggle").click();
      await expect(page.getByTestId("gear-supports")).toContainText(
        "Picked by calculated damage, one at a time. Each percentage is what the gem adds with the others in place, measured before helper skills; they do not add up to the numbers at the top. Some only pay off under conditions the calculation does not check. Tap one to leave it out: the planner then picks another in its place, so you lose less than the percentage.",
      );
      await expect(page.getByTestId("gear-supports").locator("button")).toHaveText([
        "Alpha Support",
        "Beta Support",
        "Gamma Support",
      ]);
      await expect(page.getByTestId("support-why-SupportAlpha")).toContainText(
        "about 12 % more damage with it",
      );
      await expect(page.getByTestId("support-why-SupportGamma")).toContainText(
        "under 1 % more damage with it",
      );
      const request = await page.evaluate(
        () => (window as unknown as { __fake: FakeHook }).__fake.requests[0],
      );
      expect(request).toMatchObject({ skill: "SkillTestMinion", level: 20 });
      await shot(page, `supports-note-${size.width}.png`);

      // the note survives a reload
      await page.reload();
      await ready(page);
      await openSheet(page);
      await page.getByTestId("supports-toggle").click();
      await expect(page.getByTestId("gear-supports").locator("button")).toHaveText([
        "Alpha Support",
        "Beta Support",
        "Gamma Support",
      ]);
    });

    test("when the engine cannot say, the old rule stays and the line goes", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("20");
      await expect(page.getByTestId("newbuild-checking")).toHaveCount(0);
      await expect(skill(page, "Dash Strike")).toBeEnabled();
      await expect(skill(page, "Test Minion")).toHaveCount(0);
    });
  });
}

const CURSE = { id: "CurseVuln", name: "Vulnerability", role: "curse", gemLevel: 5, spirit: 0, gain: 0.18 };
const BUFF = { id: "BuffHerald", name: "Herald of Ash", role: "buff", gemLevel: 5, spirit: 60, gain: 0.07 };

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 360, height: 800, touch: true },
]) {
  test.describe(`helper skills, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    // the page is open and the fake set up
    const makeBuild = async (page: Page) => {
      await openDialog(page);
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    };
    const fake = (page: Page) => page.evaluate(() => (window as unknown as { __fake: FakeHook }).__fake);
    const noSidewaysScroll = async (page: Page) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await page.getByTestId("gear-note").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
        true,
      );
    };

    test("the box is on by default, the line names the skills, a tap leaves one out and a tap takes it back", async ({
      page,
    }) => {
      await open(page);
      await setFake(page, { companions: [CURSE, BUFF] });
      await openDialog(page);
      const box = page.getByTestId("newbuild-helpers");
      await expect(box).toBeChecked();
      await expect(page.getByText("Add helper skills (curses, marks, buffs)")).toBeVisible();
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      expect((await fake(page)).requests[0]).toMatchObject({ skill: "SkillZetaBolt", companions: true });

      const toggle = page.getByTestId("helpers-toggle");
      await expect(toggle).toHaveText("Helper skills: Vulnerability and Herald of AshChange");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByTestId("gear-helpers")).toHaveCount(0);
      expect((await toggle.boundingBox())?.height ?? 999).toBeLessThan(48);
      await noSidewaysScroll(page);
      await shot(page, `helpers-closed-${size.name}.png`);

      await openSheet(page);

      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByTestId("gear-helpers").locator("button")).toHaveText([
        "Vulnerability · Curse · +18.0 %",
        "Herald of Ash · Buff · +7.0 % · Spirit 60",
      ]);
      await expect(page.getByTestId("gear-helpers")).toContainText(
        "Picked by calculated damage, within the curse, mark and Spirit limits.",
      );
      await expect(page.getByTestId("helpers-left-out")).toHaveCount(0);
      await noSidewaysScroll(page);
      await shot(page, `helpers-open-${size.name}.png`);

      await page.getByTestId("helper-CurseVuln").click();
      await expect(toggle).toContainText("Helper skills: Herald of Ash");
      await expect(toggle).toContainText("1 left out");
      await expect(page.getByTestId("helper-CurseVuln")).toHaveCount(0);
      await expect(page.getByTestId("helper-back-CurseVuln")).toHaveText("Vulnerability");
      expect((await fake(page)).companionExcludes).toEqual([["CurseVuln"]]);
      // the gems did not change, and the tree stays
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");

      // a reload keeps the list and the left-out skill
      await page.reload();
      await ready(page);
      await setFake(page, { companions: [CURSE, BUFF] });
      await expect(page.getByTestId("helpers-toggle")).toContainText("Helper skills: Herald of Ash");
      await expect(page.getByTestId("helpers-toggle")).toContainText("1 left out");
      await openSheet(page);
      await page.getByTestId("helpers-toggle").click();
      await page.getByTestId("helper-back-CurseVuln").click();
      await expect(page.getByTestId("helpers-toggle")).toContainText("Vulnerability and Herald of Ash");
      await expect(page.getByTestId("helpers-left-out")).toHaveCount(0);
      expect((await fake(page)).companionExcludes.at(-1)).toEqual([]);
    });

    test("a build made without the box shows no line, and an engine without answer shows none either", async ({
      page,
    }) => {
      await open(page);
      await setFake(page, { companions: [CURSE] });
      await openDialog(page);
      await page.getByTestId("newbuild-helpers").uncheck();
      await page.getByTestId("newbuild-level").fill("34");
      await skill(page, "Zeta Bolt").click();
      await page.getByTestId("newbuild-create").click();
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
      expect(JSON.stringify((await fake(page)).requests[0])).not.toContain("companions");
      await expect(page.getByTestId("helper-skills")).toHaveCount(0);
      // the box is on again the next time the dialog opens
      await openDialog(page);
      await expect(page.getByTestId("newbuild-helpers")).toBeChecked();
    });

    test("none chosen: the line says none and why the best candidate was rejected", async ({ page }) => {
      await open(page);
      await setFake(page, {
        companions: [],
        rejected: [
          { id: "BuffHerald", name: "Herald of Ash", role: "buff", gain: 0.2, reason: "spirit" },
          { id: "CurseVuln", name: "Vulnerability", role: "curse", gain: 0.1, reason: "limit" },
        ],
      });
      await makeBuild(page);
      await expect(page.getByTestId("helpers-toggle")).toContainText(
        "Helper skills: none · Herald of Ash: not enough Spirit",
      );
      await openSheet(page);
      await page.getByTestId("helpers-toggle").click();
      await expect(page.getByTestId("gear-helpers").locator("button")).toHaveCount(0);
      await noSidewaysScroll(page);
    });

    test("an engine error is told and the list stays", async ({ page }) => {
      await open(page);
      await setFake(page, { companions: [CURSE, BUFF] });
      await makeBuild(page);
      await openSheet(page);
      await page.getByTestId("helpers-toggle").click();
      await page.evaluate(() => {
        (window as unknown as { __fake: FakeHook }).__fake.gearTierError = "The helper skills are missing";
      });
      await page.getByTestId("helper-CurseVuln").click();
      await expect(page.getByTestId("helpers-error")).toHaveText("The helper skills are missing");
      await expect(page.getByTestId("helper-CurseVuln")).toBeVisible();
      await expect(page.getByTestId("helpers-left-out")).toHaveCount(0);
    });
  });
}

// The sentence of a skill fact shows in the row of the skill, before it is chosen. The sentence is read from the stored fact file.
const FACTS = JSON.parse(
  readFileSync(new URL("../src/rules/skill-facts/0.5.5.json", import.meta.url), "utf8"),
) as {
  treeVersion: string;
  facts: { skill: string; statement: string }[];
};
const FACT = FACTS.facts[0] ?? { skill: "", statement: "" };

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
  { name: "small phone 360", width: 360, height: 700, touch: true },
]) {
  test.describe(`skill fact line, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("a skill with a fact shows its sentence, a skill without one shows none", async ({ page }) => {
      await open(page);
      await setFake(page, { rulesTree: FACTS.treeVersion, extraSkills: [FACT.skill] });
      await openDialog(page);
      const row = skill(page, FACT.skill);
      await expect(row.getByTestId("newbuild-skill-fact")).toHaveText(FACT.statement);
      await expect(skill(page, "Alpha Slash").getByTestId("newbuild-skill-fact")).toHaveCount(0);
      // the sentence wraps inside the row: nothing sticks out sideways
      const box = await row.boundingBox();
      const fact = await row.getByTestId("newbuild-skill-fact").boundingBox();
      expect(box && fact && fact.x + fact.width <= box.x + box.width + 1).toBe(true);
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(wide).toBe(false);
    });

    test("another game version's facts, or none, show no sentence", async ({ page }) => {
      await open(page);
      await setFake(page, { rulesTree: "0_0", extraSkills: [FACT.skill] });
      await openDialog(page);
      await expect(skill(page, FACT.skill)).toBeVisible();
      await expect(page.getByTestId("newbuild-skill-fact")).toHaveCount(0);
    });
  });
}

test.describe("first screen, sizes and tap targets on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  /** Text nodes under 12 px, and the listed controls (visible ones) under 44 px high. */
  const measure = (page: Page, controls: string[]) =>
    page.evaluate((selectors) => {
      const small: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = (n.textContent ?? "").trim();
        const el = n.parentElement;
        if (!text || !el || el.closest("script,style,canvas")) continue;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
        const size = Number.parseFloat(getComputedStyle(el).fontSize);
        if (size < 11.99) small.push(`${size}px ${el.className || el.tagName}: ${text.slice(0, 30)}`);
      }
      const low: string[] = [];
      for (const s of selectors)
        for (const el of document.querySelectorAll(s)) {
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          if (box.height < 43.99)
            low.push(
              `${s}: ${box.height}px ${el.getAttribute("data-testid") ?? el.getAttribute("type") ?? el.className}`,
            );
        }
      return { small, low, scrolls: document.documentElement.scrollWidth > window.innerWidth };
    }, controls);

  test("New build is the primary button and the hint points at it", async ({ page }) => {
    await open(page);
    await shot(page, "ux1-start-360.png");
    const make = page.getByTestId("newbuild-open");
    const load = page.getByTestId("import-open");
    await expect(page.getByTestId("stats-idle")).toHaveText(
      "Start here: New build picks a class and makes its build.",
    );
    await expect(make).not.toHaveClass(/secondary/);
    await expect(load).toHaveClass(/secondary/);
    // the class box starts on a class New build offers
    const shown = await page
      .getByTestId("class-select")
      .evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.text);
    await openDialog(page);
    const offered = await page.getByTestId("newbuild-class").locator("option").allTextContents();
    expect(offered[0]).toBe(shown);
    await page.getByTestId("newbuild-cancel").click();
    const hint = await page.getByTestId("stats-idle").boundingBox();
    expect((hint?.x ?? 0) + (hint?.width ?? 999)).toBeLessThanOrEqual(360);
    const text = await page
      .getByTestId("stats-idle")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height < 60);
    expect(text).toBe(true);
    const m = await measure(page, ["button", "select", "footer .link"]);
    expect(m.small).toEqual([]);
    expect(m.low).toEqual([]);
    expect(m.scrolls).toBe(false);
  });

  test("the dialog says why Create build is off; the build screen has a Guide button; sizes hold", async ({
    page,
  }) => {
    await open(page);
    await setFake(page, {
      supports: [{ id: "SupportAlpha", name: "Alpha Support", tier: 1 }],
      companions: [CURSE, BUFF],
    });
    await openDialog(page);
    await expect(page.getByTestId("newbuild-create")).toBeDisabled();
    await expect(page.getByTestId("newbuild-create-why")).toHaveText("Choose a skill first");
    const dialog = await measure(page, [
      "dialog button",
      "dialog select",
      "dialog input[type=search]",
      "dialog input[type=number]",
      ".newbuild-helpers",
    ]);
    expect(dialog.small).toEqual([]);
    expect(dialog.low).toEqual([]);
    await page.getByTestId("newbuild-level").fill("34");
    await skill(page, "Zeta Bolt").click();
    await expect(page.getByTestId("newbuild-create-why")).toHaveCount(0);
    await page.getByTestId("newbuild-create").click();
    await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("gear-note")).toBeVisible();
    await shot(page, "ux1-build-360.png");
    const guide = page.getByTestId("guide-open");
    await expect(guide).toBeVisible();
    await expect(guide).toHaveText("Guide");
    const optimise = await page.getByTestId("optimise-open").boundingBox();
    const g = await guide.boundingBox();
    // both in the next-action card, inside the screen, one above the other
    expect((g?.x ?? 999) + (g?.width ?? 999)).toBeLessThanOrEqual(360);
    expect(Math.abs((g?.x ?? 0) - (optimise?.x ?? 99))).toBeLessThanOrEqual(2);
    await openSheet(page);
    await page.getByTestId("supports-toggle").scrollIntoViewIfNeeded();
    const m = await measure(page, [
      "button",
      "select",
      "[data-testid=supports-toggle]",
      "[data-testid=helpers-toggle]",
      ".gear-tier-option",
      "footer .link",
    ]);
    expect(m.small).toEqual([]);
    expect(m.low).toEqual([]);
    expect(m.scrolls).toBe(false);
  });

  test("the More sheet names the level the build's level", async ({ page }) => {
    await open(page);
    await page.getByTestId("more-toggle").tap();
    await expect(page.getByTestId("more-sheet").locator("label.level span")).toHaveText("Build level");
    await page.getByTestId("about-open").tap();
    await expect(page.getByTestId("about")).toBeVisible();
    const m = await measure(page, ["[data-testid=about] a", "[data-testid=about] button"]);
    expect(m.small).toEqual([]);
    expect(m.low).toEqual([]);
    expect(m.scrolls).toBe(false);
  });
});

test.describe("the two paths of New build on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("the dialog opens with both paths in view; each shows its part; Back returns", async ({ page }) => {
    await open(page);
    await page.getByTestId("newbuild-open").tap();
    await expect(page.getByTestId("newbuild-dialog")).toBeVisible();
    const best = page.getByTestId("newbuild-best");
    const skillPath = page.getByTestId("newbuild-path-skill");
    await expect(best).toBeVisible();
    await expect(skillPath).toBeVisible();
    // the class stays above both; the skill form is not there yet
    await expect(page.getByTestId("newbuild-class")).toBeVisible();
    await expect(page.getByTestId("newbuild-skill-list")).toHaveCount(0);
    await expect(page.getByTestId("newbuild-create")).toHaveCount(0);
    const klass = await page
      .getByTestId("newbuild-class")
      .evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.text);
    await expect(best).toContainText(`Best build for ${klass}`);
    await expect(best).not.toHaveClass(/secondary/);
    await expect(skillPath).toHaveClass(/secondary/);
    for (const b of [best, skillPath]) {
      const box = await b.boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(780);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 360).toBe(true);
    }
    await shot(page, "np-paths-360.png");
    await skillPath.tap();
    await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
    await expect(page.getByTestId("newbuild-level")).toBeVisible();
    await expect(page.getByTestId("newbuild-create")).toBeVisible();
    await expect(page.getByTestId("newbuild-paths")).toHaveCount(0);
    await shot(page, "np-skill-360.png");
    await page.getByTestId("newbuild-path-back").tap();
    await expect(page.getByTestId("newbuild-paths")).toBeVisible();
    await expect(page.getByTestId("newbuild-skill-list")).toHaveCount(0);
  });
});
