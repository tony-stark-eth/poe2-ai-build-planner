import { describe, expect, it } from "vitest";
import { fakeDeps, fakeRulesPack } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";

describe("get_rules", () => {
  it("has a valid schema without input", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_rules");
    expect(info).toBeDefined();
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.properties).toEqual({});
  });

  it("answers the pack: the pin, the rules and their id", async () => {
    const answer = await createTools(fakeDeps()).callTool("get_rules", {});
    expect(answer).toMatchObject({ ok: true, result: fakeRulesPack().pack });
  });

  it("answers the same twice", async () => {
    const tools = createTools(fakeDeps());
    expect(await tools.callTool("get_rules", {})).toEqual(await tools.callTool("get_rules", {}));
  });

  it("does not need the passive tree", async () => {
    const answer = await createTools({ ...fakeDeps(), graph: () => null, build: () => null }).callTool(
      "get_rules",
      {},
    );
    expect(answer.ok).toBe(true);
  });

  it("says why when the engine cannot give the rules", async () => {
    const deps = fakeDeps({
      rules: async () => ({ error: "The calculation engine is off for this game version." }),
    });
    expect(await createTools(deps).callTool("get_rules", {})).toEqual({
      ok: false,
      error: "The calculation engine is off for this game version.",
    });
  });

  it("says a sentence when the engine fails with Lua's text", async () => {
    const deps = fakeDeps({
      rules: async () => {
        throw new Error("Modules/Build.lua:9: boom\nstack traceback:\n\t[C]: in ?");
      },
    });
    const answer = await createTools(deps).callTool("get_rules", {});
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.error).not.toMatch(/lua|traceback/i);
  });

  it("is named in the descriptions of the tools that depend on levels", () => {
    const list = createTools(fakeDeps()).listTools();
    for (const name of ["get_build", "evaluate_nodes", "optimise"]) {
      expect(list.find((t) => t.name === name)?.description, name).toContain("get_rules");
    }
  });
});

describe("get_rules and the note about the data", () => {
  it("answers the note of the pack when there is one", async () => {
    const pack = fakeRulesPack().pack;
    const deps = fakeDeps({ rules: async () => ({ pack: { ...pack, dataNote: "Invented note." } }) });
    const answer = await createTools(deps).callTool("get_rules", {});
    expect(answer.ok && (answer.result as { dataNote?: string }).dataNote).toBe("Invented note.");
  });
});

describe("get_rules and which engine calculated it", () => {
  it("answers the app version and the engine id beside the pack", async () => {
    const answer = await createTools(
      fakeDeps({ appVersion: "1.2.3", engineId: () => "0123456789abcdef" }),
    ).callTool("get_rules", {});
    expect(answer.ok && answer.result).toMatchObject({ appVersion: "1.2.3", engineId: "0123456789abcdef" });
  });
});

describe("get_rules and the game version the numbers are for", () => {
  const withVersion = (treeVersion: string | null, gameVersion: string | null) => {
    const pack = fakeRulesPack().pack;
    return fakeDeps({
      rules: async () => ({
        pack: {
          ...pack,
          rules: {
            ...(pack.rules as object),
            gameVersion: { latestTreeVersion: treeVersion, liveTargetVersion: "7_7" },
          },
          campaign:
            gameVersion === null
              ? null
              : ({ gameVersion, treeVersion, checked: "2000-01-01", facts: [], unconfirmed: [] } as never),
        },
      }),
    });
  };
  const numbersFor = async (deps: ReturnType<typeof fakeDeps>) => {
    const answer = await createTools(deps).callTool("get_rules", {});
    if (!answer.ok) throw new Error(answer.error);
    return (answer.result as { numbersFor: { treeVersion: unknown; gameVersion: unknown; sentence: string } })
      .numbersFor;
  };

  it("names the tree version PoB2 knows and the game version of its campaign facts, read from the pack", async () => {
    const n = await numbersFor(withVersion("8_8", "8.8.1"));
    expect(n).toMatchObject({ treeVersion: "8_8", gameVersion: "8.8.1" });
    expect(n.sentence).toContain("game version 8.8.1 (passive tree version 8_8)");
    expect(n.sentence).toMatch(/no data for a later game version/);
  });

  it("names only the tree version when no campaign facts are stored for it", async () => {
    const n = await numbersFor(withVersion("8_8", null));
    expect(n).toMatchObject({ treeVersion: "8_8", gameVersion: null });
    expect(n.sentence).toContain("passive tree version 8_8 (no campaign facts name its game version)");
  });

  it("explains liveTargetVersion without changing the engine's rules", async () => {
    const answer = await createTools(withVersion("8_8", null)).callTool("get_rules", {});
    if (!answer.ok) throw new Error(answer.error);
    const result = answer.result as { numbersFor: { liveTargetVersion: string }; rules: unknown };
    expect(result.numbersFor.liveTargetVersion).toMatch(/not a game version/);
    expect(result.rules).toMatchObject({ gameVersion: { liveTargetVersion: "7_7" } });
  });
});
