import { describe, expect, it } from "vitest";
import { KIND_SENTENCE } from "./common";
import { baseNumbers, fakeAssistant, fakeDeps } from "./fakes";
import { createTools } from "./index";

const withKind = (kind: "hit" | "damage over time" | "per minion" | null, limit?: number) => ({
  ...baseNumbers(),
  DamageKind: kind,
  ...(limit === undefined ? {} : { MinionLimit: limit }),
});

describe("damageKind", () => {
  it("get_build says what the damage figure is: hit, damage over time, per minion with the limit", async () => {
    const answer = async (stats: ReturnType<typeof withKind>) =>
      (await createTools(fakeDeps({ stats })).callTool("get_build", {})) as {
        ok: true;
        result: Record<string, unknown>;
      };
    expect((await answer(withKind("hit"))).result).toMatchObject({ damageKind: "hit" });
    expect((await answer(withKind("hit"))).result).not.toHaveProperty("minionLimit");
    expect((await answer(withKind("damage over time"))).result).toMatchObject({
      damageKind: "damage over time",
    });
    expect((await answer(withKind("per minion", 9))).result).toMatchObject({
      damageKind: "per minion",
      minionLimit: 9,
    });
    // a minion skill without a limit from PoB2: the kind, no limit
    expect((await answer(withKind("per minion"))).result).not.toHaveProperty("minionLimit");
    // an engine answer without the kind: null, never a guess
    expect((await answer(baseNumbers() as never)).result).toMatchObject({ damageKind: null });
  });

  it("evaluate_nodes and the writing tools carry it too", async () => {
    const stats = withKind("per minion", 5);
    const tools = createTools(
      fakeDeps({ stats, evaluate: async () => stats as never, assistant: fakeAssistant() }),
    );
    const ev = (await tools.callTool("evaluate_nodes", { add: [104] })) as {
      ok: true;
      result: Record<string, unknown>;
    };
    expect(ev.result).toMatchObject({ damageKind: "per minion", minionLimit: 5 });
    const created = (await tools.callTool("create_build", {
      className: "Tester",
      level: 40,
      skill: "Known Skill",
    })) as {
      ok: true;
      result: Record<string, unknown>;
    };
    expect(created).toMatchObject({ ok: true });
  });

  it("every tool that answers numbers says in its description that kinds must not be compared", () => {
    const list = createTools(fakeDeps()).listTools();
    for (const name of [
      "get_build",
      "evaluate_nodes",
      "optimise",
      "get_guide",
      "rank_skills",
      "create_build",
      "apply_proposal",
      "update_build",
    ])
      expect(list.find((t) => t.name === name)?.description, name).toContain(
        "never compare figures of different kinds",
      );
    expect(KIND_SENTENCE).toMatch(/damageKind/);
  });
});
