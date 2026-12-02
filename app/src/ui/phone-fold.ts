import { signal } from "@preact/signals";

/** Phone: the build sheet over the tree is pulled up (gear, skills and every number) and not at its peek height. */
export const sheetOpen = signal(false);

/** Wider screens: the numbers beyond the four tiles are shown (the "All numbers" fold of the left column). */
export const allNumbers = signal(false);
