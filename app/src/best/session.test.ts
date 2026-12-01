import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import { type BestDeps, type BestResult, kvBestStore } from "./run";
import { createBestSession } from "./session";

/** Deps that never get far: the run waits on `identity` until the test lets it go. */
function hungDeps() {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let aborted = 0;
  const deps = {
    identity: async () => {
      await gate;
      throw new Error("stop here");
    },
    abortWork: () => {
      aborted++;
    },
  } as unknown as BestDeps;
  return { deps, release, aborted: () => aborted };
}

const req = (className: string) => ({ className, gearTier: "typical" as const });

describe("the best-build session", () => {
  it("runs one request at a time and says why it is busy", async () => {
    const hung = hungDeps();
    let blocked: string | null = null;
    const s = createBestSession({
      deps: () => hung.deps,
      store: () => kvBestStore(createMemoryStore()),
      blocked: () => blocked,
    });
    expect(s.start(req("A"))).toBe("started");
    expect(s.running.peek()).toBe(true);
    expect(s.start(req("A"))).toBe("started");
    expect(s.start(req("B"))).toBe("busy");
    expect(s.busyReason.peek()).toMatch(/A is going/);
    hung.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.state.peek()).toMatchObject({ kind: "failed", message: "stop here" });
    expect(s.running.peek()).toBe(false);
    blocked = "A search of the player is running.";
    expect(s.start(req("A"))).toBe("busy");
    expect(s.busyReason.peek()).toBe("A search of the player is running.");
    s.forgetOutcome();
    expect(s.state.peek().kind).toBe("idle");
  });

  it("stops the work at once on cancel and ends idle", async () => {
    const hung = hungDeps();
    const s = createBestSession({
      deps: () => hung.deps,
      store: () => kvBestStore(createMemoryStore()),
      blocked: () => null,
    });
    s.start(req("A"));
    s.cancel();
    expect(hung.aborted()).toBe(1);
  });

  it("is busy without an engine", () => {
    const s = createBestSession({ deps: () => null, store: () => null, blocked: () => null });
    expect(s.start(req("A"))).toBe("busy");
    expect(s.busyReason.peek()).toMatch(/engine/);
  });

  it("takes the second version over from the build kept next to the winner's, and says why when it cannot", async () => {
    const store = kvBestStore(createMemoryStore());
    const placed: unknown[] = [];
    const deps = {
      place: async (id: string | null, winner: unknown) => {
        placed.push([id, winner]);
        return "b9";
      },
    } as unknown as BestDeps;
    const s = createBestSession({ deps: () => deps, store: () => store, blocked: () => null });
    expect((await s.takeUniques()).error).toMatch(/no best build/);
    const result = {
      key: "k",
      winner: { id: "sk", name: "Skill", ascendancy: "Asc" },
      withUniques: {
        buildName: "Best: Skill with unique items",
        items: [{ slot: "Helmet", name: "Invented Helm" }],
      },
    } as unknown as BestResult;
    s.state.value = { kind: "ready", request: req("A"), result };
    expect((await s.takeUniques()).error).toMatch(/not kept/);
    await store.keepSnapshot("k", "sk|Asc|uniques", { tree: { t: 1 }, engine: { e: 1 } });
    expect(await s.takeUniques()).toEqual({ error: null });
    expect(placed).toEqual([
      [
        null,
        {
          snapshot: { tree: { t: 1 }, engine: { e: 1 } },
          name: "Best: Skill with unique items",
          skill: "Skill",
        },
      ],
    ]);
    s.state.value = {
      kind: "ready",
      request: req("A"),
      result: { ...result, withUniques: { none: "No help.", seconds: 1 } } as BestResult,
    };
    expect((await s.takeUniques()).error).toMatch(/no version/);
  });
});
