import { signal } from "@preact/signals";

/** Phone: the player folded the build rows away to give the tree room; kept until the page is closed. */
export const buildHidden = signal(false);
