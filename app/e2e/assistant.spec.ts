import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { action, allocatedIds, closeMore, N, openMore, ready, serveFixture, storedValue } from "./support";

// The writing tools of the AI assistant, asked the way the desktop shell asks (request bodies pushed into the page), on
// the fixture tree and a scripted engine. The notice, Undo, and the mark in the list of builds are looked at on a desktop
// and a phone width. Screenshots go to E2E_OUT when it is set. Every name here is invented.
const out = process.env.E2E_OUT;

type Json = ReturnType<typeof JSON.parse>;
interface Answer {
  result?: { isError?: boolean; content: { text: string }[]; structuredContent?: Json };
  error?: unknown;
}

let nextId = 100;

async function ask(page: Page, method: string, params: unknown): Promise<Answer> {
  const id = nextId++;
  await page.evaluate(
    ([shellId, m, p]) =>
      (window as unknown as { __mcpFire: (r: unknown) => void }).__mcpFire({
        id: shellId,
        body: JSON.stringify({ jsonrpc: "2.0", id: shellId, method: m, params: p }),
      }),
    [id, method, params] as const,
  );
  const handle = await page.waitForFunction(
    (shellId) =>
      (window as unknown as { __mcpReplies: [number, string | null][] }).__mcpReplies.find(
        (r) => r[0] === shellId,
      )?.[1] ?? null,
    id,
    { timeout: 30_000 },
  );
  return JSON.parse((await handle.jsonValue()) ?? "") as Answer;
}

const callTool = async (page: Page, name: string, args: unknown) => {
  const answer = await ask(page, "tools/call", { name, arguments: args });
  expect(answer.result, JSON.stringify(answer)).toBeDefined();
  return answer.result as NonNullable<Answer["result"]>;
};

async function openPage(page: Page) {
  await page.addInitScript(() => {
    const replies: [number, string | null][] = [];
    let fire: (r: { id: number; body: string }) => void = () => undefined;
    const w = window as unknown as Record<string, unknown>;
    w.__mcpReplies = replies;
    w.__mcpFire = (r: { id: number; body: string }) => fire(r);
    w.__plannerMcp = {
      status: async () => ({ available: true, enabled: true, running: true, port: 1, token: "", binary: "" }),
      setEnabled: async () => ({}),
      reply: async (id: number, body: string | null) => {
        replies.push([id, body]);
      },
      onRequest: async (h: typeof fire) => {
        fire = h;
        return () => undefined;
      },
    };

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
        const name = attr(xml, "skill") || "Alpha Slash";
        return {
          status: "ok",
          value: {
            className: attr(xml, "className") || "Tester",
            ascendancyName: "",
            level: Number(attr(xml, "level") || 60),
            nodes: [],
            weaponSetNodes: {},
            attributeChoices: {},
            skillGroups: [{ index: 1, label: "", enabled: true, skills: [name] }],
            mainSkillGroup: 1,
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
      async createBuildCode(request: { className: string; level: number; skill: string }) {
        const name = skills.find((s) => s.id === request.skill)?.name ?? "Alpha Slash";
        const xml = `<PathOfBuilding2><Build className="${request.className}" level="${request.level}" skill="${name}" created="1"/></PathOfBuilding2>`;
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
      async setMainSkill() {
        return { status: "ok", value: stats(1000) };
      },
      async uncounted() {
        return { status: "ok", value: [] };
      },
      async exportBuild() {
        return "<PathOfBuilding2/>";
      },
    };
    w.__plannerEngine = async (onProgress: (p: unknown) => void) => {
      onProgress("start");
      return pool;
    };
  });
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

interface Entry {
  id: string;
  name: string;
  deleted?: boolean;
  level: number;
  assistant?: number;
}

async function entries(page: Page): Promise<Entry[]> {
  const index = (await storedValue(page, "library:index")) as { entries?: Entry[] } | undefined;
  return (index?.entries ?? []).filter((e) => !e.deleted);
}

const statsReady = (page: Page) =>
  expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");

/** The player makes a build with the New build dialog. */
async function playerBuild(page: Page, level: number, skillName: string) {
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible();
  await page.getByTestId("newbuild-class").selectOption({ label: "Tester" });
  await page.getByTestId("newbuild-level").fill(String(level));
  await page.getByTestId("newbuild-skill").filter({ hasText: skillName }).click();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("newbuild-dialog")).toBeHidden();
  await statsReady(page);
}

async function levelOf(page: Page): Promise<string> {
  await openMore(page);
  const value = await page.getByTestId("level-input").inputValue();
  await closeMore(page);
  return value;
}

async function showBuilds(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) > 640) await page.getByTestId("builds-open").click();
  else {
    await openMore(page);
    await page.getByTestId("builds-more").click();
  }
  await expect(page.getByTestId("builds-dialog")).toBeVisible();
}

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

// each test makes builds through the dialog and the tools: the time it needs triples when the machine is busy
test.beforeEach(() => {
  test.slow();
});

for (const size of [
  { name: "desktop", width: 1280, height: 800, touch: false },
  { name: "phone", width: 448, height: 900, touch: true },
]) {
  test.describe(`assistant writes, ${size.name}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      ...(size.touch ? { hasTouch: true, isMobile: true } : {}),
    });

    test("create_build makes a new build next to the player's, shows the notice, and Undo goes back", async ({
      page,
    }) => {
      await openPage(page);
      await playerBuild(page, 30, "Alpha Slash");
      await expect.poll(async () => (await entries(page)).length).toBe(1);

      const made = await callTool(page, "create_build", {
        className: "Tester",
        level: 60,
        skill: "zeta bolt",
        helperSkills: false,
      });
      expect(made.isError).toBeUndefined();
      expect(made.structuredContent.created.name).toContain("Tester");
      expect(made.structuredContent.numbers.TotalDPS).toBe(1000);
      expect(made.structuredContent.level).toBe(60);

      const notice = page.getByTestId("assistant-notice");
      await expect(notice).toBeVisible();
      await expect(page.getByTestId("assistant-notice-text")).toContainText(
        "The assistant made a new build: 'Tester",
      );
      await statsReady(page);
      expect(await levelOf(page)).toBe("60");
      await expect.poll(async () => (await entries(page)).length).toBe(2);
      await shot(page, `assistant-made-${size.name}.png`);

      // the player's own build is still there; Undo opens it again and puts the new one aside
      await page.getByTestId("assistant-undo").click();
      await expect(notice).toBeHidden();
      await expect.poll(async () => (await entries(page)).length).toBe(1);
      await statsReady(page);
      expect(await levelOf(page)).toBe("30");
    });

    test("update_build changes nodes, level and name; Undo and Restore the version before bring them back", async ({
      page,
    }) => {
      await openPage(page);
      await playerBuild(page, 30, "Alpha Slash");
      const original = (await entries(page))[0]?.name ?? "";

      const changed = await callTool(page, "update_build", {
        addNodes: [N.A1],
        level: 50,
        name: "Assistant's name",
      });
      expect(changed.isError, JSON.stringify(changed)).toBeUndefined();
      expect(changed.structuredContent.refused).toEqual([]);
      expect(changed.structuredContent.changed).toEqual([
        "level 30 to 50",
        "1 node added",
        `renamed from '${original}'`,
      ]);
      expect(changed.structuredContent.numbers.TotalDPS).toBe(1001);
      expect(await allocatedIds(page)).toEqual([N.A1]);
      expect(await levelOf(page)).toBe("50");

      const text = page.getByTestId("assistant-notice-text");
      await expect(text).toContainText(
        "The assistant changed 'Assistant's name': level 30 to 50, 1 node added",
      );
      await shot(page, `assistant-changed-${size.name}.png`);

      // the list marks the build and offers the version before
      await showBuilds(page);
      const row = page.getByTestId("build-row").first();
      await expect(row.getByTestId("build-assistant-mark")).toHaveText("Changed by the assistant");
      await shot(page, `assistant-list-${size.name}.png`);
      await row.getByTestId("build-restore").click();
      await expect(page.getByTestId("assistant-notice")).toBeHidden();
      await statsReady(page);
      await expect.poll(async () => allocatedIds(page)).toEqual([]);
      expect(await levelOf(page)).toBe("30");
      await expect.poll(async () => (await entries(page))[0]?.name).toBe(original);
      await showBuilds(page);
      await expect(page.getByTestId("build-assistant-mark")).toHaveCount(0);
      await page.getByTestId("builds-close").click();

      // a second change, taken back with the notice's Undo
      const again = await callTool(page, "update_build", { addNodes: [N.A1, N.A2] });
      expect(again.isError).toBeUndefined();
      expect(await allocatedIds(page)).toEqual([N.A1, N.A2]);
      await page.getByTestId("assistant-undo").click();
      await expect(page.getByTestId("assistant-notice")).toBeHidden();
      await expect.poll(async () => allocatedIds(page)).toEqual([]);
      // Undo loads the build before again: the tool is asked once the engine has answered for it
      await statsReady(page);

      // what the engine or the rules refuse is not written, and nothing is announced
      const refused = await callTool(page, "update_build", { removeNodes: [N.B1] });
      expect(refused.isError, JSON.stringify(refused.content)).toBeUndefined();
      expect(refused.structuredContent.refused[0].reason).toContain("does not hold");
      await expect(page.getByTestId("assistant-notice")).toHaveCount(0);

      // the tool list says what the tools do
      const list = (await ask(page, "tools/list", {})).result as unknown as {
        tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
      };
      const create = list.tools.find((t) => t.name === "create_build");
      expect(create?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
      expect(list.tools.some((t) => /delete/.test(t.name))).toBe(false);
    });

    test("a notice stays until it is closed and an unknown name gets the valid ones", async ({ page }) => {
      await openPage(page);
      await playerBuild(page, 30, "Alpha Slash");
      await callTool(page, "update_build", { name: "Named by the assistant" });
      await expect(page.getByTestId("assistant-notice")).toBeVisible();
      await page.getByTestId("assistant-notice-close").click();
      await expect(page.getByTestId("assistant-notice")).toBeHidden();
      const bad = await callTool(page, "create_build", { className: "Wizard", level: 10, skill: "x" });
      expect(bad.isError).toBe(true);
      expect(bad.content[0]?.text).toContain("Valid names: Tester");
    });
  });
}
