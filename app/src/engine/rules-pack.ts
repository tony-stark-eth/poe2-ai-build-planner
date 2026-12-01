import { type CampaignFile, campaignPack } from "../rules/campaign";
import type { JsonValue } from "../tools/schema";
import { sha256Hex } from "./files";
import type { PobManifest } from "./manifest";

/** The part of the manifest a pack names: the pinned commit of the fork and the upstream commit it is based on. */
export type PobPin = Pick<PobManifest, "commit" | "dataNote"> & {
  upstream: Pick<PobManifest["upstream"], "commit">;
};

export type PobNames = {
  /** The pinned commit of the fork the rules come from. */
  commit: string;
  /** The upstream commit that one is based on. */
  baseCommit: string;
};

/** What a consumer (a tool, the guide) gets: the rules of the pinned PoB2 commit and an id that says which rules they are. */
export type RulesPack = {
  pob: PobNames;
  rules: JsonValue;
  /** The first 16 hex characters of the SHA-256 of the exact text the engine wrote. The same data gives the same id. */
  rulesId: string;
  /**
   * The hand-curated campaign facts for the tree version of these rules (what PoB2 does not hold), or null when no file
   * is stored for it. Never the facts of another version.
   */
  campaign: CampaignFile | null;
  /** The first 16 hex characters of the SHA-256 of the fact file's exact text; null without a file. */
  campaignId: string | null;
  /** A sentence that says so when there are no campaign facts; null otherwise. */
  campaignNote: string | null;
  /** The manifest's warning about the pinned data; left out when the manifest has none. */
  dataNote?: string;
};

/** The rules of one skill with the pin they come from. */
export type SkillRulesPack = {
  pob: PobNames;
  skillRules: JsonValue;
  /**
   * Only for a skill whose fact says it needs another skill the player uses: what it needs (the types the triggering skill
   * carries, the verb) and the fact's sentence. The planner chooses that skill by measurement and puts it into the build.
   */
  needs?: { types: string[]; verb: "cast" | "use"; statement: string };
};

const pobNames = (pin: PobPin): PobNames => ({ commit: pin.commit, baseCommit: pin.upstream.commit });

/** The id of a rules text: the first 16 hex characters of its SHA-256 over the UTF-8 bytes. */
export async function rulesIdOf(text: string): Promise<string> {
  return (await sha256Hex(new TextEncoder().encode(text))).slice(0, 16);
}

/** The tree version the rules are for, as PoB2 names it (`gameVersion.latestTreeVersion`); null when the rules do not say. */
export function treeVersionOf(rules: JsonValue): string | null {
  if (rules === null || typeof rules !== "object" || Array.isArray(rules)) return null;
  const version = rules.gameVersion;
  if (version === null || typeof version !== "object" || Array.isArray(version)) return null;
  const latest = version.latestTreeVersion;
  return typeof latest === "string" ? latest : null;
}

/**
 * Puts the engine's `rules` text together with the pin, its id and the campaign facts stored for its tree version.
 * The text is hashed as it is, never re-written.
 */
export async function rulesPack(text: string, pin: PobPin): Promise<RulesPack> {
  const rules = JSON.parse(text) as JsonValue;
  const treeVersion = treeVersionOf(rules);
  const stored = await campaignPack(treeVersion);
  return {
    pob: pobNames(pin),
    rules,
    rulesId: await rulesIdOf(text),
    campaign: stored?.campaign ?? null,
    campaignId: stored?.campaignId ?? null,
    campaignNote: stored
      ? null
      : `No campaign facts are stored for tree version ${treeVersion ?? "unknown"}. Only the rules derived from Path of Building 2 are given; do not fill the gap from memory.`,
    ...(pin.dataNote && { dataNote: pin.dataNote }),
  };
}

/** Puts the engine's `skillRules` text together with the pin. */
export function skillRulesPack(text: string, pin: PobPin): SkillRulesPack {
  return { pob: pobNames(pin), skillRules: JSON.parse(text) as JsonValue };
}

/** The part of the `rules` answer the guide reads (api.lua `rules`); the pack holds the whole answer as a JSON value. */
export type RulesData = {
  levels: { maxLevel: number; passivePointsPerLevel: number };
  questRewards: { entries: Array<{ key?: string; act: number; areaLevel: number; weaponSetPoints: number }> };
};
