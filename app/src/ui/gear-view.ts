import type { GearTier } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import {
  gearCheckLines,
  gearCheckSentences,
  requirementLine,
  runeLine,
  tierMeaning,
  tierText,
} from "../guide/gear";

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
}

export interface GearViewModel {
  intro: string;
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
export function gearViewOf(tier: GearTier, plan: AssumedGearPlan): GearViewModel {
  const guideGear = { tier, pieces: plan.pieces, check: plan.check, facts: plan.facts };
  return {
    intro: `Every number of this build assumes this gear (tier ${tier}). Compare it with what you wear or can get. ${tierMeaning(plan.facts, tier)}`,
    slots: plan.pieces.map((piece) => {
      const ordered = [
        ...piece.mods.filter((m) => m.why !== "template"),
        ...piece.mods.filter((m) => m.why === "template"),
      ];
      return {
        slot: piece.slot,
        base: piece.base,
        requires: requirementLine(piece.requires),
        runes: runeLine(piece),
        stats: ordered.map((m) => ({ text: m.text, tag: TAG[m.why] ?? m.why, tier: tierText(m) })),
      };
    }),
    resistances: [...gearCheckLines(guideGear), ...gearCheckSentences(guideGear)],
  };
}
