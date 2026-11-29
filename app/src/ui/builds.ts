// The list of builds: what the dialog shows and what its buttons do. The library holds the data; this module opens a
// build on screen (tree, marks, history, engine) and keeps the signals the interface reads.
import { computed, signal } from "@preact/signals";
import { optimise, session } from "../engine/app-session";
import { appLibrary } from "../library/app-library";
import { type LibraryEntry, MAX_NAME } from "../library/library";
import { libraryIndex, publishIndex } from "../library/library-state";
import {
  classJump,
  clearTargets,
  engineOn,
  flushSave,
  forgetDetachedClear,
  graph,
  showStoredBuild,
  source,
} from "./state";

/** Whether the dialog with the list is open. */
export const buildsOpen = signal(false);

/** The builds marked as deleted while the dialog is open: they stay in their place as "Deleted. Undo". */
const justDeleted = signal<ReadonlySet<string>>(new Set());

/** The open build of the game version on screen. */
export const openEntry = computed<LibraryEntry | null>(() => {
  const index = libraryIndex.value;
  if (!index) return null;
  const id = index.active[source.value.version];
  return index.entries.find((e) => e.id === id) ?? null;
});

/** The rows of the list: the builds of the game version on screen, the open one first. */
export const buildRows = computed<readonly LibraryEntry[]>(() => {
  const index = libraryIndex.value;
  if (!index) return [];
  const version = source.value.version;
  const shown = index.entries.filter(
    (e) => e.gameVersion === version && (!e.deleted || justDeleted.value.has(e.id)),
  );
  const open = shown.find((e) => e.id === index.active[version]);
  return open ? [open, ...shown.filter((e) => e !== open)] : shown;
});

/** How many builds belong to other game versions. */
export const otherVersionBuilds = computed(
  () =>
    (libraryIndex.value?.entries ?? []).filter((e) => e.gameVersion !== source.value.version && !e.deleted)
      .length,
);

export function openBuilds(): void {
  buildsOpen.value = true;
}

export function closeBuilds(): void {
  buildsOpen.value = false;
  justDeleted.value = new Set();
}

let busy = false;

/** Runs one change of the list at a time; a second tap meanwhile does nothing. */
async function once(job: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await job();
  } catch {
    // the list stays as it was; the player can try again
  } finally {
    busy = false;
  }
}

/**
 * Opens another build of the library on screen without reloading the page: the open build is saved, a search in progress
 * stops and its proposal goes, then the build's tree and marks replace the ones on screen and the engine loads its engine
 * part (without one, the engine ends as on a start without an import). The time to the first numbers goes to the Debug panel.
 */
export function openBuild(id: string): Promise<void> {
  return once(async () => {
    const t0 = performance.now();
    const g = graph.peek();
    if (!g) return;
    const library = await appLibrary();
    const version = source.peek().version;
    const entry = library.index().entries.find((e) => e.id === id);
    if (!entry || entry.deleted || entry.gameVersion !== version) return;
    if (library.activeId(version) === id) return;
    optimise.close();
    await flushSave();
    const stored = await library.readTree(id);
    if (!(await library.setOpen(version, id))) return;
    showStoredBuild(g, stored);
    forgetDetachedClear();
    classJump.value++;
    clearTargets();
    publishIndex(library);
    if (engineOn.peek()) void session.reopen(t0);
  });
}

export function renameBuild(id: string, name: string): Promise<boolean> {
  let done = false;
  return once(async () => {
    const library = await appLibrary();
    done = await library.rename(id, name);
    publishIndex(library);
  }).then(() => done);
}

/** Copies a build under "Name (copy)"; the copy is not opened. */
export function copyBuild(id: string): Promise<void> {
  return once(async () => {
    const library = await appLibrary();
    const entry = library.index().entries.find((e) => e.id === id);
    if (!entry) return;
    const suffix = " (copy)";
    // the copy is made from what is stored: bring the last changes of the open build there first
    await flushSave();
    await library.copy(id, `${entry.name.slice(0, MAX_NAME - suffix.length)}${suffix}`);
    publishIndex(library);
  });
}

export function deleteBuild(id: string): Promise<void> {
  return once(async () => {
    const library = await appLibrary();
    if (await library.markDeleted(id)) justDeleted.value = new Set([...justDeleted.peek(), id]);
    publishIndex(library);
  });
}

export function undoDelete(id: string): Promise<void> {
  return once(async () => {
    const library = await appLibrary();
    if (await library.restore(id)) {
      justDeleted.value = new Set([...justDeleted.peek()].filter((x) => x !== id));
    }
    publishIndex(library);
  });
}
