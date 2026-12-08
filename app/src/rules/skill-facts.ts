import { sha256Hex } from "../engine/files";

/**
 * Skills whose damage figure assumes something the data does not say: one hand-written sentence per skill, in own words,
 * one file per game version (loaded like the campaign facts, never another version's). The fixed rule "best build for a
 * class" sets these skills aside as needing preparation. Skills are named as Path of Building 2 names them.
 * Every file of the folder counts, in the order of its name: a new game version is a new file there and nothing else,
 * the same folder the engine test reads when it asks for a file of the pinned tree version.
 */
const FILES: readonly string[] = Object.entries(
  import.meta.glob<string>("./skill-facts/*.json", { query: "?raw", import: "default", eager: true }),
)
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([, text]) => text);

/**
 * What a skill needs of another skill the player uses on their own: the PoB2 skill type names the triggering skill must all
 * carry ("Fire", "Spell") and the verb the guide uses for it. The engine chooses the skill by measurement.
 */
export type SkillNeeds = {
  types: string[];
  verb: "cast" | "use";
};

export type SkillFact = {
  /** The skill's name as Path of Building 2 has it. */
  skill: string;
  /** What the figure assumes, one sentence. */
  statement: string;
  source: string;
  /** Optional: the skill needs another skill; the planner chooses it and puts it into the build and the guide. */
  needs?: SkillNeeds;
};

/** What the figure assumes of a Support Gem: one sentence; the planner keeps such a gem out of the trigger skill's sockets. */
export type SupportFact = {
  /** The Support Gem's name as Path of Building 2 has it. */
  support: string;
  statement: string;
  source: string;
};

export type SkillFactsFile = {
  gameVersion: string;
  /** The tree version as Path of Building 2 names it; ties the file to the rules. */
  treeVersion: string;
  /** The day the sentences were written (YYYY-MM-DD). */
  checked: string;
  facts: SkillFact[];
  /** Optional: Support Gems whose gain the figure counts although the game does not give it in every build. */
  supports?: SupportFact[];
};

export type SkillFactsPack = {
  file: SkillFactsFile;
  /** The first 16 hex characters of the SHA-256 of the file's exact text. */
  factsId: string;
};

/** The exact text of every stored file (for the test of their form). */
export const skillFactsFileTexts = (): readonly string[] => FILES;

const versionParts = (version: string): number[] => version.split(".").map(Number);

function newer(a: string, b: string): boolean {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** The sentences for a tree version as Path of Building 2 names it ("0_5"): the newest game version's file with that tree, or null. */
export async function skillFactsPack(
  treeVersion: string | null,
  texts: readonly string[] = FILES,
): Promise<SkillFactsPack | null> {
  if (treeVersion === null) return null;
  let best: { text: string; file: SkillFactsFile } | null = null;
  for (const text of texts) {
    const file = JSON.parse(text) as SkillFactsFile;
    if (file.treeVersion !== treeVersion) continue;
    if (best === null || newer(file.gameVersion, best.file.gameVersion)) best = { text, file };
  }
  if (best === null) return null;
  const factsId = (await sha256Hex(new TextEncoder().encode(best.text))).slice(0, 16);
  return { file: best.file, factsId };
}
