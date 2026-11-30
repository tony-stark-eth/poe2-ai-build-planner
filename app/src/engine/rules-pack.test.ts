import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type CampaignFile, campaignFileTexts } from "../rules/campaign";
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

  it("has no campaign facts, and says so, when the rules name no tree version or one without a file", async () => {
    for (const rules of [
      text,
      '{"gameVersion":{"latestTreeVersion":"99_9"}}',
      '{"gameVersion":null}',
      "[1]",
    ]) {
      const pack = await rulesPack(rules, pin);
      expect(pack.campaign).toBeNull();
      expect(pack.campaignId).toBeNull();
      expect(pack.campaignNote).toMatch(/^No campaign facts are stored for tree version (unknown|99_9)\./);
    }
  });

  it("adds the stored campaign facts of the rules' tree version, with their own id", async () => {
    const stored = JSON.parse(campaignFileTexts()[0] as string) as CampaignFile;
    const rules = JSON.stringify({ gameVersion: { latestTreeVersion: stored.treeVersion } });
    const pack = await rulesPack(rules, pin);
    expect(pack.campaign?.treeVersion).toBe(stored.treeVersion);
    expect(pack.campaignId).toMatch(/^[0-9a-f]{16}$/);
    expect(pack.campaignNote).toBeNull();
    expect(await rulesPack(rules, pin)).toEqual(pack);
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

describe("rulesPack and the note about the data", () => {
  it("carries the note of the pin and leaves the key out without one", async () => {
    expect(await rulesPack(text, { ...pin, dataNote: "Invented note." })).toMatchObject({
      dataNote: "Invented note.",
    });
    expect(Object.keys(await rulesPack(text, pin))).not.toContain("dataNote");
  });
});
