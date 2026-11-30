import type { Attribute, CheckpointRequest, GearTier, TreeSpec } from "../engine/protocol";

/**
 * What the engine's `checkpoint` needs for one build at one level with one tree. A made build on screen and every step of the
 * guide are calculated from a request built here, so the same inputs always make the same request.
 */
export interface FitInput {
  className: string;
  ascendancyName: string;
  /** The character level the gear, gems and helper skills are chosen for. */
  level: number;
  /** Node ids of the tree, in any order (they are sorted here). */
  nodes: readonly number[];
  attributeChoices: Record<string, Attribute>;
  tier: GearTier;
  /** Support Gem ids that are never chosen. */
  exclude: readonly string[];
  /**
   * The helper skills are chosen, minus the `exclude` ids; null: no helper skills. With `use` (the finished build's list, in its
   * order) they are placed where the level allows instead of chosen.
   */
  companions: { exclude: readonly string[]; use?: readonly string[] | undefined } | null;
  /** One of PoB2's resistance penalties; left out: PoB2's default (the endgame penalty). */
  resistancePenalty?: number | undefined;
  /** Weapon sets of the tree on screen; left out for a step of the guide. */
  weaponSetNodes?: TreeSpec["weaponSetNodes"];
  /** Support Gem ids the choice tries first, in this order (the finished build's); left out: all are chosen by calculation. */
  prefer?: readonly string[] | undefined;
  /** How far below the round's best figure a preferred gem may be (0 to 1); sent with `prefer` only. */
  preferWithin?: number | undefined;
  /** A stand-in main skill (a gem id) while the build's own cannot be used yet; left out: the build's own skill. */
  skill?: string | undefined;
}

/** The request of `checkpoint` for a build at a level with a tree: quests up to the level, lists sorted. */
export function fitRequest(input: FitInput): CheckpointRequest {
  return {
    level: input.level,
    tree: {
      className: input.className,
      ascendancyName: input.ascendancyName,
      level: input.level,
      nodes: [...input.nodes].sort((a, b) => a - b),
      attributeChoices: input.attributeChoices,
      ...(input.weaponSetNodes &&
        Object.keys(input.weaponSetNodes).length > 0 && {
          weaponSetNodes: input.weaponSetNodes,
        }),
    },
    tier: input.tier,
    exclude: [...input.exclude].sort(),
    questsUpTo: input.level,
    ...(input.resistancePenalty !== undefined && { resistancePenalty: input.resistancePenalty }),
    ...(input.skill !== undefined && { skill: input.skill }),
    ...(input.prefer &&
      input.prefer.length > 0 && {
        prefer: [...input.prefer],
        ...(input.preferWithin !== undefined && { preferWithin: input.preferWithin }),
      }),
    ...(input.companions && {
      companions: {
        exclude: [...input.companions.exclude].sort(),
        ...(input.companions.use && { use: [...input.companions.use] }),
      },
    }),
  };
}

/**
 * The endgame resistance penalty from the engine's rules text: the last entry of the list, which is what the guide's last
 * step uses (`penaltyOf` without an act). Undefined when the text names none.
 */
export function endgamePenaltyOf(rulesText: string): number | undefined {
  try {
    const parsed = JSON.parse(rulesText) as { resistancePenalty?: { entries?: { penalty?: unknown }[] } };
    const entries = parsed.resistancePenalty?.entries ?? [];
    const last = entries[entries.length - 1]?.penalty;
    return typeof last === "number" ? last : undefined;
  } catch {
    return undefined;
  }
}
