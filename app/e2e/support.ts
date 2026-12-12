import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page } from "@playwright/test";
import { TREE_SOURCES } from "../src/data/sources";
import { engineKnowsTree, type ManifestPaths } from "../src/data/tree-version";

// Everything here is invented: no game data and no game art enter the repository.

export const DATA_URL = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/**/data.json";
export const ATLAS_URL = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/**/assets/**";
/** Best builds calculated in advance (GitHub Pages). Fixed specs answer 404 so that no test depends on the network. */
export const PUBLISHED_URL = "https://tony-stark-eth.github.io/poe2-ai-build-planner/best/**";
/** The price file (GitHub Pages); fixed specs answer 404 too. */
export const PRICES_URL = "https://tony-stark-eth.github.io/poe2-ai-build-planner/prices/uniques.json";
const cors = { "access-control-allow-origin": "*" };

const MANIFEST = JSON.parse(
  readFileSync(new URL("../src/engine/pob-manifest.json", import.meta.url), "utf8"),
) as ManifestPaths;
const FIRST_KNOWN = TREE_SOURCES.findIndex((s) => engineKnowsTree(s, MANIFEST));
/**
 * The tree sources the specs run on: from the newest one the pinned PoB2 knows. When GGG's export for a new game version is
 * in `sources.ts` before PoB2 knows its tree (launch day), the app starts in tree mode, which has specs of its own
 * (treemode.spec.ts); every other spec runs on the version with numbers, as the player gets it with "Use ... with numbers".
 */
export const ENGINE_SOURCES = FIRST_KNOWN < 0 ? TREE_SOURCES : TREE_SOURCES.slice(FIRST_KNOWN);
/** The game version the specs run on (see ENGINE_SOURCES). */
export const ENGINE_VERSION = (ENGINE_SOURCES[0] ?? TREE_SOURCES[0])?.version ?? "";

interface Spec {
  id: number;
  name: string;
  x: number;
  y: number;
  kind?: "notable" | "keystone";
  start?: number[];
  stats?: string[];
}

/**
 *            S (start, class 0)
 *           / \
 *         A1   B1
 *         |     |
 *         A2   B2
 *          \    |
 *           \  B3
 *            \  |
 *             T (notable)     K (keystone) hangs off B3
 *
 * Shortest path to T: A1, A2, T (3 points). The B route costs 4.
 * Class 1 starts at R, far to the right.
 */
export const N = {
  S: 100,
  A1: 101,
  A2: 102,
  B1: 103,
  B2: 104,
  B3: 105,
  T: 106,
  K: 107,
  R: 200,
  R1: 201,
} as const;

const specs: Spec[] = [
  { id: N.S, name: "TESTER", x: 0, y: 0, start: [0] },
  { id: N.A1, name: "Left One", x: -300, y: 300, stats: ["+1 to Widgets"] },
  { id: N.A2, name: "Left Two", x: -300, y: 700, stats: ["+2 to Widgets"] },
  { id: N.B1, name: "Right One", x: 300, y: 300 },
  { id: N.B2, name: "Right Two", x: 300, y: 650 },
  { id: N.B3, name: "Right Three", x: 300, y: 1000 },
  { id: N.T, name: "Target Notable", x: 0, y: 1300, kind: "notable", stats: ["10% more Gizmos"] },
  { id: N.K, name: "Odd Keystone", x: 800, y: 1100, kind: "keystone", stats: ["Gizmos are Odd"] },
  { id: N.R, name: "MOCKER", x: 3000, y: 0, start: [1] },
  { id: N.R1, name: "Mock Node", x: 3000, y: 400 },
];

const links: [number, number][] = [
  [N.S, N.A1],
  [N.A1, N.A2],
  [N.A2, N.T],
  [N.S, N.B1],
  [N.B1, N.B2],
  [N.B2, N.B3],
  [N.B3, N.T],
  [N.B3, N.K],
  [N.R, N.R1],
];

export function fixtureTree(): string {
  const nodes: Record<string, unknown> = {
    root: { group: 0, orbit: 0, orbitIndex: 0, out: [], in: [], edges: [] },
  };
  for (const s of specs) {
    nodes[String(s.id)] = {
      id: `fixture_${s.id}`,
      skill: s.id,
      name: s.name,
      icon: "Art/Fixture/icon.png",
      stats: s.stats ?? [],
      group: 1,
      orbit: 0,
      orbitIndex: 0,
      x: s.x,
      y: s.y,
      out: links.filter(([a]) => a === s.id).map(([, b]) => String(b)),
      in: links.filter(([, b]) => b === s.id).map(([a]) => String(a)),
      edges: [],
      ...(s.kind === "notable" ? { isNotable: true } : {}),
      ...(s.kind === "keystone" ? { isKeystone: true } : {}),
      ...(s.start ? { classStartIndex: s.start } : {}),
    };
  }
  const edges = links.map(([from, to]) =>
    // One arc, centred so that both ends are on the circle.
    from === N.B2 && to === N.B3 ? { from, to, orbit: 2, orbitX: 475, orbitY: 825 } : { from, to },
  );
  return JSON.stringify({
    tree: "Fixture",
    classes: [
      { name: "Tester", base_str: 10, base_dex: 10, base_int: 10, ascendancies: [] },
      { name: "Mocker", base_str: 11, base_dex: 5, base_int: 11, ascendancies: [] },
    ],
    groups: { "1": { x: 0, y: 0, orbits: [0], nodes: specs.map((s) => String(s.id)) } },
    nodes,
    edges,
    jewelSlots: [],
    min_x: -500,
    min_y: -200,
    max_x: 3200,
    max_y: 1500,
  });
}

// ----- invented atlas: a 64x32 PNG with plain coloured squares -----

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** RGBA PNG; `pixel(x, y)` returns [r, g, b, a]. */
export function png(width: number, height: number, pixel: (x: number, y: number) => number[]): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Ring in the left square, disc in the right one. */
const sheet = png(64, 32, (x, y) => {
  const left = x < 32;
  const dx = (left ? x : x - 32) - 15.5;
  const dy = y - 15.5;
  const d = Math.hypot(dx, dy);
  if (left) return d < 16 && d > 11 ? [220, 220, 220, 255] : [0, 0, 0, 0];
  return d < 10 ? [90, 160, 230, 255] : [0, 0, 0, 0];
});

const frameNames = [
  "PSSkillFrame",
  "PSSkillFrameHighlighted",
  "PSSkillFrameActive",
  ...["Notable", "Keystone", "Jewel", "AscendancyFrameNormal", "AscendancyFrameNotable"].flatMap((k) =>
    ["Unallocated", "CanAllocate", "Allocated"].map((s) =>
      k.startsWith("Asc") ? `${k}${s}` : `${k}Frame${s}`,
    ),
  ),
  "AscendancyStartNode",
];

function atlasJson(name: string): string {
  const frames: Record<string, unknown> = {};
  if (name === "frame") {
    for (const f of frameNames) frames[`frame:${f}`] = { frame: { x: 0, y: 0, w: 32, h: 32 } };
  } else {
    for (const p of ["normalActive", "notableActive", "keystoneActive"]) {
      frames[`${p}:Art/Fixture/icon.png`] = { frame: { x: 32, y: 0, w: 32, h: 32 } };
    }
  }
  return JSON.stringify({ frames, meta: { image: `${name}.webp`, scale: "0.5", size: { w: 64, h: 32 } } });
}

/** Serves the fixture tree and the invented atlas (or fails the atlas when `atlas` is false). */
export async function serveFixture(
  page: Page,
  options: { atlas?: boolean; tree?: string } = {},
): Promise<void> {
  const body = options.tree ?? fixtureTree();
  if (ENGINE_SOURCES.length !== TREE_SOURCES.length) {
    // a spec that sets the hook itself (tree mode, tree check) keeps its own list
    await page.addInitScript((list) => {
      const w = window as unknown as Record<string, unknown>;
      if (w.__plannerSources === undefined) w.__plannerSources = list;
    }, ENGINE_SOURCES);
  }
  await page.route(PUBLISHED_URL, (route) => route.fulfill({ status: 404, headers: cors, body: "" }));
  await page.route(PRICES_URL, (route) => route.fulfill({ status: 404, headers: cors, body: "" }));
  await page.route(DATA_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body }),
  );
  await page.route(ATLAS_URL, (route) => {
    if (options.atlas === false) return route.fulfill({ status: 404, headers: cors, body: "" });
    const url = route.request().url();
    const name = url.split("/").pop() ?? "";
    if (name.endsWith(".json")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: atlasJson(name.replace(".json", "")),
      });
    }
    return route.fulfill({ status: 200, contentType: "image/png", headers: cors, body: sheet });
  });
}

/** Waits for the scene and the debug hook. */
export async function ready(page: Page): Promise<void> {
  await expect(page.getByTestId("canvas-host")).toHaveAttribute("data-state", "ready");
  await page.waitForFunction(() => window.__planner !== undefined);
}

/**
 * Where a node is on the screen. The scene follows a resized canvas only at the next frame (a ResizeObserver): right after rows
 * above the tree appeared or went, the node is still reported at its old place, and a click there misses it. So the place is read
 * until two readings a frame apart agree.
 */
export async function nodePoint(page: Page, id: number): Promise<{ x: number; y: number }> {
  const settled = () =>
    page.evaluate(async (nodeId) => {
      const read = () => window.__planner?.nodeScreen(nodeId) ?? null;
      const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
      await frame();
      let last = read();
      for (let i = 0; i < 120; i++) {
        await frame();
        const now = read();
        if (last && now && now.x === last.x && now.y === last.y) return now;
        last = now;
      }
      return last;
    }, id);
  let p = await settled();
  // On a phone the sheet lies over the lower part of the tree: a node under it is brought into the free part first.
  if (p && (page.viewportSize()?.width ?? 1280) <= 640) {
    const sheet = await page.getByTestId("build-sheet").boundingBox();
    if (sheet && sheet.height > 0 && (p.y > sheet.y - 100 || p.x < 20 || p.x > 340 || p.y < 110)) {
      await page.evaluate((nodeId) => window.__planner?.focus(nodeId, 0.6), id);
      p = await settled();
      // focus centres the node, which is where the floating buttons are: pan it up into the free part
      if (p && p.y > sheet.y - 120) {
        await page.mouse.move(340, 200);
        await page.mouse.down();
        await page.mouse.move(340, 120, { steps: 4 });
        await page.mouse.up();
        p = await settled();
      }
    }
  }
  if (!p) throw new Error(`node ${id} has no screen position`);
  return p;
}

export async function allocatedIds(page: Page): Promise<number[]> {
  return page.evaluate(() => window.__planner?.build()?.allocated ?? []);
}

/** A scripted engine in the page (no network): every import is a build with a few invented numbers. */
export async function plainEngine(
  page: Page,
  who: { className: string; ascendancyName: string } = { className: "Tester", ascendancyName: "" },
  /** The ids the engine's tree has with stat lines (answers `treeNodeIds`); without it the engine cannot say. */
  pobTreeIds?: number[],
  /** What the engine says about nodes that change with the class (answers `classVariants`, the engine's JSON text). */
  classVariantsText?: string,
): Promise<void> {
  await page.addInitScript(
    ({ who, pobTreeIds, classVariantsText }) => {
      const stats = (dps: number) => ({
        TotalDPS: dps,
        CombinedDPS: 0,
        AverageDamage: 0,
        Life: 4321.4,
        Mana: 812,
        EnergyShield: 150,
        Spirit: 100,
        TotalEHP: 123456.6,
        Armour: 2500,
        Evasion: 900,
        FireResist: 75,
        ColdResist: 75,
        LightningResist: -10,
        ChaosResist: 0,
        FireResistMax: 75,
        ColdResistMax: 75,
        LightningResistMax: 75,
        ChaosResistMax: 75,
        Str: 0,
        Dex: 0,
        Int: 0,
        Ward: 0,
        ReqStr: 0,
        ReqDex: 0,
        ReqInt: 0,
        SpiritUnreserved: 100,
      });
      const none = { extra: 0, freeNodes: [] };
      const pool = {
        async loadBuild() {
          return {
            status: "ok",
            value: {
              className: who.className,
              ascendancyName: who.ascendancyName,
              level: 60,
              nodes: [],
              weaponSetNodes: {},
              attributeChoices: {},
              skillGroups: [{ index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] }],
              mainSkillGroup: 1,
              stats: stats(1234567.4),
              points: none,
            },
          };
        },
        async setTree(tree: { nodes: number[] }) {
          return {
            status: "ok",
            value: { stats: stats(tree.nodes.length * 1000), unknownNodes: [], points: none },
          };
        },
        async setMainSkill(index: number) {
          return { status: "ok", value: stats(index * 4242) };
        },
        async uncounted() {
          return { status: "ok", value: [] };
        },
        ...(classVariantsText !== undefined && {
          async classVariants() {
            return classVariantsText;
          },
        }),
        ...(pobTreeIds && {
          async treeNodeIds(folder: string) {
            return JSON.stringify({ version: folder, ids: pobTreeIds });
          },
        }),
      };
      (window as unknown as Record<string, unknown>).__plannerEngine = async (
        onProgress: (p: unknown) => void,
      ) => {
        onProgress("start");
        return pool;
      };
    },
    { who, pobTreeIds, classVariantsText },
  );
}

/** Imports any code through the dialog and waits for the numbers. */
export async function importAny(page: Page): Promise<void> {
  const xml = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
  const code = deflateSync(Buffer.from(xml, "utf8"))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  await page.getByTestId("import-open").click();
  await page.getByTestId("import-code").fill(code);
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
}

/** On a phone Level, Reset and the game version are behind the More button: opens the sheet (nothing to do elsewhere). */
export async function openMore(page: Page): Promise<void> {
  // The layout follows the viewport a moment after a resize, so the width decides, not what is on screen right now.
  if ((page.viewportSize()?.width ?? 1280) > 640) return;
  const toggle = page.getByTestId("more-toggle");
  await expect(toggle).toBeVisible();
  if ((await page.getByTestId("more-sheet").count()) === 0) await toggle.click();
}

/**
 * A button of the action row (Copy code, Export for the game, New build, Import): on a phone with a build on screen they are
 * in the More sheet, so it opens first. Before a build is there (the first screen) they sit in the stats bar.
 */
export async function action(page: Page, testId: string): Promise<Locator> {
  const button = page.getByTestId(testId);
  if ((page.viewportSize()?.width ?? 1280) <= 640 && (await button.count()) === 0) await openMore(page);
  return button;
}

/**
 * On a phone the numbers sit in a sheet over the tree that peeks at its lower edge; the gear, Support Gems and helper rows are
 * below the peek. Pulls it up (nothing to do on a wide screen, or when it is up already).
 */
export async function openSheet(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1280) > 640) return;
  // the optimiser's panel (a new build opens it, once the build is stored) lies over the sheet: wait for it a moment, close it
  const panel = page.getByTestId("optimise-panel");
  await panel.waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
  if ((await panel.count()) > 0) {
    await page.getByTestId("optimise-close").click();
    await expect(panel).toHaveCount(0);
  }
  const handle = page.getByTestId("sheet-handle");
  if ((await handle.count()) === 0 || (await handle.getAttribute("aria-expanded")) === "true") return;
  await handle.click();
  await expect(handle).toHaveAttribute("aria-expanded", "true");
}

export async function closeMore(page: Page): Promise<void> {
  if ((await page.getByTestId("more-sheet").count()) > 0) {
    await page.getByTestId("more-backdrop").dispatchEvent("click");
    await expect(page.getByTestId("more-sheet")).toHaveCount(0);
  }
}

/** What the app's own store holds under `key`; undefined when nothing is stored. */
export function storedValue(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open("poe2planner-app");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("kv", "readonly").objectStore("kv").get(k);
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

/** The tree and the engine part the library holds for the open build of a game version (both undefined when there is none). */
export function libraryBuild(
  page: Page,
  gameVersion = ENGINE_VERSION,
): Promise<{ id: string | null; tree: unknown; engine: unknown }> {
  return page.evaluate(
    (version) =>
      new Promise<{ id: string | null; tree: unknown; engine: unknown }>((resolve, reject) => {
        const open = indexedDB.open("poe2planner-app");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("kv", "readonly").objectStore("kv");
          const read = (key: string) =>
            new Promise<unknown>((res, rej) => {
              const get = store.get(key);
              get.onsuccess = () => res(get.result);
              get.onerror = () => rej(get.error);
            });
          read("library:index")
            .then(async (index) => {
              const id =
                (index as { active?: Record<string, string> } | undefined)?.active?.[version] ?? null;
              if (id === null) return resolve({ id, tree: undefined, engine: undefined });
              resolve({
                id,
                tree: await read(`library:tree:${id}`),
                engine: await read(`library:engine:${id}`),
              });
            })
            .catch(reject);
        };
      }),
    gameVersion,
  );
}

/** One step of the leveling guide as the dialog shows it, read for the tripwire specs. */
export interface GuideStepFacts {
  heading: string;
  /** The damage figure of the step ("DPS" or "DPS per minion" row), or null when the step shows none. */
  dps: number | null;
  /** The skill the step is calculated with: the stand-in's name, or "main" for the build's own skill. */
  skill: string;
  /** The helper skills of the step by name, in the order the guide gives them. */
  helpers: string[];
}

/**
 * The steps of the guide that is open in the dialog, in order. The text is read with `textContent` so that closed sections
 * count. Every step names its helper skills in full, one card each; a step without a helper card has none.
 */
export async function guideSteps(page: Page): Promise<GuideStepFacts[]> {
  const raw = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="guide-section"]')].map((section) => {
      const text = (el: Element) => (el.textContent ?? "").trim();
      const items = [...section.querySelectorAll("p.guide-para, .guide-item-text, h4")].map(text);
      // each helper skill is a card of its own (the Support Gems of the main and the trigger skill have cards too)
      const helperCards = [
        ...section.querySelectorAll('[data-testid="guide-group"][data-role="helper skill"]'),
      ].map((card) => card.getAttribute("data-skill") ?? "");
      return { heading: text(section.querySelector("summary") as Element), items, helperCards };
    }),
  );
  const out: GuideStepFacts[] = [];
  // the main skill is named in the list "Skills while leveling" ("From level 41: Comet (the main skill)")
  const mainName = await page.evaluate(() => {
    const row = [...document.querySelectorAll(".guide-item-text")]
      .map((el) => (el.textContent ?? "").trim())
      .find((t) => /^From level \d+: .+ \(the main skill\)$/.test(t));
    return row ? row.replace(/^From level \d+: /, "").replace(/ \(the main skill\)$/, "") : null;
  });
  let skill = "main";
  let helpers: string[] = [];
  for (const { heading, items, helperCards } of raw) {
    // the block at the top repeats the last step's helper skills: it is no step
    if (heading === "At a glance") continue;
    for (const t of items) {
      const stand = /^Skill for this step: (.+?)\. The numbers below/.exec(t);
      const first = /^You play (.+?) from level \d+\. The Support Gems below are for it/.exec(t);
      if (stand) skill = stand[1] as string;
      else if (first) skill = first[1] === mainName ? "main" : (first[1] as string);
      else if (t.startsWith("From here you play")) skill = "main";
    }
    helpers = helperCards;
    const dpsRow = items.find((t) => /^DPS( per minion)?: /.test(t));
    const dps = dpsRow ? Number(dpsRow.replace(/^[^:]+: /, "").replace(/,/g, "")) : null;
    out.push({
      heading,
      dps: dps !== null && Number.isFinite(dps) ? dps : null,
      skill,
      helpers: [...helpers],
    });
  }
  return out;
}

/** The steps whose damage is lower than the step before's while the skill stays the same: "heading: from to". */
export function damageFalls(steps: readonly GuideStepFacts[]): string[] {
  const falls: string[] = [];
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1] as GuideStepFacts;
    const b = steps[i] as GuideStepFacts;
    if (a.skill === b.skill && a.dps !== null && b.dps !== null && b.dps < a.dps)
      falls.push(`${b.heading}: ${a.dps} to ${b.dps}`);
  }
  return falls;
}

/** The steps whose helper skills are not a superset of the step before's while the skill stays the same. */
export function helpersDropped(steps: readonly GuideStepFacts[]): string[] {
  const dropped: string[] = [];
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1] as GuideStepFacts;
    const b = steps[i] as GuideStepFacts;
    if (a.skill !== b.skill) continue;
    const gone = a.helpers.filter((h) => !b.helpers.includes(h));
    if (gone.length > 0) dropped.push(`${b.heading}: ${gone.join(", ")}`);
  }
  return dropped;
}
