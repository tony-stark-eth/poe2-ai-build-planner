import { expect, type Page, test } from "@playwright/test";
import { fixtureTree, N, ready, serveFixture } from "./support";

test.use({ viewport: { width: 1200, height: 800 } });

/** The fixture with an attribute node in place of "Left One", for a class that is strongest in intelligence. */
function treeWithAttributeNode(): string {
  const tree = JSON.parse(fixtureTree()) as {
    classes: { base_str?: number; base_dex?: number; base_int?: number }[];
    nodes: Record<string, { isGenericAttribute?: boolean; stats?: string[] }>;
  };
  const first = tree.classes[0];
  if (first) Object.assign(first, { base_str: 5, base_dex: 8, base_int: 20 });
  const node = tree.nodes[String(N.A1)];
  if (node) Object.assign(node, { isGenericAttribute: true, stats: ["+5 to any [Attributes|Attribute]"] });
  return JSON.stringify(tree);
}

async function open(page: Page) {
  await serveFixture(page, { tree: treeWithAttributeNode() });
  await page.goto("/");
  await ready(page);
}

async function showLeftOne(page: Page) {
  await page.getByTestId("search-input").fill("left one");
  await page.getByTestId("search-input").press("Enter");
}

test("an attribute node starts with the class's highest attribute and the choice can be changed", async ({
  page,
}) => {
  await open(page);
  await showLeftOne(page);
  await expect(page.getByTestId("node-attribute")).toHaveText(
    "Will give Intelligence (change it once allocated)",
  );
  await expect(page.getByTestId("attribute-strength")).toBeHidden();

  await page.getByTestId("selection-apply").click();
  await expect(page.getByTestId("node-attribute")).toHaveText("Gives Intelligence");
  await expect(page.getByTestId("attribute-intelligence")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("attribute-strength")).toHaveAttribute("aria-pressed", "false");

  await page.getByTestId("attribute-dexterity").click();
  await expect(page.getByTestId("node-attribute")).toHaveText("Gives Dexterity");
  await expect(page.getByTestId("attribute-dexterity")).toHaveAttribute("aria-pressed", "true");

  // One undo step takes the choice back; the node stays allocated.
  await page.getByTestId("undo").click();
  await expect(page.getByTestId("attribute-intelligence")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("redo").click();
  await expect(page.getByTestId("attribute-dexterity")).toHaveAttribute("aria-pressed", "true");

  // The choice survives a reload.
  await page.waitForTimeout(400);
  await page.reload();
  await ready(page);
  await showLeftOne(page);
  await expect(page.getByTestId("attribute-dexterity")).toHaveAttribute("aria-pressed", "true");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("the attribute buttons are touch-sized", async ({ page }) => {
    await open(page);
    await page.getByTestId("search-toggle").tap();
    await showLeftOne(page);
    await page.getByTestId("selection-apply").tap();
    for (const id of ["strength", "dexterity", "intelligence"]) {
      const box = await page.getByTestId(`attribute-${id}`).boundingBox();
      expect(box?.height, id).toBeGreaterThanOrEqual(43.5);
      expect(box?.width, id).toBeGreaterThanOrEqual(43.5);
    }
    await page.getByTestId("attribute-strength").tap();
    await expect(page.getByTestId("node-attribute")).toHaveText("Gives Strength");
  });
});
