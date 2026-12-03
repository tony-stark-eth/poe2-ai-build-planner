import { describe, expect, it } from "vitest";
import { createPriceStore } from "./price-store";

const good = {
  format: 2,
  league: { id: "t", name: "Test league" },
  currencies: [{ id: "o", name: "Test Orb" }],
  dataTime: "2026-12-11T12:00:00Z",
  items: [["Testblade", "Invented Sword", 3, 0]],
};

describe("price store", () => {
  it("asks once per start", async () => {
    let calls = 0;
    const store = createPriceStore(async () => {
      calls++;
      return good;
    });
    await Promise.all([store.ensure(), store.ensure()]);
    await store.ensure();
    expect(calls).toBe(1);
    expect(typeof store.state.value).toBe("object");
  });
  it("a failed request may be asked again at the next showing", async () => {
    let calls = 0;
    const store = createPriceStore(async () => {
      calls++;
      return calls === 1 ? null : good;
    });
    await store.ensure();
    expect(store.state.value).toBe("none");
    await store.ensure();
    expect(calls).toBe(2);
    expect(typeof store.state.value).toBe("object");
  });
  it("an invalid file is none", async () => {
    const store = createPriceStore(async () => ({ ...good, format: 9 }));
    await store.ensure();
    expect(store.state.value).toBe("none");
  });
  it("a thrown fetch is none", async () => {
    const store = createPriceStore(async () => {
      throw new Error("offline");
    });
    await store.ensure();
    expect(store.state.value).toBe("none");
  });
});
