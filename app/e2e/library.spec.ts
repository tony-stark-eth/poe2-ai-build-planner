import { expect, type Page, test } from "@playwright/test";
import { buildKey } from "../src/data/tree-version";
import {
  allocatedIds,
  ENGINE_VERSION,
  libraryBuild,
  N,
  nodePoint,
  plainEngine,
  ready,
  serveFixture,
} from "./support";

async function clickNode(page: Page, id: number) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

async function open(page: Page) {
  await plainEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

/** Puts values into the app's store through the page. */
function seed(page: Page, puts: Record<string, unknown>, dropPrefix: string): Promise<void> {
  return page.evaluate(
    ({ puts, dropPrefix }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("poe2planner-app");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readwrite");
          const store = tx.objectStore("kv");
          const keys = store.getAllKeys();
          keys.onsuccess = () => {
            for (const k of keys.result) if (String(k).startsWith(dropPrefix)) store.delete(k);
            for (const [k, v] of Object.entries(puts)) store.put(v, k);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    { puts, dropPrefix },
  );
}

test("a store as today's app leaves it (no index) is taken over, and the build is still there after a reload", async ({
  page,
}) => {
  await open(page);
  await clickNode(page, N.A1);
  await expect.poll(async () => (await libraryBuild(page)).tree).toMatchObject({ nodes: [N.A1] });
  const { tree } = await libraryBuild(page);
  // Rewind the store to the old layout: the tree under the old key of the version on screen, no library at all.
  await seed(page, { [buildKey(ENGINE_VERSION)]: tree }, "library:");
  expect((await libraryBuild(page)).id).toBeNull();
  await page.reload();
  await ready(page);
  expect(await allocatedIds(page)).toEqual([N.A1]);
  await expect.poll(async () => (await libraryBuild(page)).id).toBe("b1");
  expect((await libraryBuild(page)).tree).toEqual(tree);
  await page.reload();
  await ready(page);
  expect(await allocatedIds(page)).toEqual([N.A1]);
});
