import { describe, expect, it } from "vitest";
import { fakeCheckSlot, fakeDeps, fakeItemCheck } from "./fakes";
import { createTools } from "./index";
import type { ToolDeps } from "./types";

const call = async (deps: ToolDeps, input: unknown) => createTools(deps).callTool("check_item", input);

describe("check_item", () => {
  it("is read-only and tells the model to pass the text on unchanged and never to invent it", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "check_item");
    expect(info?.annotations?.readOnlyHint).toBe(true);
    expect(info?.annotations?.destructiveHint).toBe(false);
    expect(info?.description).toMatch(/Ctrl\+C/);
    expect(info?.description).toMatch(/Never invent item text/);
    expect(info?.description).toMatch(/come from the engine/);
    expect(info?.inputSchema.required).toEqual(["text"]);
  });

  it("checks the schema: text is needed, at most 10,000 characters, slot is one of the ten places", async () => {
    const deps = fakeDeps({ checkItem: async () => fakeItemCheck() });
    expect((await call(deps, {})).ok).toBe(false);
    expect((await call(deps, { text: "x".repeat(10001) })).ok).toBe(false);
    expect((await call(deps, { text: "x", slot: "Jewel Socket" })).ok).toBe(false);
    expect((await call(deps, { text: "x", slot: "Ring 2" })).ok).toBe(true);
  });

  it("answers each place with verdict, numbers, and the sentences of the foot", async () => {
    const asked: Array<[string, string | undefined]> = [];
    const deps = fakeDeps({
      made: { gearTier: "typical" } as never,
      dataNote: "Invented note.",
      checkItem: async (text, slot) => {
        asked.push([text, slot]);
        return fakeItemCheck({
          slots: [
            fakeCheckSlot({
              resistancesAfter: [{ element: "Fire", total: 52, cap: 75 }],
              notCalculated: ["Tester's whimsy grants nothing at all"],
              grantsSkill: "Test Bolt",
            }),
          ],
        });
      },
    });
    const a = await call(deps, { text: "Item text", slot: "Ring 1" });
    expect(asked).toEqual([["Item text", "Ring 1"]]);
    if (!a.ok) throw new Error(a.error);
    const r = a.result as Record<string, unknown>;
    expect(r.item).toEqual({ name: "Tester's Find", base: "Test Ring", rarity: "RARE" });
    expect(r.basis).toBe("assumed gear, level 40, tier typical");
    expect(r.dataNote).toBe("Invented note.");
    const slots = r.slots as Array<Record<string, unknown>>;
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({
      slot: "Ring 1",
      replaces: { name: "Tester's Band", assumed: false },
      verdict: "better",
      damage: { before: 1000, after: 1100, changePercent: 10 },
      totalEhp: { before: 2000, after: 2000, changePercent: 0 },
      resistances: [{ element: "Fire", before: 75, after: 52, cap: 75 }],
      grantsSkill: "Test Bolt",
      notCalculated: ["Tester's whimsy grants nothing at all"],
      damageKind: null,
    });
    expect(r.assumptions).toEqual([
      "Compared with the assumed gear of this build: level 40, Typical gear. Your own gear may be weaker or stronger.",
      "This check changes nothing in your build.",
    ]);
  });

  it("names the build's own items as the basis", async () => {
    const deps = fakeDeps({ checkItem: async () => fakeItemCheck({ ownItems: true }) });
    const a = await call(deps, { text: "x" });
    if (!a.ok) throw new Error(a.error);
    expect(a.result).toMatchObject({
      basis: "own items",
      assumptions: ["Compared with the items this build wears.", "This check changes nothing in your build."],
    });
  });

  it("turns a refusal of the engine into a ToolError with its sentence", async () => {
    const deps = fakeDeps({
      checkItem: async () => {
        throw new Error("Identify this item first: an unidentified item has no lines to measure.");
      },
    });
    const a = await call(deps, { text: "x" });
    expect(a).toEqual({
      ok: false,
      error: "Identify this item first: an unidentified item has no lines to measure.",
    });
  });

  it("says the sentence of the pool while Optimise runs", async () => {
    const deps = fakeDeps({
      checkItem: async () => {
        throw new Error("Wait until Optimise has finished, then check the item.");
      },
    });
    const a = await call(deps, { text: "x" });
    expect(a).toEqual({ ok: false, error: "Wait until Optimise has finished, then check the item." });
  });

  it("refuses without a build and waits for a build in the making", async () => {
    const check = async () => fakeItemCheck();
    expect((await call(fakeDeps({ stats: null, checkItem: check }), { text: "x" })).ok).toBe(false);
    const making = await call(fakeDeps({ buildSettled: async () => false, checkItem: check }), { text: "x" });
    expect(making.ok).toBe(false);
  });

  it("cuts long notCalculated lists and keeps the answer under the limit", async () => {
    const heavy = Array.from({ length: 30 }, () => "x".repeat(500));
    const deps = fakeDeps({
      checkItem: async () =>
        fakeItemCheck({
          slots: [
            fakeCheckSlot({ notCalculated: heavy }),
            fakeCheckSlot({ slot: "Ring 2", notCalculated: heavy }),
          ],
        }),
    });
    const a = await call(deps, { text: "x" });
    if (!a.ok) throw new Error(a.error);
    const slots = (a.result as { slots: Array<{ notCalculated: string[]; notCalculatedMore?: number }> })
      .slots;
    for (const s of slots) {
      expect(s.notCalculated.length).toBeLessThan(30);
      expect(s.notCalculated.every((l) => l.length <= 240)).toBe(true);
      expect(s.notCalculatedMore).toBe(30 - s.notCalculated.length);
    }
    expect(JSON.stringify(a.result).length).toBeLessThan(20000);
  });
});
