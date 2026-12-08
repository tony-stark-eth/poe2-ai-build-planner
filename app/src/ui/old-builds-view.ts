// Builds of other game versions: which versions hold builds and the words about them. Pure; `old-builds.ts` reads the store.
import type { LibraryEntry } from "../library/library";

/** A game version the app offers, other than the one on screen, and how many builds it holds. */
export interface VersionBuilds {
  readonly version: string;
  readonly count: number;
}

/**
 * The game versions the app offers (`offered`, newest first) other than `onScreen` that hold builds, in the order of the list.
 * Deleted entries and the entries named in `empty` (untouched ones) do not count; a version the app does not offer is left
 * out, because choosing it would open the newest instead.
 */
export function versionsWithBuilds(
  entries: readonly LibraryEntry[],
  offered: readonly string[],
  onScreen: string,
  empty: ReadonlySet<string> = new Set(),
): VersionBuilds[] {
  const out: VersionBuilds[] = [];
  for (const version of offered) {
    if (version === onScreen) continue;
    const count = entries.filter((e) => e.gameVersion === version && !e.deleted && !empty.has(e.id)).length;
    if (count > 0) out.push({ version, count });
  }
  return out;
}

/** The versions of `versionsWithBuilds` that are older than the one on screen (after it in the list), newest first. */
export function olderVersionsWithBuilds(
  entries: readonly LibraryEntry[],
  offered: readonly string[],
  onScreen: string,
  empty: ReadonlySet<string> = new Set(),
): VersionBuilds[] {
  const at = offered.indexOf(onScreen);
  if (at < 0) return [];
  return versionsWithBuilds(entries, offered.slice(at), onScreen, empty);
}

/** The sentence of the hint. It promises no numbers: the old version may show its tree without them. */
export function oldBuildsText(hint: VersionBuilds): string {
  return hint.count === 1
    ? `Your build for game version ${hint.version} is kept.`
    : `Your builds for game version ${hint.version} are kept.`;
}

/** The line of the Builds dialog about one other game version. */
export function otherVersionText(other: VersionBuilds): string {
  return other.count === 1
    ? `1 build for game version ${other.version}`
    : `${other.count} builds for game version ${other.version}`;
}
