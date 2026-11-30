import type { ChosenCompanion, ChosenSupport, GearItem, GearPlanPiece, QuestChoice } from "./protocol";

/** What a fit chose, as far as it can change a build's numbers: the parts of the build that are not its tree. */
export interface FitChoice {
  supports?: readonly Pick<ChosenSupport, "id" | "name">[];
  companions?: readonly Pick<ChosenCompanion, "id" | "name">[];
  gearPlan?: readonly Pick<GearPlanPiece, "slot" | "base" | "mods">[];
  gear?: readonly GearItem[];
  questChoices?: readonly Pick<QuestChoice, "key" | "option">[];
}

const sortedText = (list: readonly string[]): string[] =>
  [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The Support Gems, helper skills and gear mods a fit chose, as one text that is equal exactly when the choice is equal
 * (the order the engine chose them in does not count). The gear plan's mod ids are used; an engine that sends no plan gives
 * the item texts instead. Used to see whether a tree's fit chose anything other than the build it was searched with.
 */
export function choiceKey(build: FitChoice): string {
  const gear = build.gearPlan
    ? build.gearPlan.flatMap((p) => p.mods.map((m) => `${p.slot}|${p.base}|${m.id}`))
    : (build.gear ?? []).flatMap((g) => g.mods.map((m) => `${g.slot}|${g.base}|${m}`));
  return JSON.stringify({
    supports: sortedText((build.supports ?? []).map((x) => x.id || x.name)),
    companions: sortedText((build.companions ?? []).map((x) => x.id || x.name)),
    gear: sortedText(gear),
    // only a fit that answers quest choices adds them, so a text made without them stays as it was
    ...(build.questChoices && {
      quests: build.questChoices.map((c) => `${c.key}=${c.option ?? ""}`),
    }),
  });
}
