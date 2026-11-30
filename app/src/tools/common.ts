import { damageFigure } from "../engine/figure";
import type { SkillUse, Stats } from "../engine/protocol";
import type { TreeGraph } from "../tree/model";
import { PAIRS } from "../ui/stat-pairs";
import type { JsonValue, ToolDeps } from "./types";

/** The line every result with numbers carries: where the numbers come from. */
export const sourceLine = (deps: Pick<ToolDeps, "pobCommit">): string =>
  `Path of Building 2, commit ${deps.pobCommit.slice(0, 7)}`;

/** The numbers the stats bar shows, under the engine's own keys; null where PoB2 gave none. */
export function barNumbers(stats: Stats): { [key: string]: number | null } {
  const out: { [key: string]: number | null } = {};
  for (const pair of PAIRS) {
    out[pair.key] = stats[pair.key];
    // the one damage figure under one name (the larger of the two); the raw numbers stay as they are
    if (pair.key === "TotalDPS") {
      out.CombinedDPS = stats.CombinedDPS;
      out.damage = damageFigure(stats).value;
    }
  }
  return out;
}

/** True when the text is Lua's: it names a Lua file and line or carries a stack trace. */
export const isLuaText = (text: string): boolean =>
  text.includes("stack traceback") || /\.lua:\d+/.test(text);

/** A sentence for an error from the engine or anywhere else: its own first line, unless that is Lua's or empty. */
export function sentenceOf(e: unknown, fallback: string): string {
  const text = (e instanceof Error ? e.message : typeof e === "string" ? e : "").split("\n")[0]?.trim() ?? "";
  if (text === "" || isLuaText(text) || text.length > 200) return fallback;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * What the damage figure of these numbers is, as the engine said it: `damageKind` is "hit", "damage over time" or "per
 * minion" (null when the engine did not say), and `minionLimit` PoB2's limit of active minions, only for a minion skill
 * that has one. Figures of different kinds must not be compared as if they were the same.
 */
export function damageFields(stats: Stats | null): { [key: string]: string | number | boolean | null } {
  const out: { [key: string]: string | number | boolean | null } = {
    damageKind: stats?.DamageKind ?? null,
    damageIncludesOverTime: damageFigure(stats).overTime,
  };
  if (stats?.DamageKind === "per minion" && typeof stats.MinionLimit === "number")
    out.minionLimit = stats.MinionLimit;
  return out;
}

/**
 * What the main skill needs and how it reaches enemies, as the engine said it (`skillUse`); null when there is no main skill.
 * Empty lists and nulls are left out of the object.
 */
export function skillUseOf(use: SkillUse | null): { [key: string]: JsonValue } | null {
  if (!use) return null;
  return {
    ...(use.castTime !== null && { castTime: Math.round(use.castTime * 100) / 100 }),
    ...(use.cooldown !== null && { cooldown: Math.round(use.cooldown * 100) / 100 }),
    ...(use.reach.length > 0 && { reach: use.reach }),
    ...(use.needs.length > 0 && { needs: use.needs }),
    ...(use.description !== null && { description: use.description }),
  };
}

/** The sentence every tool description with damage numbers carries. */
export const KIND_SENTENCE =
  'The damage figure has a kind (`damageKind`: "hit", "damage over time" or "per minion", and for minions `minionLimit`, ' +
  "the most minions out at once); never compare figures of different kinds as if they were the same. " +
  '"Damage" means `numbers.damage`: the larger of `TotalDPS` and `CombinedDPS`, the figure the app shows as DPS and the ' +
  "optimiser improves; `damageIncludesOverTime` says when it includes damage over time. The raw `TotalDPS` and `CombinedDPS` stay beside it.";

export interface NodeRef {
  [key: string]: JsonValue;
  id: number;
  name: string;
  kind: string;
}

const KIND_WORD: Record<string, string> = {
  classStart: "class start",
  small: "passive",
  notable: "notable",
  keystone: "keystone",
  jewelSocket: "jewel socket",
  mastery: "mastery",
};

/** A node as a tool names it: the skill id the engine uses, the name and the kind. */
export function nodeRef(graph: TreeGraph, index: number): NodeRef {
  const node = graph.nodes[index];
  let kind = node ? (KIND_WORD[node.kind] ?? node.kind) : "unknown";
  if (node?.attribute) kind = "attribute";
  if (node && node.ascendancy >= 0) kind = node.ascendancyStart ? "ascendancy start" : `ascendancy ${kind}`;
  return { id: node?.id ?? -1, name: node?.name ?? "", kind };
}

/**
 * The nodes as a list a model can read: keystones and notables by name, everything else only counted.
 */
export function describeNodes(
  graph: TreeGraph,
  indices: Iterable<number>,
): { keystones: string[]; notables: string[]; small: number } {
  const out = { keystones: [] as string[], notables: [] as string[], small: 0 };
  for (const i of indices) {
    const node = graph.nodes[i];
    if (!node) continue;
    if (node.kind === "keystone") out.keystones.push(node.name);
    else if (node.kind === "notable") out.notables.push(node.name);
    else out.small++;
  }
  out.keystones.sort();
  out.notables.sort();
  return out;
}
