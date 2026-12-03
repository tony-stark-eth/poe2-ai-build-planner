import { expect, type Page, test } from "@playwright/test";
import { action, fixtureTree, importAny, plainEngine, ready, serveFixture } from "./support";

// "Check an item" with the scripted engine of the fixed specs: `checkItem` answers with invented names, so this proves the button,
// the dialog, the card and the refusals, not the numbers (the engine test `item-check.test.mjs` does). Screenshots of the card go
// to E2E_OUT when it is set.
const out = process.env.E2E_OUT;

/** The engine of `plainEngine` plus `checkItem`: "REFUSE" is refused with a sentence, anything else answers two ring blocks. */
async function open(page: Page): Promise<void> {
  await plainEngine(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const original = w.__plannerEngine as (cb: (p: unknown) => void) => Promise<Record<string, unknown>>;
    const stats = (dps: number, ehp: number) => ({
      TotalDPS: dps,
      CombinedDPS: 0,
      TotalEHP: ehp,
      Life: 4321,
    });
    const block = (slot: string, replaces: { name: string; assumed: boolean } | null, dps: number) => ({
      slot,
      replaces,
      before: stats(12345, 123456),
      after: stats(dps, 123456),
      resistancesBefore: [{ element: "Fire", total: 75, cap: 75 }],
      resistancesAfter: [{ element: "Fire", total: 52, cap: 75 }],
      levelRequirement: 52,
      characterLevel: 40,
      unmetAttributes: [{ attribute: "str", required: 50, have: 30 }],
      notCalculated: ["Tester's whimsy grants nothing at all", "Tester's oddity"],
      grantsSkill: "Test Bolt",
      twoHandedOffhand: false,
    });
    w.__plannerEngine = async (cb: (p: unknown) => void) => {
      const pool = await original(cb);
      pool.checkItem = async (text: string) => {
        if (text.includes("REFUSE")) throw new Error("Flasks, charms and jewels cannot be checked yet.");
        return {
          status: "ok",
          value: {
            item: { name: "Tester's Find", base: "Test Ring", rarity: "RARE" },
            ownItems: false,
            slots: [
              block("Ring 1", { name: "Gear Ring 1", assumed: true }, 13210),
              block("Ring 2", null, 12000),
            ],
          },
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

async function check(page: Page, text: string): Promise<void> {
  await (await action(page, "item-check-open")).click();
  await expect(page.getByTestId("item-check-dialog")).toBeVisible();
  await page.getByTestId("item-check-text").fill(text);
  await page.getByTestId("item-check-run").click();
}

test.describe("Check an item on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("opens from the action row, shows the card with verdict, numbers and foot, and refuses with the engine's sentence", async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByTestId("item-check-open")).toBeEnabled();
    await (await action(page, "item-check-open")).click();
    const dialog = page.getByTestId("item-check-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Check an item" })).toBeVisible();
    await expect(dialog).toContainText(
      "In the game, hover over an item and press Ctrl+C. Then paste it here.",
    );
    await expect(page.getByTestId("item-check-text")).toHaveAttribute(
      "placeholder",
      "Paste the item here (Ctrl+V)",
    );
    // nothing pasted yet
    await page.getByTestId("item-check-run").click();
    await expect(page.getByTestId("item-check-refused")).toHaveText("Paste the text of an item first.");
    await page.getByTestId("item-check-text").fill("some item text");
    await page.getByTestId("item-check-run").click();
    const card = page.getByTestId("item-check-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("item-check-refused")).toHaveText("");
    await expect(page.getByTestId("item-check-name")).toHaveText("Tester's Find");
    await expect(card.getByTestId("item-check-block-Ring 1")).toContainText(
      "In Ring 1, instead of the assumed ring",
    );
    await expect(card.getByTestId("item-check-block-Ring 2")).toContainText("In Ring 2 (empty now)");
    await expect(card.getByTestId("item-check-block-Ring 1")).toContainText(
      "Damage: 12,345 → 13,210 (+7.0 %)",
    );
    await expect(card.getByTestId("item-check-block-Ring 1")).toContainText(
      "Fire resistance: 75 % → 52 % (cap 75 %)",
    );
    await expect(card.getByTestId("item-check-block-Ring 1")).toContainText(
      "Needs level 52. The build is level 40.",
    );
    await expect(card.getByTestId("item-check-block-Ring 1")).toContainText("Needs 20 more Strength.");
    await expect(card.getByTestId("item-check-block-Ring 1").getByTestId("item-check-verdict")).toHaveText(
      "Would help, but your character lacks the attributes.",
    );
    await expect(card).toContainText("It grants the skill Test Bolt.");
    await expect(card).toContainText("Path of Building does not calculate 2 lines of this item");
    await expect(card).toContainText("Compared with the items this build wears.");
    await expect(card).toContainText("This check changes nothing in your build.");
    if (out) await page.screenshot({ path: `${out}/itemcheck-card-1280.png` });
    // a refusal replaces the card
    await page.getByTestId("item-check-text").fill("REFUSE");
    await page.getByTestId("item-check-run").click();
    await expect(page.getByTestId("item-check-refused")).toHaveText(
      "Flasks, charms and jewels cannot be checked yet.",
    );
    await expect(card).toHaveCount(0);
    await page.getByTestId("item-check-close").click();
    await expect(dialog).toBeHidden();
  });
});

test.describe("Check an item on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("the button is in the More sheet, the dialog fills the screen, no text under 12 px, no control under 44 px, no sideways scroll", async ({
    page,
  }) => {
    await open(page);
    await check(page, "some item text");
    const dialog = page.getByTestId("item-check-dialog");
    await expect(page.getByTestId("item-check-card")).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(359);
    const facts = await dialog.evaluate((el) => {
      const small: string[] = [];
      for (const node of el.querySelectorAll("*")) {
        const own = [...node.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? "").trim() !== "");
        if (own && Number.parseFloat(getComputedStyle(node).fontSize) < 12)
          small.push(node.tagName + (node.textContent ?? "").slice(0, 20));
      }
      const buttons = [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height);
      return {
        small,
        buttons,
        text: Number.parseFloat(getComputedStyle(el.querySelector("textarea") as Element).fontSize),
        wide: el.scrollWidth > el.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(facts.small).toEqual([]);
    expect(facts.text).toBeGreaterThanOrEqual(12);
    expect(Math.min(...facts.buttons)).toBeGreaterThanOrEqual(44);
    expect(facts.wide).toBe(false);
  });
});

test.describe("Check an item on a 390 px phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("shows the card", async ({ page }) => {
    await open(page);
    await check(page, "some item text");
    await expect(page.getByTestId("item-check-card")).toBeVisible();
    if (out) await page.screenshot({ path: `${out}/itemcheck-card-390.png` });
  });
});
