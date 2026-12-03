import type { GearTier, WornUnique } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import {
  aboutPercent,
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

/** The sentence under "How this gear is chosen" when a stat shows a percentage. */
export const GEAR_PERCENT_SENTENCE =
  "A percentage is what the stat adds with the other stats of the piece in place, measured on the main skill without Support Gems. It shows why the stat was chosen; the percentages do not add up to the numbers at the top.";

/** The tag of a stat: the number that belongs to its reason ("about 6 % more damage"), else the reason's word. */
function tagOf(mod: AssumedGearPlan["pieces"][number]["mods"][number]): string {
  const word = TAG[mod.why] ?? mod.why;
  if (mod.why === "damage" || mod.why === "defence") {
    const percent = aboutPercent((mod.why === "damage" ? mod.damage : mod.ehp) ?? 0);
    if (percent !== undefined) return `${percent} more ${mod.why === "damage" ? "damage" : "hit points"}`;
  }
  return word;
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
  const hasPercent = plan.pieces.some(
    (piece) => piece.unique !== true && piece.mods.some((m) => tagOf(m) !== (TAG[m.why] ?? m.why)),
  );
  return {
    intro: `Every number of this build assumes this gear (tier ${tier}). Compare it with what you wear or can get.`,
    how: [
      tierMeaning(plan.facts, tier),
      penalty
        ? `Resistances are counted with the penalty "${penalty}", the one the guide uses for this level.`
        : "",
      hasPercent ? GEAR_PERCENT_SENTENCE : "",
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
          tag: tagOf(m),
          tier: tierText(m),
        })),
      };
    }),
    resistances: [...gearCheckLines(guideGear), ...gearCheckSentences(guideGear)],
  };
}
