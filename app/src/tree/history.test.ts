import { describe, expect, it } from "vitest";
import { canRedo, canUndo, createHistory, HISTORY_LIMIT, record, redo, undo } from "./history";

describe("history", () => {
  it("undoes and redoes in order", () => {
    let h = createHistory("a");
    h = record(record(h, "b"), "c");
    expect(h.present).toBe("c");
    h = undo(undo(h));
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe("b");
  });

  it("clears redo when something new is recorded", () => {
    let h = record(record(createHistory(1), 2), 3);
    h = record(undo(h), 9);
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe(2);
  });

  it("ignores the same state and does nothing at the ends", () => {
    const h = createHistory({ n: 1 });
    expect(record(h, h.present)).toBe(h);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("keeps at most 200 earlier states", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 250; i++) h = record(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(50);
    for (let i = 0; i < 300; i++) h = undo(h);
    expect(h.present).toBe(50);
  });
});
