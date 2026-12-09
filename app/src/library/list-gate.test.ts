import { describe, expect, it } from "vitest";
import { takeInList, untouchedOpenId, withList } from "./list-gate";

const later = () => {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

const engine = { version: 1, xml: "<x/>", code: "c" };

/** Two entries of version "v": "a" untouched, "b" with the default name, a stored tree and no engine part. */
function fakeLibrary() {
  let active = "a";
  const trees: Record<string, unknown> = { a: { nodes: [] }, b: { nodes: [1, 2, 3] } };
  const engines: Record<string, unknown> = {};
  return {
    open: (id: string) => {
      active = id;
    },
    setEngine: (id: string) => {
      engines[id] = engine;
    },
    index: () => ({
      version: 1 as const,
      nextId: 3,
      active: { v: active },
      entries: [
        { id: "a", name: "My build", gameVersion: "v" },
        { id: "b", name: "My build", gameVersion: "v" },
      ] as never,
    }),
    activeId: () => active,
    readTree: async (id: string) => trees[id],
    readEngine: async (id: string) => engines[id],
  };
}

describe("the list lock", () => {
  it("runs jobs one after another and passes each result through", async () => {
    const first = later();
    const order: string[] = [];
    const one = withList(async () => {
      await first.promise;
      order.push("one");
      return 1;
    });
    const two = withList(async () => {
      order.push("two");
      return 2;
    });
    await Promise.resolve();
    expect(order).toEqual([]);
    first.release();
    expect(await two).toBe(2);
    expect(await one).toBe(1);
    expect(order).toEqual(["one", "two"]);
  });

  it("goes on after a failed job", async () => {
    const failed = withList(async () => {
      throw new Error("boom");
    });
    const check = expect(failed).rejects.toThrow("boom");
    expect(await withList(async () => "next")).toBe("next");
    await check;
  });
});

describe("taking an entry for a new build", () => {
  it("takes it when its build is still the session's", async () => {
    let taken = false;
    await takeInList(
      () => true,
      async () => {
        taken = true;
      },
    );
    expect(taken).toBe(true);
  });

  it("takes none when an open of another build replaced its build while it waited for the lock", async () => {
    // review of the race fix (9 December): the open replaces the session's build inside the lock (reopen)
    let current = true;
    const stored = later();
    const opening = withList(async () => {
      await stored.promise;
      current = false;
    });
    let taken = false;
    const take = takeInList(
      () => current,
      async () => {
        taken = true;
      },
    );
    stored.release();
    await opening;
    await take;
    expect(taken).toBe(false);
  });
});

describe("the untouched open entry", () => {
  it("answers the id of an open entry with the default name, no node and no engine part", async () => {
    const library = fakeLibrary();
    expect(await untouchedOpenId(library, "v", () => 0)).toBe("a");
    expect(await untouchedOpenId(library, "v", () => 4)).toBeNull();
    library.setEngine("a");
    expect(await untouchedOpenId(library, "v", () => 0)).toBeNull();
  });

  it("judges the entry the library names on its stored tree, also while the screen still shows an empty build", async () => {
    const library = fakeLibrary();
    library.open("b");
    expect(await untouchedOpenId(library, "v", () => 0)).toBeNull();
  });

  it("inside the lock judges the build an open in progress ends with, not the one before it", async () => {
    // desktop test of 9 December: create_build landed while another build was being opened
    const library = fakeLibrary();
    const stored = later();
    const opening = withList(async () => {
      await stored.promise;
      library.open("b");
    });
    const judged = withList(() => untouchedOpenId(library, "v", () => 0));
    stored.release();
    await opening;
    expect(await judged).toBeNull();
  });
});
