import type {
  Attribute,
  CheckpointRequest,
  GearTier,
  NeedsRequest,
  QuestChoice,
  TreeSpec,
  UniqueWear,
} from "../engine/protocol";
import { WEAR_SLOTS } from "../engine/protocol";
import type { CampaignFile } from "../rules/campaign";
import { actOfLevel } from "./checkpoints";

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
  /** The main skill needs another skill (its fact has `needs`): the engine chooses the trigger skill, without the `excluded` gem ids. Left out: none. */
  needs?:
    | {
        request: NeedsRequest;
        excluded: readonly string[];
        supportsExcluded?: readonly string[];
        gate: readonly string[];
      }
    | undefined;
  /**
   * The quest rewards with a choice, as the finished build took them: applied exactly (the quests above the level stay open).
   * Left out: the engine chooses them by measurement, which is what the build on screen and the last step of the guide do.
   */
  questChoices?: readonly QuestChoice[] | undefined;
  /** One of PoB2's resistance penalties; left out: PoB2's default (the endgame penalty). */
  resistancePenalty?: number | undefined;
  /** Weapon sets of the tree on screen; left out for a step of the guide. */
  weaponSetNodes?: TreeSpec["weaponSetNodes"];
  /** A stand-in main skill (a gem id) while the build's own cannot be used yet; left out: the build's own skill. */
  skill?: string | undefined;
  /** The unique items the build wears, one per place, in any order (sorted by place here); left out or empty: the planner's rare gear. */
  uniques?: readonly UniqueWear[] | undefined;
  /** Also measure what each piece of gear would bring one tier higher (the guide's "Upgrade first" line); left out: not measured. */
  slotUpgrades?: boolean | undefined;
}

/** The request of `checkpoint` for a build at a level with a tree: quests up to the level, lists sorted. */
export function fitRequest(input: FitInput): CheckpointRequest {
  return {
    level: input.level,
    reasons: true,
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
    ...(input.questChoices && {
      questChoices: input.questChoices.map((c) => ({ key: c.key, option: c.option, why: c.why })),
    }),
    ...(input.resistancePenalty !== undefined && { resistancePenalty: input.resistancePenalty }),
    ...(input.skill !== undefined && { skill: input.skill }),
    ...(input.slotUpgrades === true && { slotUpgrades: true }),
    ...(input.uniques &&
      input.uniques.length > 0 && {
        uniques: [...input.uniques]
          .sort((a, b) => WEAR_SLOTS.indexOf(a.slot) - WEAR_SLOTS.indexOf(b.slot))
          .map((u) => ({ slot: u.slot, name: u.name })),
      }),
    ...(input.needs && {
      needs: { types: [...input.needs.request.types], verb: input.needs.request.verb },
      needsExcluded: [...input.needs.excluded].sort(),
      ...(input.needs.supportsExcluded &&
        input.needs.supportsExcluded.length > 0 && {
          needsSupportsExcluded: [...input.needs.supportsExcluded].sort(),
        }),
      needsGate: [...input.needs.gate].sort(),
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

/**
 * The entry of PoB2's resistance penalty list a made build is calculated with at a level: the act the level lies in
 * (`actOfLevel`), and the last entry (the endgame penalty) after the campaign or without campaign facts. It is the entry the
 * guide's step of that level uses. Undefined when the rules text names no list or no entry for the act.
 */
export function penaltyEntryAtLevel(
  rulesText: string,
  campaign: CampaignFile | null,
  level: number,
): { label: string; penalty: number } | undefined {
  try {
    const parsed = JSON.parse(rulesText) as {
      resistancePenalty?: { entries?: { label?: unknown; penalty?: unknown }[] };
    };
    const entries = parsed.resistancePenalty?.entries ?? [];
    const act = actOfLevel(campaign, level);
    const found =
      act === null
        ? entries[entries.length - 1]
        : entries.find((e) => typeof e.label === "string" && new RegExp(`^Act ${act}\\b`, "i").test(e.label));
    if (typeof found?.penalty !== "number") return undefined;
    return { label: typeof found.label === "string" ? found.label : "", penalty: found.penalty };
  } catch {
    return undefined;
  }
}

/** The penalty of `penaltyEntryAtLevel`; undefined when there is none. */
export function penaltyAtLevel(
  rulesText: string,
  campaign: CampaignFile | null,
  level: number,
): number | undefined {
  return penaltyEntryAtLevel(rulesText, campaign, level)?.penalty;
}
