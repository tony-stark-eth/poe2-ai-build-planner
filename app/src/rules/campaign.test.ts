import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPAIGN_TOPICS, type CampaignFile, campaignFileTexts, campaignPack } from "./campaign";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE_KEYS = ["gameVersion", "treeVersion", "checked", "facts", "unconfirmed"];
const FACT_KEYS = ["id", "topic", "statement", "values", "source", "sourcePatch", "sourceDate"];
const GAP_KEYS = ["id", "topic", "found", "why", "source"];
const topics: readonly string[] = CAMPAIGN_TOPICS;

const sorted = (ids: string[]): string[] => [...ids].sort();

/** An invented file, so that the choice between files is tested without game data. */
const invented = (gameVersion: string, treeVersion: string): string =>
  JSON.stringify({ gameVersion, treeVersion, checked: "2000-01-01", facts: [], unconfirmed: [] });

describe("the stored campaign fact files", () => {
  const files = campaignFileTexts().map((text) => ({ text, file: JSON.parse(text) as CampaignFile }));

  it("every file of the folder is registered, under the name of its game version", () => {
    const dir = join(__dirname, "campaign");
    const names = readdirSync(dir).sort();
    expect(names).toEqual(files.map((f) => `${f.file.gameVersion}.json`).sort());
    expect(names.map((name) => readFileSync(join(dir, name), "utf8")).sort()).toEqual(
      files.map((f) => f.text).sort(),
    );
  });

  it("there is one file per game version", () => {
    const versions = files.map((f) => f.file.gameVersion);
    expect(new Set(versions).size).toBe(versions.length);
  });

  for (const { text, file } of files) {
    describe(`game version ${file.gameVersion}`, () => {
      it("names its versions and the day it was checked, with the keys in the fixed order", () => {
        expect(Object.keys(file)).toEqual(FILE_KEYS);
        expect(file.gameVersion).toMatch(/^\d+\.\d+(\.\d+)?$/);
        expect(file.treeVersion).toMatch(/^\d+_\d+$/);
        expect(file.checked).toMatch(DAY);
      });

      it("stays small", () => {
        expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(16_000);
        expect(file.facts.length).toBeLessThanOrEqual(60);
        expect(text.endsWith("\n")).toBe(true);
      });

      it("every fact has a short statement, numbers, a source and the patch and date of the source", () => {
        // A file for a new game version may start without facts: everything not yet checked against the new patch is open.
        for (const fact of file.facts) {
          expect(Object.keys(fact), fact.id).toEqual(FACT_KEYS);
          expect(topics, fact.id).toContain(fact.topic);
          expect(fact.id, fact.id).toMatch(/^[a-z]+\.[a-z0-9]+$/);
          expect(fact.id.startsWith(`${fact.topic.toLowerCase()}.`), fact.id).toBe(true);
          expect(fact.statement.length, fact.id).toBeGreaterThan(0);
          expect(fact.statement.length, fact.id).toBeLessThanOrEqual(240);
          for (const value of Object.values(fact.values)) expect(typeof value, fact.id).toBe("number");
          // a web page, or the game files of a version read with scripts/datamine (CLAUDE.md, "Data mining")
          expect(fact.source, fact.id).toMatch(/^(https:\/\/\S+|game files \d+(\.\d+)+)$/);
          expect(fact.sourcePatch.length, fact.id).toBeGreaterThan(0);
          expect(fact.sourceDate === "not shown" || DAY.test(fact.sourceDate), fact.id).toBe(true);
        }
      });

      it("every open point says what was found, why it is open and where", () => {
        for (const gap of file.unconfirmed) {
          expect(Object.keys(gap), gap.id).toEqual(GAP_KEYS);
          expect(topics, gap.id).toContain(gap.topic);
          expect(gap.id.startsWith(`${gap.topic.toLowerCase()}.`), gap.id).toBe(true);
          expect(gap.found.length, gap.id).toBeGreaterThan(0);
          expect(gap.found.length, gap.id).toBeLessThanOrEqual(300);
          expect(gap.why.length, gap.id).toBeGreaterThan(0);
          expect(gap.source, gap.id).toMatch(/^(https:\/\/\S+|game files \d+(\.\d+)+)$/);
        }
      });

      it("both lists are sorted by id and no id appears twice", () => {
        const facts = file.facts.map((f) => f.id);
        const gaps = file.unconfirmed.map((g) => g.id);
        expect(facts).toEqual(sorted(facts));
        expect(gaps).toEqual(sorted(gaps));
        expect(new Set([...facts, ...gaps]).size).toBe(facts.length + gaps.length);
      });
    });
  }
});

describe("campaignPack", () => {
  it("gives the stored file for its tree version, with the same id every time", async () => {
    const stored = JSON.parse(campaignFileTexts()[0] as string) as CampaignFile;
    const first = await campaignPack(stored.treeVersion);
    const second = await campaignPack(stored.treeVersion);
    expect(first?.campaign.treeVersion).toBe(stored.treeVersion);
    expect(first?.campaignId).toMatch(/^[0-9a-f]{16}$/);
    expect(second).toEqual(first);
  });

  it("the id follows the exact text", async () => {
    const a = await campaignPack("7_0", [invented("7.0", "7_0")]);
    const b = await campaignPack("7_0", [`${invented("7.0", "7_0")}\n`]);
    expect(a?.campaign).toEqual(b?.campaign);
    expect(a?.campaignId).not.toBe(b?.campaignId);
  });

  it("takes the newest game version of a tree version, by number and not by text", async () => {
    const texts = [invented("7.0.9", "7_0"), invented("7.0.10", "7_0"), invented("7.1", "7_1")];
    expect((await campaignPack("7_0", texts))?.campaign.gameVersion).toBe("7.0.10");
    expect((await campaignPack("7_1", texts))?.campaign.gameVersion).toBe("7.1");
  });

  it("gives nothing for a tree version without a file, and never another version's facts", async () => {
    expect(await campaignPack("7_2", [invented("7.0", "7_0")])).toBeNull();
    expect(await campaignPack(null)).toBeNull();
    expect(await campaignPack("99_9")).toBeNull();
  });
});
