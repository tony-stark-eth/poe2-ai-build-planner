import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rulesIdOf, rulesPack, skillRulesPack } from "./rules-pack";

const pin = { commit: "c".repeat(40), upstream: { commit: "b".repeat(40) } };
const text = '{"levels":{"maxLevel":7},"list":[1,2,3]}';

describe("the rules pack", () => {
  it("names the pinned commit and its upstream base", async () => {
    const pack = await rulesPack(text, pin);
    expect(pack.pob).toEqual({ commit: pin.commit, baseCommit: pin.upstream.commit });
    expect(pack.rules).toEqual({ levels: { maxLevel: 7 }, list: [1, 2, 3] });
  });

  it("has an id of 16 hex characters from the SHA-256 of the exact text", async () => {
    const pack = await rulesPack(text, pin);
    expect(pack.rulesId).toBe(createHash("sha256").update(text).digest("hex").slice(0, 16));
    expect(pack.rulesId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("has the same id for the same text and another one for another text", async () => {
    expect((await rulesPack(text, pin)).rulesId).toBe((await rulesPack(text, pin)).rulesId);
    expect(await rulesIdOf(`${text} `)).not.toBe(await rulesIdOf(text));
  });

  it("hashes the text as the engine wrote it, not as it reads back", async () => {
    const spaced = '{ "a" : 1 }';
    expect((await rulesPack(spaced, pin)).rulesId).toBe(
      createHash("sha256").update(spaced).digest("hex").slice(0, 16),
    );
  });

  it("hashes multi-byte characters as UTF-8", async () => {
    const odd = '{"name":"Ärger – ok"}';
    expect(await rulesIdOf(odd)).toBe(createHash("sha256").update(odd, "utf8").digest("hex").slice(0, 16));
  });

  it("puts a skill's rules with the pin", () => {
    expect(skillRulesPack('{"skill":"x","levels":[]}', pin)).toEqual({
      pob: { commit: pin.commit, baseCommit: pin.upstream.commit },
      skillRules: { skill: "x", levels: [] },
    });
  });

  it("rejects a text that is not JSON", async () => {
    await expect(rulesPack("not json", pin)).rejects.toThrow();
  });
});
