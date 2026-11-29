import type { JsonValue } from "../tools/schema";
import { sha256Hex } from "./files";
import type { PobManifest } from "./manifest";

/** The part of the manifest a pack names: the pinned commit of the fork and the upstream commit it is based on. */
export type PobPin = Pick<PobManifest, "commit"> & { upstream: Pick<PobManifest["upstream"], "commit"> };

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
};

/** The rules of one skill with the pin they come from. */
export type SkillRulesPack = {
  pob: PobNames;
  skillRules: JsonValue;
};

const pobNames = (pin: PobPin): PobNames => ({ commit: pin.commit, baseCommit: pin.upstream.commit });

/** The id of a rules text: the first 16 hex characters of its SHA-256 over the UTF-8 bytes. */
export async function rulesIdOf(text: string): Promise<string> {
  return (await sha256Hex(new TextEncoder().encode(text))).slice(0, 16);
}

/** Puts the engine's `rules` text together with the pin and its id. The text is hashed as it is, never re-written. */
export async function rulesPack(text: string, pin: PobPin): Promise<RulesPack> {
  return { pob: pobNames(pin), rules: JSON.parse(text) as JsonValue, rulesId: await rulesIdOf(text) };
}

/** Puts the engine's `skillRules` text together with the pin. */
export function skillRulesPack(text: string, pin: PobPin): SkillRulesPack {
  return { pob: pobNames(pin), skillRules: JSON.parse(text) as JsonValue };
}
