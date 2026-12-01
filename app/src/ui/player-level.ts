// The level of the player's character, kept per build in the library's index. A display input of the leveling guide: it marks
// the player's step and changes nothing the guide calculates.
import { computed } from "@preact/signals";
import { appLibrary } from "../library/app-library";
import { libraryIndex, publishIndex } from "../library/library-state";
import { source } from "./state";

/** The id of the open build of the game version on screen. */
export const openEntryId = computed(() => libraryIndex.value?.active[source.value.version] ?? null);

/** The level kept with the open build; null when there is none. */
export const playerLevelOfOpen = computed((): number | null => {
  const id = openEntryId.value;
  const entry = libraryIndex.value?.entries.find((e) => e.id === id);
  return entry?.playerLevel ?? null;
});

/** Keeps a level (2 to 100) with the build, or removes it (null or any other value). */
export async function storePlayerLevel(id: string, level: number | null): Promise<void> {
  const library = await appLibrary();
  await library.setPlayerLevel(id, level);
  publishIndex(library);
}
