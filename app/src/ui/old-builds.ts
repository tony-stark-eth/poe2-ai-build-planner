// Builds of other game versions: where the player is told that they are kept and how to open them. When the app starts on a
// new game version, the builds stay with the version they were made for; without a word the player would land on an empty
// tree. Nothing is stored: the hint is gone as soon as a build of the version on screen is started.
import { effect, signal } from "@preact/signals";
import { appLibrary } from "../library/app-library";
import { isUntouched, type LibraryEntry, type LibraryIndex, storedNodeCount } from "../library/library";
import { libraryIndex } from "../library/library-state";
import { olderVersionsWithBuilds, type VersionBuilds } from "./old-builds-view";
import { availableSources, build, source, status } from "./state";

/** The hint where the player lands: the newest older version with builds, while the build on screen is untouched. */
export const oldBuildsHint = signal<VersionBuilds | null>(null);

/** Which entries are untouched: read from the store, since the index does not say whether a build has nodes. */
async function untouchedIds(entries: readonly LibraryEntry[]): Promise<Set<string>> {
  const library = await appLibrary();
  const empty = new Set<string>();
  for (const e of entries) {
    if (!isUntouched(e.name, 0, undefined)) continue;
    const nodes = storedNodeCount(await library.readTree(e.id));
    if (isUntouched(e.name, nodes, await library.readEngine(e.id))) empty.add(e.id);
  }
  return empty;
}

async function decide(index: LibraryIndex, onScreen: string): Promise<VersionBuilds | null> {
  const offered = availableSources().map((s) => s.version);
  const candidates = olderVersionsWithBuilds(index.entries, offered, onScreen);
  if (candidates.length === 0) return null;
  const library = await appLibrary();
  // The build on screen: no entry yet (right after a start on a new version) counts as untouched.
  const open = index.entries.find((e) => e.id === index.active[onScreen]);
  if (open && !isUntouched(open.name, 0, await library.readEngine(open.id))) return null;
  const others = index.entries.filter(
    (e) => !e.deleted && candidates.some((c) => c.version === e.gameVersion),
  );
  return olderVersionsWithBuilds(index.entries, offered, onScreen, await untouchedIds(others))[0] ?? null;
}

let asked = 0;
effect(() => {
  const index = libraryIndex.value;
  const onScreen = source.value.version;
  const allocated = build.value?.allocated.size ?? 0;
  const ready = status.value.kind === "ready";
  // an answer that comes back after a later change is dropped
  const token = ++asked;
  if (!index || !ready || allocated > 0) {
    oldBuildsHint.value = null;
    return;
  }
  void decide(index, onScreen).then(
    (hint) => {
      if (token === asked) oldBuildsHint.value = hint;
    },
    () => {
      if (token === asked) oldBuildsHint.value = null;
    },
  );
});
