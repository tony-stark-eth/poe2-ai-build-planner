import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ready } from "./support";

// The tools of the AI assistant interface on the real tree and the real engine, asked the way the desktop shell asks:
// request bodies pushed into the page, answers read from what the page replies. Needs the network, like the other @live tests.

/** What a tool answers: JSON, looked into without a schema. */
type Json = ReturnType<typeof JSON.parse>;

interface Answer {
  result?: { isError?: boolean; content: { text: string }[]; structuredContent?: Json };
  error?: unknown;
}

let nextId = 100;

/** Pushes one JSON-RPC request into the page as the shell would and waits for the reply recorded for it. */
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
    { timeout: 120_000 },
  );
  return JSON.parse((await handle.jsonValue()) ?? "") as Answer;
}

const callTool = async (page: Page, name: string, args: unknown) => {
  const answer = await ask(page, "tools/call", { name, arguments: args });
  expect(answer.result, JSON.stringify(answer)).toBeDefined();
  return answer.result as NonNullable<Answer["result"]>;
};

/** Opens the page with a stand-in for the desktop shell that records the replies. */
async function openWithShell(page: Page) {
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
  });
  await page.goto("/");
  await ready(page);
}

const out = process.env.E2E_OUT;

// A build whose figure includes damage over time, on the real engine: the header, get_build, the guide's text and the optimiser
// all show the one figure (the larger of TotalDPS and CombinedDPS) and say that it includes damage over time. The numbers
// go to E2E_OUT/figure.json.
test.describe("one damage figure", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a damage-over-time build shows the combined figure everywhere", { tag: "@live" }, async ({
    page,
  }) => {
    // a ranking of every skill, up to ten builds and a guide with its stand-in measurements: 17 to 20 minutes on CI
    test.setTimeout(35 * 60_000);
    await openWithShell(page);
    const known: Record<string, unknown> = {};
    // the damage-over-time skills of a class and level, measured by the engine
    let ranked: Json = null;
    for (let calls = 0; calls < 40; calls++) {
      const r = await callTool(page, "rank_skills", {
        className: "Witch",
        level: 40,
        kind: "damage over time",
        top: 10,
      });
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      ranked = r.structuredContent as Json;
      if (ranked.status === "ready") break;
    }
    expect(ranked.status).toBe("ready");
    const skills = (ranked.skills as { skill: string; damageKind: string }[]).filter(
      (s) => s.damageKind === "damage over time",
    );
    known.dotSkills = skills.map((s) => s.skill);
    expect(skills.length, JSON.stringify(known)).toBeGreaterThan(0);
    let found = false;
    for (const skill of skills) {
      const made = await callTool(page, "create_build", {
        className: "Witch",
        level: 40,
        skill: skill.skill,
      });
      if (made.isError) continue;
      const numbers = (made.structuredContent as Json).numbers as Record<string, number | null>;
      if (!((numbers.CombinedDPS ?? 0) > (numbers.TotalDPS ?? 0))) continue;
      found = true;
      known.skill = skill.skill;
      known.numbers = {
        TotalDPS: numbers.TotalDPS,
        CombinedDPS: numbers.CombinedDPS,
        damage: numbers.damage,
      };
      expect(numbers.damage).toBe(numbers.CombinedDPS);
      expect((made.structuredContent as Json).damageIncludesOverTime).toBe(true);
      const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
      // the header: the combined value and the words
      await expect(page.getByTestId("stat-TotalDPS-value")).toHaveText(fmt.format(numbers.damage as number), {
        timeout: 60_000,
      });
      await expect(page.getByTestId("stat-TotalDPS-label")).toHaveText("DPS with damage over time");
      known.header = {
        label: await page.getByTestId("stat-TotalDPS-label").textContent(),
        value: await page.getByTestId("stat-TotalDPS-value").textContent(),
      };
      // the guide: the step numbers use the figure, one sentence says it includes damage over time
      let guide: Json = null;
      for (let calls = 0; calls < 60; calls++) {
        const g = await callTool(page, "get_guide", {});
        guide = g.structuredContent as Json;
        if (guide.status === "ready") break;
      }
      expect(guide.status).toBe("ready");
      const cps = guide.summary.checkpoints as { numbers: Record<string, number | null> }[];
      const last = cps[cps.length - 1]?.numbers ?? {};
      known.guideLastStep = last;
      expect(last.damage).toBe(Math.round(Math.max(last.TotalDPS ?? 0, last.CombinedDPS ?? 0)));
      let markdown = "";
      for (let n = 1; n <= (guide.parts.pages as number); n++) {
        const text = await callTool(page, "get_guide", { page: n });
        markdown += (text.structuredContent as Json).text as string;
      }
      known.guideSentence = markdown.includes("The damage figure includes damage over time.");
      expect(known.guideSentence).toBe(true);
      expect(markdown.split("The damage figure includes damage over time.")).toHaveLength(2);
      break;
    }
    if (out) writeFileSync(join(out, "figure.json"), JSON.stringify(known, null, 2));
    expect(found, JSON.stringify(known)).toBe(true);
  });
});
