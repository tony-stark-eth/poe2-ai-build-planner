import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { oddValueNotes } from "./odd-values";

describe("odd values", () => {
  it("names the keystone of the build for a Life of 1", () => {
    expect(oddValueNotes(statsOf({ Life: 1, Mana: 40 }), ["Some Keystone"])).toEqual([
      "Life is 1 because of Some Keystone.",
    ]);
  });

  it("names all keystones when there are several, and covers Mana of 0", () => {
    expect(oddValueNotes(statsOf({ Life: 1, Mana: 0 }), ["A", "B"])).toEqual([
      "Life is 1. The keystones of this build are A and B.",
      "Mana is 0. The keystones of this build are A and B.",
    ]);
  });

  it("says nothing without a keystone, without odd values or without numbers", () => {
    expect(oddValueNotes(statsOf({ Life: 1, Mana: 40 }), [])).toEqual([]);
    expect(oddValueNotes(statsOf({ Life: 500, Mana: 40 }), ["A"])).toEqual([]);
    expect(oddValueNotes(null, ["A"])).toEqual([]);
  });
});
