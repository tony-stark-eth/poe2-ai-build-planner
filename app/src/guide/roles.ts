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

/** Said among the assumptions when the main skill is a minion skill. */
export const MINION_SENTENCE = "The damage figure is for one minion.";

/** Said once in "How to play". */
export const ROTATION_SENTENCE =
  "This order follows from what each skill does; Path of Building does not calculate a rotation.";
