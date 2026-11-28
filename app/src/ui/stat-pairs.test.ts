import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { changedRows } from "./stat-pairs";

describe("changed rows", () => {
  it("lists only the rows whose shown value changed, DPS and EHP first", () => {
    const before = statsOf({ TotalDPS: 1000, TotalEHP: 2000, Life: 500, Mana: 100, FireResist: 75 });
    const after = statsOf({ TotalDPS: 1032, TotalEHP: 1900, Life: 650, Mana: 100, FireResist: 75 });
    const rows = changedRows(before, after);
    expect(rows.map((r) => r.key)).toEqual(["TotalDPS", "TotalEHP", "Life"]);
    expect(rows[0]).toMatchObject({ before: "1,000", after: "1,032", change: "+3.2 %", direction: "gain" });
    expect(rows[1]).toMatchObject({ change: "-5.0 %", direction: "loss" });
  });

  it("adds the unit and leaves out the per cent when there is no old value above zero", () => {
    const rows = changedRows(statsOf({ FireResist: 0, Life: null }), statsOf({ FireResist: 30, Life: 10 }));
    expect(rows.find((r) => r.key === "FireResist")).toMatchObject({ after: "30%", change: null });
    expect(rows.find((r) => r.key === "Life")).toMatchObject({ before: "-", after: "10", direction: "same" });
  });

  it("shows no per cent for a change of 1,000 % or more, only below it", () => {
    const rows = changedRows(
      statsOf({ Life: 1, Mana: 100, TotalDPS: 100 }),
      statsOf({ Life: 1536, Mana: 1100, TotalDPS: 1099 }),
    );
    expect(rows.find((r) => r.key === "Life")).toMatchObject({
      before: "1",
      after: "1,536",
      change: null,
      direction: "gain",
    });
    expect(rows.find((r) => r.key === "Mana")).toMatchObject({ change: null });
    expect(rows.find((r) => r.key === "TotalDPS")).toMatchObject({ change: "+999.0 %" });
  });

  it("ignores changes below what is shown", () => {
    expect(changedRows(statsOf({ TotalDPS: 1000.1 }), statsOf({ TotalDPS: 1000.3 }))).toEqual([]);
  });
});
