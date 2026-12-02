import type { GearTier, WornUnique } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import {
  gearCheckLines,
  gearCheckSentences,
  requirementLine,
  runeLine,
  tierMeaning,
  tierText,
} from "../guide/gear";
import { type WornUniqueView, wornView } from "./unique-view";

/** One stat of a piece in the dialog: its text, why it is assumed, and how good it is. */
export interface GearViewStat {
  text: string;
  /** "damage", "hit points", "resistance" or "extra" (a stat the piece carries without a measured gain). */
  tag: string;
  /** "tier 1 of 5, item level 81"; empty when the build holds no figures. */
  tier: string;
}

export interface GearViewSlot {
  slot: string;
  base: string;
  /** "Requires level 58, 121 Intelligence"; empty when unknown. */
  requires: string;
  /** "Sockets: 2 \u00d7 Rune Name (+18% to Cold Resistance each)"; empty when the piece has no sockets. */
  runes: string;
  stats: GearViewStat[];
  /** The unique item worn in this place (the piece has no rare stats then); null for a rare piece. */
  unique: WornUniqueView | null;
  /** A unique item chosen for this place that the character level does not allow yet (the rare piece stays); null otherwise. */
  pending: WornUniqueView | null;
}

export interface GearViewModel {
  intro: string;
  /** What the tier assumes and what a tier of a stat means: shown folded under "How this gear is chosen". */
  how: string;
  slots: GearViewSlot[];
  resistances: string[];
}

const TAG: Record<string, string> = {
  resistance: "resistance",
  damage: "damage",
  defence: "hit points",
  template: "extra",
};

/** What the dialog shows, as plain data: per slot the piece, what it requires and the stats ("look for" first, then "also assumed"). */
export function gearViewOf(
  tier: GearTier,
  plan: AssumedGearPlan,
  worn: readonly WornUnique[] = [],
  /** The label of the resistance penalty the numbers count ("Act 2 (-10%)"); null or left out: none is named. */
  penalty: string | null = null,
): GearViewModel {
  const guideGear = { tier, pieces: plan.pieces, check: plan.check, facts: plan.facts };
  return {
    intro: `Every number of this build assumes this gear (tier ${tier}). Compare it with what you wear or can get.`,
    how: [
      tierMeaning(plan.facts, tier),
      penalty
        ? `Resistances are counted with the penalty "${penalty}", the one the guide uses for this level.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    slots: plan.pieces.map((piece) => {
      const ordered = [
        ...piece.mods.filter((m) => m.why !== "template"),
        ...piece.mods.filter((m) => m.why === "template"),
      ];
      const chosen = worn.find((w) => w.slot === piece.slot);
      const wearing = piece.unique === true ? (chosen ?? null) : null;
      return {
        slot: piece.slot,
        base: piece.base,
        requires: wearing ? "" : requirementLine(piece.requires),
        runes: runeLine(piece),
        unique: wearing ? wornView(wearing) : null,
        pending: !wearing && chosen && !chosen.worn ? wornView(chosen) : null,
        stats: (piece.unique === true ? [] : ordered).map((m) => ({
          text: m.text,
          tag: TAG[m.why] ?? m.why,
          tier: tierText(m),
        })),
      };
    }),
    resistances: [...gearCheckLines(guideGear), ...gearCheckSentences(guideGear)],
  };
}
