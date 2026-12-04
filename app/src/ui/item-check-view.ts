import { damageLabel, figureNumber } from "../engine/figure";
import type { ItemCheck, ItemCheckResistance, ItemCheckSlot, WearSlot } from "../engine/protocol";
import { type UniqueVerdict, uniqueVerdict, verdictWithAttributes } from "../engine/unique-find";
import { formatNumber } from "./stat-pairs";
import { attributeSentence } from "./unique-view";

// The card of "Check an item": the engine's answer as lines of text. Every sentence of the card stands here, except the one
// about missing attributes (`attributeSentence`). Pure: no clock, no engine, no locale beyond the number format of the head.

/** The change within which "no" reads "about the same". */
export const SAME_BAND = 0.02;

export type CheckVerdict = UniqueVerdict | "same";

export interface ItemCheckBlockView {
  key: string;
  heading: string;
  verdict: CheckVerdict;
  verdictText: string;
  /** "Damage: 12,345 → 13,210 (+7.0 %)" and the same for survival. */
  numbers: string[];
  /** Only the resistances that change. */
  resistances: string[];
  /** The sentence about a resistance the current piece gave, or null. */
  resistanceNote: string | null;
  /** What is missing: level, attributes, no damage, the off-hand. */
  missing: string[];
  /** Lines PoB2 does not calculate: the sentence and the lines. */
  notCalculated: { intro: string; lines: string[] } | null;
  grants: string | null;
}

export interface ItemCheckCardView {
  title: string;
  base: string;
  blocks: ItemCheckBlockView[];
  footer: string[];
}

export interface ItemCheckInput {
  check: ItemCheck;
  /** The level the player entered for the build, or null. */
  playerLevel: number | null;
  /** The assumed gear of the build (level and the tier's label), or null for a build with its own items. */
  assumed: { level: number; tierLabel: string } | null;
}

const SLOT_WORD: Record<WearSlot, string> = {
  Helmet: "helmet",
  "Body Armour": "body armour",
  Gloves: "gloves",
  Boots: "boots",
  Amulet: "amulet",
  "Ring 1": "ring",
  "Ring 2": "ring",
  Belt: "belt",
  "Weapon 1": "weapon",
  "Weapon 2": "off-hand item",
};

/** "Damage: 12,345 → 13,210 (+7.0 %)"; no per cent where the build had nothing before. */
function numberLine(label: string, before: number, after: number): string {
  const head = `${label}: ${formatNumber(before)} → ${formatNumber(after)}`;
  if (!(before > 0)) return head;
  const percent = (after / before - 1) * 100;
  return `${head} (${percent < 0 ? "-" : "+"}${Math.abs(percent).toFixed(1)}%)`;
}

/** The change of a number as a ratio minus one; a base of nothing gives 1 for a value above nothing, else 0 (as the engine's `gainOf`). */
export const change = (after: number, before: number): number =>
  before > 0 ? after / before - 1 : after > 0 ? 1 : 0;

function headingOf(block: ItemCheckSlot): string {
  if (block.replaces === null) return `In ${block.slot} (empty now)`;
  if (block.replaces.assumed) return `In ${block.slot}, instead of the assumed ${SLOT_WORD[block.slot]}`;
  return `In ${block.slot}, instead of ${block.replaces.name}`;
}

const VERDICT_TEXT: Record<CheckVerdict, string> = {
  better: "Better than what this build wears there.",
  trade: "A trade: more damage, less survival.",
  attributes: "Would help, but your character lacks the attributes.",
  same: "About the same as what this build wears there.",
  no: "Not better than what this build wears there.",
};

export function verdictOf(block: ItemCheckSlot, damage: number, survival: number): CheckVerdict {
  const verdict = verdictWithAttributes(uniqueVerdict(damage, survival), block.unmetAttributes.length);
  if (verdict === "no" && Math.abs(damage) <= SAME_BAND && Math.abs(survival) <= SAME_BAND) return "same";
  return verdict;
}

/** The resistances that change, as lines; and whether one falls below its cap because of the swap. */
function resistanceLines(
  before: readonly ItemCheckResistance[],
  after: readonly ItemCheckResistance[],
): { lines: string[]; lost: boolean } {
  const lines: string[] = [];
  let lost = false;
  for (const a of after) {
    const b = before.find((r) => r.element === a.element);
    if (!b || Math.abs(a.total - b.total) < 1e-9) continue;
    lines.push(
      `${a.element} resistance: ${formatNumber(b.total)}% → ${formatNumber(a.total)}% (cap ${formatNumber(a.cap)}%)`,
    );
    if (a.total < a.cap && a.total < b.total) lost = true;
  }
  return { lines, lost };
}

function missingLines(
  block: ItemCheckSlot,
  input: ItemCheckInput,
  beforeDamage: number,
  afterDamage: number,
): string[] {
  const out: string[] = [];
  const need = block.levelRequirement;
  if (need > block.characterLevel)
    out.push(`Needs level ${need}. The build is level ${block.characterLevel}.`);
  if (input.playerLevel !== null && need > input.playerLevel)
    out.push(`Needs level ${need}. You are level ${input.playerLevel}.`);
  const lack = attributeSentence(block.unmetAttributes);
  if (lack !== "") out.push(`${lack.charAt(0).toUpperCase()}${lack.slice(1)}.`);
  if (beforeDamage > 0 && afterDamage === 0) out.push("Your main skill deals no damage with this item.");
  if (block.twoHandedOffhand) out.push("A two-handed weapon: the off-hand item comes off.");
  if (block.quiverOff) out.push("A quiver needs a bow: the quiver comes off.");
  return out;
}

export function blockView(block: ItemCheckSlot, input: ItemCheckInput): ItemCheckBlockView {
  const beforeDamage = figureNumber(block.before);
  const afterDamage = figureNumber(block.after);
  const beforeEhp = block.before.TotalEHP ?? 0;
  const afterEhp = block.after.TotalEHP ?? 0;
  const verdict = verdictOf(block, change(afterDamage, beforeDamage), change(afterEhp, beforeEhp));
  const resistances = resistanceLines(block.resistancesBefore, block.resistancesAfter);
  const n = block.notCalculated.length;
  return {
    key: block.slot,
    heading: headingOf(block),
    verdict,
    verdictText: VERDICT_TEXT[verdict],
    numbers: [
      numberLine(damageLabel("Damage", block.before), beforeDamage, afterDamage),
      numberLine("Survival", beforeEhp, afterEhp),
    ],
    resistances: resistances.lines,
    resistanceNote: resistances.lost
      ? "You lose resistance the current piece gave. Other pieces can make up for it."
      : null,
    missing: missingLines(block, input, beforeDamage, afterDamage),
    notCalculated:
      n === 0
        ? null
        : {
            intro: `Path of Building does not calculate ${n} ${n === 1 ? "line" : "lines"} of this item, so the numbers leave ${n === 1 ? "it" : "them"} out:`,
            lines: [...block.notCalculated],
          },
    grants:
      block.grantsSkill === null
        ? null
        : `It grants the skill ${block.grantsSkill}. The numbers are for your main skill; what that skill does itself is not in them.`,
  };
}

/** The foot of the card, as sentences: what the numbers are compared with, and that nothing changes. */
export function footerLines(assumed: ItemCheckInput["assumed"]): string[] {
  const foot = assumed
    ? `Compared with the assumed gear of this build: level ${assumed.level}, ${assumed.tierLabel} gear. Your own gear may be weaker or stronger.`
    : "Compared with the items this build wears.";
  return [foot, "This check changes nothing in your build."];
}

/** The card: the item, a block for each place, and the foot. */
export function cardView(input: ItemCheckInput): ItemCheckCardView {
  const { check } = input;
  return {
    title: check.item.name,
    base: check.item.base,
    blocks: check.slots.map((s) => blockView(s, input)),
    footer: footerLines(check.ownItems ? null : input.assumed),
  };
}
