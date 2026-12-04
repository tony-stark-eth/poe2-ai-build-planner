import { figureNumber } from "../engine/figure";
import { type ItemCheck, type ItemCheckSlot, WEAR_SLOTS } from "../engine/protocol";
import { GEAR_TIER_CHOICES } from "../ui/gear-tiers";
import { change, footerLines, verdictOf } from "../ui/item-check-view";
import { damageFields, KIND_SENTENCE, sentenceOf } from "./common";
import { type JsonValue, READS } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

/** The longest item text the tool takes (the engine refuses more). */
export const ITEM_TEXT_MAX = 10_000;

const LINE_STEPS = [10, 5, 3, 2, 1, 0];
const MAX_LINE_CHARS = 240;
const ANSWER_BUDGET = 17000;

const percent = (ratio: number): number => Math.round(ratio * 1000) / 10;
const cut = (line: string): string =>
  line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS - 3)}...` : line;

function pair(before: number, after: number): { [key: string]: number } {
  return { before, after, changePercent: percent(change(after, before)) };
}

function slotJson(block: ItemCheckSlot, maxLines: number): { [key: string]: JsonValue } {
  const damage = [figureNumber(block.before), figureNumber(block.after)] as const;
  const ehp = [block.before.TotalEHP ?? 0, block.after.TotalEHP ?? 0] as const;
  const resistances = block.resistancesAfter.flatMap((a) => {
    const b = block.resistancesBefore.find((r) => r.element === a.element);
    return b && Math.abs(a.total - b.total) > 1e-9
      ? [{ element: a.element, before: b.total, after: a.total, cap: a.cap }]
      : [];
  });
  return {
    slot: block.slot,
    replaces: block.replaces,
    verdict: verdictOf(block, change(damage[1], damage[0]), change(ehp[1], ehp[0])),
    damage: pair(...damage),
    ...damageFields(block.before),
    totalEhp: pair(...ehp),
    resistances,
    levelRequirement: block.levelRequirement,
    characterLevel: block.characterLevel,
    unmetAttributes: block.unmetAttributes.map((u) => ({ ...u })),
    notCalculated: block.notCalculated.slice(0, maxLines).map(cut),
    ...(block.notCalculated.length > maxLines && {
      notCalculatedMore: block.notCalculated.length - maxLines,
    }),
    grantsSkill: block.grantsSkill,
    twoHandedOffhand: block.twoHandedOffhand,
    quiverOff: block.quiverOff,
  };
}

/**
 * What an item the player copied in the game does for the build on screen, measured by the engine in each place it fits
 * instead of what is there now. Read-only: the build is not changed and nothing is kept.
 */
export function checkItemTool(deps: ToolDeps): Tool {
  return {
    name: "check_item",
    description:
      "Measures an item the player copied in the game against the build on screen: is it worth wearing? Ask the player to hover over the " +
      "item in the game and press Ctrl+C (with the game set to English), then paste the text unchanged; pass it on exactly as it came. " +
      "Never invent item text and never change it. The engine reads the text the way Path of Building 2 does and calculates the build with the " +
      "item in each place it fits instead of the piece there now (a ring in both ring places). The numbers come from the engine and " +
      "measure only the swap of that one piece: the other pieces, the Support Gems and the tree stay as they are. " +
      "Each place has `slot`, what it `replaces` (`assumed: true` for a piece the planner assumed), a `verdict` (`better`, `trade`: more damage " +
      "for clearly less survival, `attributes`: it would help, but the build lacks Strength, Dexterity or Intelligence for it, `same`: about the same, `no`), " +
      "`damage` and `totalEhp` as before, after and change in percent, the `resistances` that change (before, after, cap), the character level the item needs " +
      "(`levelRequirement`) and the build's (`characterLevel`), `unmetAttributes`, `notCalculated` (lines of the item Path of Building does not calculate: " +
      "those effects are NOT in the numbers, so say so and name them) and `grantsSkill` (the numbers are for the main skill; what the granted skill does is not in them). " +
      "`basis` says what the numbers are compared with: for a made build its assumed gear, which can be stronger than what a player at a lower level wears, so a find " +
      "at a low level can look worse than it is. `assumptions` has these sentences. " +
      KIND_SENTENCE +
      " Refused with a sentence for text the engine does not recognise, an unidentified item, a flask, charm or jewel, an item without a place in the build, " +
      "and while Optimise runs. Does not change the build.",
    annotations: READS,
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          minLength: 1,
          maxLength: ITEM_TEXT_MAX,
          description: "The item as the game copies it with Ctrl+C, unchanged.",
        },
        slot: {
          type: "string",
          enum: [...WEAR_SLOTS],
          description: "Measure only this place (default: every place the item fits).",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so no item can be measured.",
        );
      if (!deps.stats())
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      if (!deps.checkItem) throw new ToolError("Items cannot be checked here.");
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError(
          "The build is still being made: its gear and gems are being chosen. Ask again in a moment.",
        );
      let check: ItemCheck | null;
      try {
        check = await deps.checkItem(String(input.text), input.slot as ItemCheckSlot["slot"] | undefined);
      } catch (e) {
        throw new ToolError(sentenceOf(e, "The item could not be checked."));
      }
      if (check === null)
        throw new ToolError(
          "The build changed while the item was measured. Ask again to measure it as it is now.",
        );
      const level = check.slots[0]?.characterLevel ?? 0;
      const tier = deps.made()?.gearTier;
      const assumed =
        !check.ownItems && tier
          ? { level, tierLabel: GEAR_TIER_CHOICES.find((c) => c.tier === tier)?.label ?? tier }
          : null;
      const answerWith = (maxLines: number): { [key: string]: JsonValue } => ({
        item: { ...check.item },
        basis: assumed ? `assumed gear, level ${assumed.level}, tier ${tier}` : "own items",
        slots: check.slots.map((s) => slotJson(s, maxLines)),
        assumptions: footerLines(assumed),
        ...(deps.dataNote && { dataNote: deps.dataNote }),
      });
      for (const lines of LINE_STEPS) {
        const answer = answerWith(lines);
        if (JSON.stringify(answer).length <= ANSWER_BUDGET || lines === 0) return answer;
      }
      return answerWith(0);
    },
  };
}
