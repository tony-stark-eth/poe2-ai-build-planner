/**
 * What a casual player is told about each kind of helper skill, and the order in which they are used. Pure; the wording lives
 * here and nowhere else. The roles are the engine's (`roleOf` in api.lua); "main" is the build's main skill.
 */

/** The fixed order of "How to play": buffs first, then curses, marks, offerings, last the main skill. */
export const PLAY_ORDER = ["buff", "curse", "mark", "offering", "main"] as const;

export type PlayRole = (typeof PLAY_ORDER)[number];

const SENTENCES: Record<PlayRole, string> = {
  buff: "Switch it on once; it stays on and reserves Spirit.",
  curse: "Cast it on the enemies before you attack.",
  mark: "Put it on the strongest enemy.",
  offering: "Use it when your minions are out.",
  main: "Your main damage skill.",
};

const FALLBACK = "Use it when it helps.";

/** The position of a role in the playing order; a role that is not in the list goes after the main skill. */
export function playRank(role: string): number {
  const i = (PLAY_ORDER as readonly string[]).indexOf(role);
  return i === -1 ? PLAY_ORDER.length : i;
}

/** The fixed sentence for a role. */
export function roleSentence(role: string): string {
  return (SENTENCES as Record<string, string>)[role] ?? FALLBACK;
}

/** "Cast" or "use", capitalised. */
const verbOf = (verb: "cast" | "use"): string => (verb === "cast" ? "Cast" : "Use");

/** What to do with the skill that triggers a main skill that needs one (`needs` of the main skill's fact); the fact's own sentence says why. */
export function triggerSentence(needs: { verb: "cast" | "use"; statement: string }, main: string): string {
  return `${verbOf(needs.verb)} it to trigger ${main}. ${needs.statement}`;
}

/** The step line "Cast Fireball to trigger Raging Spirits: ..." with the fact's sentence. */
export function triggerLine(
  needs: { verb: "cast" | "use"; statement: string },
  trigger: string,
  main: string,
): string {
  return `${verbOf(needs.verb)} ${trigger} to trigger ${main}: ${needs.statement}`;
}

/** Said once, at the first step that names a trigger skill: how it was chosen, and (when the engine names them) its Support Gems. */
export const triggerChosenSentence = (
  types: readonly string[],
  withSupports = false,
  leftOut = false,
): string => {
  const left = leftOut ? ", and a Support Gem the planner holds a note about is left out" : "";
  return `Chosen as the usable ${types.join(" ")} skill with the highest damage of its own.${
    withSupports
      ? ` Its Support Gems are chosen for its own damage, among those the main skill does not use and never one that leaves an attribute missing${left}.`
      : ""
  }`;
};

/** The step line under "Cast X to trigger Y": the trigger skill's Support Gems with their tiers, or that it has none yet. */
export function triggerSupportsLine(
  trigger: string,
  supports: ReadonlyArray<{ name: string; tier: number }>,
): string {
  return supports.length === 0
    ? `Support Gems for ${trigger}: none yet.`
    : `Support Gems for ${trigger}: ${supports.map((g) => `${g.name} (tier ${g.tier})`).join(", ")}`;
}

/** Said at a step where no skill with the types is usable yet. */
export const triggerNoneSentence = (types: readonly string[]): string =>
  `No ${types.join(" ")} skill is usable at this level yet.`;

/** Said among the assumptions when the main skill is a minion skill. */
export const MINION_SENTENCE = "The damage figure is for one minion.";

/** Said once in "How to play". */
export const ROTATION_SENTENCE =
  "This order follows from what each skill does; Path of Building does not calculate a rotation.";
