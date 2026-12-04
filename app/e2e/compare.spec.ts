import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { action, fixtureTree, importAny, openMore, plainEngine, ready, serveFixture } from "./support";

// "Compare with a guide" with the scripted engine of the fixed specs: `compareGuide` answers with invented values, so this
// proves the button, the dialog, the table, the sentences and the refusals, and that the session and the interface write
// nothing (the pool test and the engine test hold that the build on screen stays). Screenshots go to E2E_OUT when it is set;
// nothing here depends on it.
const out = process.env.E2E_OUT;

const codeOf = (xml: string): string =>
  deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

const GUIDE_XML = `<PathOfBuilding2><Build level="92"/><Tree activeSpec="2"><Spec title="Early" treeVersion="0_0"/><Spec title="Final" treeVersion="0_0"/></Tree></PathOfBuilding2>`;
const GUIDE = codeOf(GUIDE_XML);

/** The engine of `plainEngine` plus the rules and `compareGuide`: it answers the guide's invented numbers. */
async function open(page: Page): Promise<void> {
  await plainEngine(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const original = w.__plannerEngine as (cb: (p: unknown) => void) => Promise<Record<string, unknown>>;
    w.__compared = [] as string[];
    w.__plannerEngine = async (cb: (p: unknown) => void) => {
      const pool = await original(cb);
      pool.rules = async () => JSON.stringify({ gameVersion: { latestTreeVersion: "0_0" } });
      pool.compareGuide = async (xml: string) => {
        (w.__compared as string[]).push(xml);
        if (xml.includes('level="13"'))
          throw new Error(
            "Path of Building 2 gave no result for this build. The build asks for tree version 0_0, Path of Building 2 knows 0_0.",
          );
        const stats = {
          TotalDPS: 4100,
          CombinedDPS: 0,
          AverageDamage: 0,
          Life: 5000,
          Mana: 800,
          EnergyShield: 0,
          Spirit: 100,
          TotalEHP: 99000,
          Armour: 0,
          Evasion: 0,
          FireResist: 75,
          ColdResist: 75,
          LightningResist: 75,
          ChaosResist: -30,
          Str: 0,
          Dex: 0,
          Int: 0,
          Ward: 0,
          ReqStr: 0,
          ReqDex: 0,
          ReqInt: 0,
          SpiritUnreserved: 100,
          DamageKind: "per minion",
          MinionLimit: 6,
        };
        return {
          className: "Guide Class",
          ascendancyName: "Guide Path",
          level: 92,
          nodes: [],
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [
            { index: 1, label: "Main 6L - swap after act 3", enabled: true, skills: ["Test Bolt", "Other"] },
          ],
          mainSkillGroup: 1,
          stats,
          points: { extra: 0, freeNodes: [] },
        };
      };
      return pool;
    };
  });
  await serveFixture(page, { tree: fixtureTree() });
  await page.goto("/");
  await ready(page);
  await importAny(page);
}

/** Every value the library holds, by key: what a comparison must leave as it is. */
function libraryDump(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, string>>((resolve, reject) => {
        const request = indexedDB.open("poe2planner-app");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const found: Record<string, string> = {};
          const cursor = request.result.transaction("kv", "readonly").objectStore("kv").openCursor();
          cursor.onsuccess = () => {
            const at = cursor.result;
            if (!at) return resolve(found);
            if (String(at.key).startsWith("library:")) found[String(at.key)] = JSON.stringify(at.value);
            at.continue();
          };
          cursor.onerror = () => reject(cursor.error);
        };
      }),
  );
}

async function openDialog(page: Page): Promise<void> {
  await (await action(page, "compare-open")).click();
  await expect(page.getByTestId("compare-dialog")).toBeVisible();
}

async function compare(page: Page, text: string): Promise<void> {
  await page.getByTestId("compare-text").fill(text);
  await page.getByTestId("compare-run").click();
}

const refusal = (page: Page) => page.getByTestId("compare-refused");

test.describe("Compare with a guide on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("sits after Check an item, explains itself, and refuses what it cannot calculate with a sentence", async ({
    page,
  }) => {
    await open(page);
    const buttons = await page
      .locator('[data-testid="item-check-open"], [data-testid="compare-open"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(buttons).toEqual(["item-check-open", "compare-open"]);
    await expect(page.getByTestId("compare-open")).toBeEnabled();
    await expect(page.getByTestId("compare-open")).toHaveText("Compare with a guide");
    await openDialog(page);
    const dialog = page.getByTestId("compare-dialog");
    await expect(dialog.getByRole("heading", { name: "Compare with a guide" })).toBeVisible();
    await expect(dialog).toContainText(
      "Paste the Path of Building 2 code of a guide's build. The planner calculates it with the same engine and puts it next to your build. Your build stays as it is.",
    );
    await expect(page.getByTestId("compare-text")).toHaveAttribute(
      "placeholder",
      "Paste the code here (Ctrl+V)",
    );
    await expect(dialog.getByText("Guide's code")).toBeVisible();

    await page.getByTestId("compare-run").click();
    await expect(refusal(page)).toHaveText("Paste the code of a guide's build first.");
    await compare(page, "https://pobb.in/abcdef");
    await expect(refusal(page)).toHaveText(
      "This is a link. Open it, copy the build's code there and paste the code here.",
    );
    await compare(page, "this is not a code!");
    await expect(refusal(page)).toContainText("not part of Base64");
    await compare(page, codeOf("<PathOfBuilding><Build/></PathOfBuilding>"));
    await expect(refusal(page)).toHaveText(
      "This is a Path of Building code for Path of Exile 1. Paste a Path of Building 2 code.",
    );
    await compare(page, codeOf("<Other/>"));
    await expect(refusal(page)).toHaveText("This code does not hold a Path of Building 2 build.");
    await compare(
      page,
      codeOf(`<PathOfBuilding2><Tree activeSpec="1"><Spec treeVersion="0_4"/></Tree></PathOfBuilding2>`),
    );
    await expect(refusal(page)).toHaveText(
      "This guide's code has a passive tree for version 0_4; the planner calculates version 0_0 only, so it cannot compare it.",
    );
    await compare(page, "A".repeat(200_001));
    await expect(refusal(page)).toHaveText(
      "This code is longer than any build code. Check that only the code was copied.",
    );
    // the engine's own sentence comes through unchanged
    await compare(
      page,
      codeOf(
        `<PathOfBuilding2><Build level="13"/><Tree activeSpec="1"><Spec treeVersion="0_0"/></Tree></PathOfBuilding2>`,
      ),
    );
    await expect(refusal(page)).toHaveText(
      "Path of Building 2 gave no result for this build. The build asks for tree version 0_0, Path of Building 2 knows 0_0.",
    );
    await expect(page.getByTestId("compare-result")).toHaveCount(0);
    // nothing of the refused codes reached the engine except the one it answered
    expect(await page.evaluate(() => (window as unknown as { __compared: string[] }).__compared.length)).toBe(
      1,
    );
  });

  test("puts the guide next to the build, says what is not like for like, and leaves the build and the library alone", async ({
    page,
  }) => {
    await open(page);
    const header = await page.getByTestId("stats-bar").textContent();
    const library = await libraryDump(page);
    expect(Object.keys(library).length).toBeGreaterThan(0);
    await openDialog(page);
    await compare(page, `  ${GUIDE}\n`);
    const table = page.getByTestId("compare-table");
    await expect(table).toBeVisible();
    await expect(refusal(page)).toHaveText("");
    await expect(table.getByRole("columnheader", { name: "Your build" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "Guide", exact: true })).toBeVisible();
    const labels = await table.locator("tbody th").allTextContents();
    expect(labels).toEqual([
      "Class",
      "Ascendancy",
      "Main skill",
      "Level",
      "Damage",
      "Effective hit points",
      "Life",
      "Energy Shield",
      "Fire resistance",
      "Cold resistance",
      "Lightning resistance",
      "Chaos resistance",
    ]);
    const guide = (key: string) => page.getByTestId(`compare-guide-${key}`);
    const mine = (key: string) => page.getByTestId(`compare-mine-${key}`);
    await expect(guide("class")).toHaveText("Guide Class");
    await expect(guide("ascendancy")).toHaveText("Guide Path");
    await expect(mine("ascendancy")).toHaveText("None");
    // the name of the active skill, never the author's label
    await expect(guide("skill")).toHaveText("Test Bolt, Other");
    await expect(guide("level")).toHaveText("92");
    await expect(mine("level")).toHaveText("60");
    await expect(guide("damage")).toHaveText("4,100 (per minion, up to 6)");
    await expect(guide("ehp")).toHaveText("99,000");
    await expect(guide("life")).toHaveText("5,000");
    await expect(mine("life")).toHaveText("4,321");
    await expect(guide("chaos")).toHaveText("-30%");
    await expect(mine("fire")).toHaveText("75%");
    await expect(page.getByTestId("compare-like")).toHaveText(
      `These two builds differ in ways that change the numbers: the guide's build is level 92, yours is level 60; the guide's code holds 2 passive trees and the planner calculated the one it has selected ("Final").`,
    );
    await expect(page.getByTestId("compare-footer")).toHaveText(
      "Each build is calculated with its own Path of Building 2 settings, such as charges and what the enemy is assumed to be. The guide's author chose the guide's settings, so its numbers can be higher than what you would see in play. Nothing of the guide is kept: close this and it is gone.",
    );
    if (out) await page.screenshot({ path: `${out}/compare-1280.png` });
    expect(await page.evaluate(() => (window as unknown as { __compared: string[] }).__compared)).toEqual([
      GUIDE_XML,
    ]);

    // closing forgets the guide
    await page.getByTestId("compare-close").click();
    await expect(page.getByTestId("compare-dialog")).toBeHidden();
    await openDialog(page);
    await expect(page.getByTestId("compare-text")).toHaveValue("");
    await expect(page.getByTestId("compare-result")).toHaveCount(0);
    await expect(refusal(page)).toHaveText("");
    await page.getByTestId("compare-close").click();
    await expect(page.getByTestId("compare-dialog")).toBeHidden();

    // the build on screen and the library are as they were
    expect(await page.getByTestId("stats-bar").textContent()).toBe(header);
    expect(await libraryDump(page)).toEqual(library);
    // no notice with an Undo, and the build's history has nothing new
    await expect(page.getByTestId("assistant-notice")).toHaveCount(0);
  });
});

test.describe("Compare with a guide on a 390 px phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the button is in the More sheet, the table fits without sideways scroll, no text under 12 px, no control under 44 px", async ({
    page,
  }) => {
    await open(page);
    await openMore(page);
    const inSheet = await page.getByTestId("compare-open").evaluate((el) => ({
      inside: el.closest('[data-testid="more-sheet"]') !== null,
      height: el.getBoundingClientRect().height,
    }));
    expect(inSheet.inside).toBe(true);
    expect(inSheet.height).toBeGreaterThanOrEqual(44);
    await (await action(page, "compare-open")).click();
    const dialog = page.getByTestId("compare-dialog");
    await expect(dialog).toBeVisible();
    await compare(page, GUIDE);
    await expect(page.getByTestId("compare-table")).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(389);
    const facts = await dialog.evaluate((el) => {
      const small: string[] = [];
      for (const node of el.querySelectorAll("*")) {
        const own = [...node.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? "").trim() !== "");
        if (own && Number.parseFloat(getComputedStyle(node).fontSize) < 12)
          small.push(node.tagName + (node.textContent ?? "").slice(0, 20));
      }
      const text = el.querySelector("textarea") as HTMLTextAreaElement;
      return {
        small,
        buttons: [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height),
        textSize: Number.parseFloat(getComputedStyle(text).fontSize),
        textHeight: text.getBoundingClientRect().height,
        wide: el.scrollWidth > el.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
        tableWide: (() => {
          const t = el.querySelector("table") as HTMLElement;
          return t.scrollWidth > t.clientWidth;
        })(),
      };
    });
    expect(facts.small).toEqual([]);
    expect(facts.textSize).toBeGreaterThanOrEqual(12);
    expect(Math.min(...facts.buttons)).toBeGreaterThanOrEqual(44);
    expect(facts.wide).toBe(false);
    expect(facts.tableWide).toBe(false);
    // a long code does not spread the field
    await page.getByTestId("compare-text").fill("A".repeat(50_000));
    const after = await page.getByTestId("compare-text").evaluate((e) => e.getBoundingClientRect().height);
    expect(after).toBe(facts.textHeight);
    await page.getByTestId("compare-text").fill(GUIDE);
    if (out) await page.screenshot({ path: `${out}/compare-390.png` });
  });
});
