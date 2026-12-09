import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { DEFAULT_BUILD_NAME } from "../library/library";
import type { SearchResult } from "../optimizer/search";
import { allocateNodes, createBuild } from "../tree/build";
import { buildGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import type { Proposal } from "../ui/optimise";
import {
  baseNumbers,
  fakeAssistant,
  fakeDeps,
  fakeFindings,
  fakeOptimise,
  fakeUniques,
  idx,
  toolGraph,
} from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { MadeBuild } from "./types";

const WRITING = ["open_build", "create_build", "copy_build", "apply_proposal", "update_build", "set_unique"];

const setup = (extra: Parameters<typeof fakeDeps>[0] = {}) => {
  const assistant = fakeAssistant();
  const deps = fakeDeps({ assistant, ...extra });
  return { assistant, deps, tools: createTools(deps) };
};

/** What a tool answers: JSON, looked into without a schema. */
type Json = ReturnType<typeof JSON.parse>;

const ok = (answer: Awaited<ReturnType<ReturnType<typeof createTools>["callTool"]>>) => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer.ok ? answer.result : {}) as Json;
};
const failure = (answer: Awaited<ReturnType<ReturnType<typeof createTools>["callTool"]>>): string => {
  expect(answer.ok).toBe(false);
  return answer.ok ? "" : answer.error;
};

const made: MadeBuild = {
  gearTier: "typical",
  gemLevel: 5,
  supports: [],
  companions: null,
  companionsRejected: [],
  companionsExcluded: [],
  supportChoices: [{ id: "s1", name: "Gem One", leftOut: false }],
  helperChoices: null,
};

describe("the writing tools as a set", () => {
  it("all have valid schemas, tell an MCP client that they change something and destroy nothing", () => {
    const list = setup().tools.listTools();
    for (const name of WRITING) {
      const info = list.find((t) => t.name === name);
      expect(info, name).toBeDefined();
      expectValidSchema(info?.inputSchema ?? {});
      expect(info?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    }
    for (const name of [
      "list_builds",
      "get_build",
      "search_nodes",
      "evaluate_nodes",
      "get_rules",
      "get_guide",
    ]) {
      expect(list.find((t) => t.name === name)?.annotations).toMatchObject({ readOnlyHint: true });
    }
  });

  it("include no tool that deletes", () => {
    for (const tool of setup().tools.listTools()) {
      expect(tool.name).not.toMatch(/delete|remove_build|erase|drop|discard|trash/);
      expect(tool.description.toLowerCase()).not.toMatch(/\bdeletes (a|the) build/);
    }
  });

  it("explain the order for the one-sentence request", () => {
    const create = setup()
      .tools.listTools()
      .find((t) => t.name === "create_build");
    expect(create?.description).toContain("create_build, then optimise, then apply_proposal, then get_guide");
  });

  it("say that create_build takes over only an empty default build, and that Undo brings it back", () => {
    // Desktop test of 9 December: the description said nothing existing changes, yet an empty "My build" became the new one.
    const create = setup()
      .tools.listTools()
      .find((t) => t.name === "create_build");
    expect(create?.description).toContain(
      `named "${DEFAULT_BUILD_NAME}", nothing allocated, never calculated`,
    );
    expect(create?.description).toMatch(/takes over its entry and its id/);
    expect(create?.description).toMatch(/Undo brings it back/);
    expect(create?.description).not.toMatch(/Nothing existing is changed/);
  });

  it("answer with a sentence when the app has no library", async () => {
    const tools = createTools(fakeDeps());
    for (const name of [
      "list_builds",
      "open_build",
      "create_build",
      "copy_build",
      "apply_proposal",
      "update_build",
      "set_unique",
    ]) {
      const input: Record<string, unknown> =
        name === "set_unique"
          ? { slot: "Helmet", name: "x" }
          : name === "open_build"
            ? { id: "b1" }
            : name === "create_build"
              ? { className: "Tester", level: 10, skill: "x" }
              : name === "update_build"
                ? { name: "x" }
                : {};
      expect(failure(await tools.callTool(name, input))).toContain(
        "cannot read or change the list of builds",
      );
    }
  });
});

describe("list_builds", () => {
  it("lists the builds and which one is open, even while busy", async () => {
    const { tools, assistant } = setup();
    assistant.hooks.busy = "A search is running.";
    const r = ok(await tools.callTool("list_builds", {}));
    expect(r.open).toBe("b1");
    expect(r.gameVersion).toBe("9.9.9");
    expect(r.builds.map((b: { id: string; open: boolean }) => [b.id, b.open])).toEqual([
      ["b1", true],
      ["b2", false],
    ]);
    expect(r.builds[0]).toMatchObject({
      name: "Test build",
      className: "Tester",
      level: 40,
      skill: "Test Skill",
    });
  });
});

describe("open_build", () => {
  it("opens another build and answers its numbers", async () => {
    const { tools, assistant } = setup();
    const r = ok(await tools.callTool("open_build", { id: "b2" }));
    expect(assistant.calls).toEqual(["open:b2"]);
    expect(r.opened).toBe("b2");
    expect(r.numbers.TotalDPS).toBe(1000);
    expect(r.source).toContain("Path of Building 2");
  });

  it("says when the build has no numbers", async () => {
    const { tools, assistant } = setup();
    assistant.hooks.numbers = false;
    const r = ok(await tools.callTool("open_build", { id: "b2" }));
    expect(r.numbers).toBeNull();
    expect(r.note).toContain("no numbers");
  });

  it("refuses an unknown id with the known ones, and while busy", async () => {
    const { tools, assistant } = setup();
    expect(failure(await tools.callTool("open_build", { id: "zz" }))).toBe(
      'There is no build with the id "zz". The ids are: b1, b2.',
    );
    assistant.hooks.busy = "A search of the player is running.";
    expect(failure(await tools.callTool("open_build", { id: "b2" }))).toContain(
      "Busy: A search of the player is running.",
    );
    expect(assistant.calls).toEqual([]);
  });

  it("refuses a build of another game version", async () => {
    const { tools, assistant } = setup();
    const other = assistant.entries[1];
    if (other) other.gameVersion = "1.0.0";
    expect(failure(await tools.callTool("open_build", { id: "b2" }))).toContain("game version 1.0.0");
    expect(assistant.calls).toEqual([]);
  });
});

describe("create_build", () => {
  const input = { className: "tester", ascendancy: "Ascender", level: 60, skill: "known skill" };

  it("makes the build the way New build does, tells the notice and answers the engine's numbers", async () => {
    const { tools, assistant } = setup();
    const r = ok(await tools.callTool("create_build", input));
    expect(assistant.requests).toEqual([
      {
        className: "Tester",
        ascendancy: "Ascender",
        level: 60,
        skillId: "known",
        gearTier: "typical",
        helperSkills: true,
      },
    ]);
    expect(assistant.calls).toEqual(["make", "announce:made", "settle"]);
    expect(assistant.notices).toEqual([
      { kind: "made", id: "b3", name: "Tester, known", previousId: "b1", rev: null },
    ]);
    expect(r.created).toEqual({ id: "b3", name: "Tester, known" });
    expect(r.numbers.TotalDPS).toBe(1000);
    expect(r.source).toContain("commit");
  });

  it("passes the gear tier and the helper skills choice on", async () => {
    const { tools, assistant } = setup();
    ok(await tools.callTool("create_build", { ...input, gearTier: "strong", helperSkills: false }));
    expect(assistant.requests[0]).toMatchObject({ gearTier: "strong", helperSkills: false });
  });

  it("names the valid classes, ascendancies and skills for an unknown one and makes nothing", async () => {
    const { tools, assistant } = setup();
    expect(failure(await tools.callTool("create_build", { ...input, className: "Wizard" }))).toBe(
      'There is no class called "Wizard". Valid names: Tester.',
    );
    expect(failure(await tools.callTool("create_build", { ...input, ascendancy: "Nope" }))).toContain(
      "Valid names: Ascender.",
    );
    expect(failure(await tools.callTool("create_build", { ...input, skill: "Nope" }))).toContain(
      "Valid names: Known Skill, Other Skill.",
    );
    // a part of a name narrows the list to the skills that contain it
    expect(failure(await tools.callTool("create_build", { ...input, skill: "Known Sk" }))).toContain(
      "Valid names: Known Skill.",
    );
    expect(assistant.calls).toEqual([]);
  });

  it("checks the input", async () => {
    const { tools } = setup();
    expect(failure(await tools.callTool("create_build", { className: "Tester", skill: "x" }))).toBe(
      'The field "level" is missing.',
    );
    expect(failure(await tools.callTool("create_build", { ...input, level: 101 }))).toContain("at most 100");
    expect(failure(await tools.callTool("create_build", { ...input, gearTier: "godly" }))).toContain(
      "one of",
    );
  });

  it("refuses while busy and passes the engine's refusal on", async () => {
    const { tools, assistant } = setup();
    assistant.hooks.busy = "The leveling guide of the player is being made.";
    expect(failure(await tools.callTool("create_build", input))).toContain("Busy:");
    assistant.hooks.busy = null;
    assistant.hooks.makeError = "This skill cannot be used: no weapon.";
    expect(failure(await tools.callTool("create_build", input))).toBe(
      "This skill cannot be used: no weapon.",
    );
    expect(assistant.notices).toEqual([]);
  });
});

describe("copy_build", () => {
  it("copies the open build under a new name and does not open the copy", async () => {
    const { tools, assistant } = setup();
    const r = ok(await tools.callTool("copy_build", {}));
    expect(r.copied).toEqual({ from: "b1", id: "b4", name: "Test build (copy)" });
    ok(await tools.callTool("copy_build", { id: "b2", name: "Mine" }));
    expect(assistant.calls).toEqual(["copy:b1", "copy:b2"]);
    expect(assistant.handle.openId()).toBe("b1");
  });

  it("refuses an unknown id, a long name and busy", async () => {
    const { tools, assistant } = setup();
    expect(failure(await tools.callTool("copy_build", { id: "zz" }))).toContain('no build with the id "zz"');
    expect(failure(await tools.callTool("copy_build", { name: "x".repeat(61) }))).toContain("1 to 60");
    assistant.hooks.busy = "A search is running.";
    expect(failure(await tools.callTool("copy_build", {}))).toContain("Busy");
    expect(assistant.calls).toEqual([]);
  });
});

describe("apply_proposal", () => {
  /** A proposal that adds 103 (and so a node of the tree) to the build. */
  function withProposal(kinds: ("safe" | "balanced" | "bold")[] = []) {
    const fake = fakeOptimise("proposal");
    const assistant = fakeAssistant();
    const deps = fakeDeps({ assistant, optimise: fake.handle });
    const graph = toolGraph();
    const base = deps.build();
    if (!base) throw new Error("no build");
    const state = allocateNodes(graph, base, [idx(graph, 103)]);
    fake.proposal.value = {
      result: { state, stats: baseNumbers(), baseStats: baseNumbers() } as SearchResult,
      added: [idx(graph, 103)],
      removed: [],
      empty: false,
      goal: "damage",
      base,
      limits: { passive: 6, ascendancy: 0 },
      filled: null,
    } as Proposal;
    if (kinds.length > 1) {
      fake.candidates.value = kinds.map((kind) => ({ kind, goal: 10, other: 1, checked: true }));
      fake.chosenKind.value = kinds[0] ?? null;
    }
    fake.hooks.onApply = () => assistant.hooks.applied(state);
    return { fake, assistant, deps, tools: createTools(deps) };
  }

  it("saves a version, applies the proposal, waits for the engine and shows the notice", async () => {
    const { tools, assistant, fake } = withProposal();
    const r = ok(await tools.callTool("apply_proposal", {}));
    expect(assistant.calls).toEqual(["save:b1", "settle", "announce:changed"]);
    expect(fake.calls).toEqual(["apply"]);
    expect(assistant.notices).toEqual([
      { kind: "changed", id: "b1", name: "Test build", rev: 1, parts: ["1 node added"] },
    ]);
    expect(r.applied).toBe(true);
    expect(r.changed).toEqual(["1 node added"]);
    expect(r.numbers.TotalDPS).toBe(1000);
  });

  it("chooses another proposal by id or number first", async () => {
    const byId = withProposal(["safe", "balanced", "bold"]);
    ok(await byId.tools.callTool("apply_proposal", { proposal: "bold" }));
    expect(byId.fake.calls).toEqual(["choose:bold", "apply"]);
    const byNumber = withProposal(["safe", "balanced", "bold"]);
    ok(await byNumber.tools.callTool("apply_proposal", { proposal: "2" }));
    expect(byNumber.fake.calls).toEqual(["choose:balanced", "apply"]);
    const unknown = withProposal(["safe", "balanced", "bold"]);
    expect(failure(await unknown.tools.callTool("apply_proposal", { proposal: "9" }))).toContain(
      "safe (1), balanced (2), bold (3)",
    );
    expect(unknown.assistant.calls).toEqual([]);
  });

  it("says that every part is switched off, and saves no version, when the composed tree equals the build", async () => {
    const { tools, assistant, fake } = withProposal();
    fake.shownOverride.value = { added: [], removed: [] };
    fake.composedOverride.value = fake.proposal.value?.base ?? null;
    const r = ok(await tools.callTool("apply_proposal", {}));
    expect(r.applied).toBe(false);
    expect(r.note).toContain("switched off");
    expect(assistant.calls).toEqual([]);
    expect(assistant.notices).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("waits for a running check of another proposal before it chooses the one asked for", async () => {
    const { tools, fake } = withProposal(["safe", "balanced", "bold"]);
    fake.choosing.value = true;
    setTimeout(() => {
      fake.choosing.value = false;
    }, 100);
    const r = ok(await tools.callTool("apply_proposal", { proposal: "bold" }));
    expect(r.applied).toBe(true);
    expect(r.proposal).toBe("bold");
    expect(fake.calls).toEqual(["choose:bold", "apply"]);
  });

  it("does not report a click of the player as the proposal when the build changed while it saved", async () => {
    const { tools, assistant, fake } = withProposal();
    const save = assistant.handle.saveVersion;
    assistant.handle.saveVersion = async (id) => {
      fake.phase.value = "closed";
      return save(id);
    };
    expect(failure(await tools.callTool("apply_proposal", {}))).toContain("changed meanwhile");
    expect(fake.calls).toEqual([]);
    expect(assistant.notices).toEqual([]);
  });

  it("refuses without a proposal, without a build and while busy; writes nothing", async () => {
    const none = setup();
    expect(failure(await none.tools.callTool("apply_proposal", {}))).toContain("no proposal");
    const noBuild = withProposal();
    noBuild.assistant.hooks.ready = false;
    expect(failure(await noBuild.tools.callTool("apply_proposal", {}))).toContain(
      "No build with numbers is open",
    );
    const busy = withProposal();
    busy.assistant.hooks.busy = "A search of the player is running.";
    expect(failure(await busy.tools.callTool("apply_proposal", {}))).toContain("Busy");
    for (const s of [none, noBuild, busy]) {
      expect(s.assistant.calls).toEqual([]);
      expect(s.assistant.notices).toEqual([]);
    }
  });

  it("applies nothing for an empty proposal and saves no version", async () => {
    const { tools, assistant, fake } = withProposal();
    const p = fake.proposal.value;
    if (p) fake.proposal.value = { ...p, empty: true };
    const r = ok(await tools.callTool("apply_proposal", {}));
    expect(r.applied).toBe(false);
    expect(assistant.calls).toEqual([]);
    expect(fake.calls).toEqual([]);
  });
});

describe("update_build", () => {
  const withMade = (extra: Partial<MadeBuild> = {}) => setup({ made: { ...made, ...extra } });

  it("changes the name after saving a version and shows the notice", async () => {
    const { tools, assistant } = setup();
    const r = ok(await tools.callTool("update_build", { name: "Better name" }));
    expect(assistant.calls).toEqual(["save:b1", "rename:b1", "settle", "announce:changed"]);
    expect(assistant.notices[0]).toMatchObject({ kind: "changed", id: "b1", name: "Better name", rev: 1 });
    expect(r.changed).toEqual(["renamed from 'Test build'"]);
    expect(r.refused).toEqual([]);
  });

  it("adds and removes nodes: checks the tree with the engine first, then saves, applies and answers the numbers", async () => {
    const { tools, assistant, deps } = setup();
    const graph = toolGraph();
    const r = ok(await tools.callTool("update_build", { addNodes: [104], removeNodes: [102] }));
    // removing 102 takes nothing else; adding 104 brings 102 and 103 back on the way
    expect(assistant.calls.slice(0, 4)).toEqual(["verify", "save:b1", "applyTree", "settle"]);
    expect(deps.build()?.allocated.has(idx(graph, 104))).toBe(true);
    expect(r.changed[0]).toContain("added");
    expect(r.numbers.Life).toBe(500);
    expect(assistant.notices).toHaveLength(1);
  });

  it("takes an attribute choice for an attribute node", async () => {
    const { tools, deps } = setup();
    const graph = toolGraph();
    ok(
      await tools.callTool("update_build", {
        addNodes: [301],
        attributes: [{ nodeId: 301, attribute: "dexterity" }],
      }),
    );
    expect(deps.build()?.attributes.get(idx(graph, 301))).toBe("dexterity");
  });

  it("does not write a tree the rules or the engine refuse, and says why", async () => {
    const { tools, assistant, deps } = setup();
    const before = deps.build();
    const rules = ok(
      await tools.callTool("update_build", { addNodes: [401], removeNodes: [999], name: "Kept" }),
    );
    expect(rules.refused).toHaveLength(1);
    expect(rules.refused[0].reason).toContain("no node 999");
    expect(rules.changed).toEqual(["renamed from 'Test build'"]);
    const island = ok(await tools.callTool("update_build", { addNodes: [401] }));
    expect(island.refused[0].reason).toContain("cannot be connected");
    const notHeld = ok(await tools.callTool("update_build", { removeNodes: [201] }));
    expect(notHeld.refused[0].reason).toContain("does not hold");
    assistant.hooks.verifyError = "Spirit would be negative.";
    const engine = ok(await tools.callTool("update_build", { addNodes: [201] }));
    expect(engine.refused[0].reason).toContain("Spirit would be negative.");
    expect(assistant.calls.filter((c) => c === "applyTree")).toEqual([]);
    expect(deps.build()).toBe(before);
  });

  it("a refused change alone writes no notice and no version", async () => {
    const { tools, assistant } = setup();
    assistant.hooks.verifyError = "No.";
    const r = ok(await tools.callTool("update_build", { addNodes: [201] }));
    expect(r.changed).toEqual([]);
    expect(r.note).toBe("Nothing was changed.");
    expect(assistant.versions).toEqual([]);
    expect(assistant.notices).toEqual([]);
  });

  it("refuses a level that gives fewer points than the tree spends", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => 101 + i);
    const graph = buildGraph(
      makeTree({
        classes: [{ name: "Tester", ascendancies: [] }],
        nodes: [{ id: 1, start: [0], name: "START" }, ...ids.map((id) => ({ id, name: `Chain ${id}` }))],
        edges: [[1, 101], ...ids.slice(1).map((id, i) => [101 + i, id] as [number, number])],
      }),
    );
    const build = allocateNodes(
      graph,
      createBuild(0, 40),
      ids.map((id) => idx(graph, id)),
    );
    const low = pointsOf(graph, { ...build, level: 1 });
    expect(low.passive.used).toBeGreaterThan(low.passive.max);
    const { tools, assistant } = setup({ graph, build });
    const r = ok(await tools.callTool("update_build", { level: 1 }));
    expect(r.refused[0].reason).toContain("Remove nodes first or choose a higher level");
    expect(assistant.calls).toEqual(["settle"]);
  });

  it("changes the level and the main skill through the session functions, in that order", async () => {
    const { tools, assistant } = withMade();
    const r = ok(await tools.callTool("update_build", { level: 50, mainSkill: "other skill" }));
    expect(assistant.calls.filter((c) => /^set[A-Z]/.test(c))).toEqual(["setLevel:50", "setSkill:other"]);
    expect(assistant.calls.filter((c) => c.startsWith("save"))).toEqual(["save:b1"]);
    expect(r.changed).toEqual(["level 40 to 50", "main skill Test Skill to Other Skill"]);
    expect(assistant.notices).toHaveLength(1);
  });

  it("changes gear and left-out support gems, and names the gems when one is unknown", async () => {
    const { tools, assistant } = withMade();
    const r = ok(await tools.callTool("update_build", { gearTier: "strong", leaveOutSupports: ["gem one"] }));
    expect(assistant.calls.filter((c) => /^set[A-Z]/.test(c))).toEqual([
      "setGearTier:strong",
      "setSupports:s1",
    ]);
    expect(r.changed).toEqual(["gear typical to strong", "support gems chosen again without 1 gem"]);
    const bad = ok(await tools.callTool("update_build", { leaveOutSupports: ["Nope"] }));
    expect(bad.refused[0].reason).toContain("Valid names: Gem One.");
  });

  it("reads the made build again after a new main skill replaced its support gems", async () => {
    const live: MadeBuild = { ...made };
    const { tools, assistant } = setup({ made: live });
    const setSkill = assistant.handle.setSkill;
    assistant.handle.setSkill = async (id) => {
      live.supportChoices = [{ id: "s2", name: "Gem Two", leftOut: false }];
      return setSkill(id);
    };
    const r = ok(
      await tools.callTool("update_build", { mainSkill: "other skill", leaveOutSupports: ["gem two"] }),
    );
    expect(assistant.calls.filter((c) => /^set[A-Z]/.test(c))).toEqual(["setSkill:other", "setSupports:s2"]);
    expect(r.refused).toEqual([]);
  });

  it("does not write a node change built on a tree the player changed while it saved", async () => {
    const { tools, assistant, deps } = withMade();
    const graph = toolGraph();
    const base = deps.build() as ReturnType<typeof createBuild>;
    const other = allocateNodes(graph, base, [idx(graph, 103)]);
    const save = assistant.handle.saveVersion;
    assistant.handle.saveVersion = async (id) => {
      assistant.hooks.applied(other);
      return save(id);
    };
    const r = ok(await tools.callTool("update_build", { addNodes: [103] }));
    expect(r.refused[0].reason).toContain("changed meanwhile");
    expect(assistant.calls).not.toContain("applyTree");
  });

  it("says that gear, gems and helper skills need a made build", async () => {
    const { tools, assistant } = setup();
    const r = ok(await tools.callTool("update_build", { gearTier: "strong", leaveOutHelperSkills: ["x"] }));
    expect(r.refused.map((x: { part: string }) => x.part)).toEqual(["gearTier", "leaveOutHelperSkills"]);
    expect(assistant.calls).toEqual(["settle"]);
  });

  it("does not write a part the engine refuses, keeps the others and says why", async () => {
    const { tools, assistant } = withMade();
    assistant.hooks.refuse = "This skill cannot be used with that gear: no weapon.";
    const r = ok(await tools.callTool("update_build", { gearTier: "strong", name: "Renamed" }));
    expect(r.refused).toEqual([
      { part: "gearTier", reason: "This skill cannot be used with that gear: no weapon." },
    ]);
    expect(r.changed).toEqual(["renamed from 'Test build'"]);
  });

  it("asks for something to change, refuses without a build and while busy", async () => {
    const { tools, assistant } = setup();
    expect(failure(await tools.callTool("update_build", {}))).toContain("Say what to change");
    assistant.hooks.ready = false;
    expect(failure(await tools.callTool("update_build", { name: "x" }))).toContain(
      "No build with numbers is open",
    );
    assistant.hooks.ready = true;
    assistant.hooks.busy = "The leveling guide of the player is being made.";
    expect(failure(await tools.callTool("update_build", { name: "x" }))).toContain("Busy");
    expect(assistant.calls).toEqual([]);
  });

  it("stops writing when the open build changes meanwhile", async () => {
    const { tools, assistant } = withMade();
    const original = assistant.handle.setGearTier;
    assistant.handle.setGearTier = async (tier) => {
      const r = await original(tier);
      await assistant.handle.open("b2");
      return r;
    };
    const r = ok(await tools.callTool("update_build", { gearTier: "strong", name: "Late" }));
    expect(r.refused.at(-1).part).toBe("the rest");
    expect(assistant.calls).not.toContain("rename:b1");
    expect(assistant.calls).not.toContain("rename:b2");
  });
});

describe("set_unique", () => {
  const withUniques = () => {
    const uniques = fakeUniques({ kind: "ready", fingerprint: "fp", findings: fakeFindings() });
    return { uniques, ...setup({ made, uniques: uniques.handle }) };
  };

  it("saves a version, wears the item, answers the new numbers and shows the notice", async () => {
    const { tools, assistant } = withUniques();
    const r = ok(await tools.callTool("set_unique", { slot: "Helmet", name: "item a" }));
    // the findings spell the name as the engine does
    expect(assistant.calls).toEqual(["save:b1", "setUnique:Helmet:Item A", "settle", "announce:changed"]);
    expect(assistant.notices[0]).toMatchObject({
      kind: "changed",
      id: "b1",
      rev: 1,
      parts: ["Item A worn in Helmet"],
    });
    expect(r.changed).toEqual(["Item A worn in Helmet"]);
    expect(r.numbers.Life).toBe(500);
    expect(r.wears).toEqual([]);
  });

  it("takes the item in a place off with name null, and says so when nothing is worn there", async () => {
    const { tools, assistant, uniques } = withUniques();
    const none = ok(await tools.callTool("set_unique", { slot: "Belt", name: null }));
    expect(none.changed).toEqual([]);
    expect(assistant.calls).toEqual([]);
    uniques.worn.push({
      slot: "Belt",
      name: "Worn Item",
      base: "B",
      levelRequirement: 1,
      worn: true,
      notCalculated: [],
      grantsSkill: null,
    });
    const r = ok(await tools.callTool("set_unique", { slot: "Belt", name: null }));
    expect(assistant.calls).toEqual(["save:b1", "setUnique:Belt:off", "settle", "announce:changed"]);
    expect(r.changed).toEqual(["Worn Item taken off in Belt"]);
  });

  it("changes nothing when the item is worn there already", async () => {
    const { tools, assistant, uniques } = withUniques();
    uniques.worn.push({
      slot: "Helmet",
      name: "Item A",
      base: "B",
      levelRequirement: 1,
      worn: true,
      notCalculated: [],
      grantsSkill: null,
    });
    const r = ok(await tools.callTool("set_unique", { slot: "Helmet", name: "Item A" }));
    expect(r.changed).toEqual([]);
    expect(assistant.calls).toEqual([]);
  });

  it("passes a name the findings do not know on, and gives the engine's refusal as the sentence", async () => {
    const { tools, assistant } = withUniques();
    assistant.hooks.refuse = "There is no unique item called Nothing.";
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet", name: "Nothing" }))).toBe(
      "There is no unique item called Nothing.",
    );
    expect(assistant.calls).toEqual(["save:b1", "setUnique:Helmet:Nothing"]);
    expect(assistant.notices).toEqual([]);
  });

  it("checks the input: a known slot, a name or null", async () => {
    const { tools } = withUniques();
    expect(failure(await tools.callTool("set_unique", { slot: "Pocket", name: "x" }))).toMatch(/one of/);
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet" }))).toMatch(/"name" is missing/);
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet", name: 3 }))).toMatch(/string/);
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet", name: "  " }))).toMatch(
      /Name the item/,
    );
  });

  it("refuses a build with its own items, a busy app and a build without numbers", async () => {
    const own = setup({ uniques: fakeUniques().handle });
    expect(failure(await own.tools.callTool("set_unique", { slot: "Helmet", name: "x" }))).toMatch(
      /own items/,
    );
    const { tools, assistant } = withUniques();
    assistant.hooks.busy = "The unique items are being measured.";
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet", name: "x" }))).toMatch(
      /Busy: .*measured/,
    );
    assistant.hooks.busy = null;
    assistant.hooks.ready = false;
    expect(failure(await tools.callTool("set_unique", { slot: "Helmet", name: "x" }))).toMatch(
      /No build with numbers/,
    );
    expect(assistant.calls).toEqual([]);
  });

  it("describes what it does without a word about deleting", () => {
    const info = withUniques()
      .tools.listTools()
      .find((t) => t.name === "set_unique");
    expect(info?.description).toMatch(/previous state is saved first/);
    expect(info?.description).toMatch(/Undo/);
    expect(info?.description).not.toMatch(/delet|remov/i);
  });
});
