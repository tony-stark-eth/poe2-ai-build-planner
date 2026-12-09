// The list of builds: what the dialog shows and what its buttons do. The library holds the data; this module opens a
// build on screen (tree, marks, history, engine) and keeps the signals the interface reads.
import { computed, signal } from "@preact/signals";
import { optimise, session } from "../engine/app-session";
import { appLibrary } from "../library/app-library";
import { type LibraryEntry, MAX_NAME } from "../library/library";
import { libraryIndex, publishIndex } from "../library/library-state";
import { trackListChange } from "../library/list-gate";
import { assistantNotice, closeAssistantNotice } from "./assistant-notice";
import { versionsWithBuilds } from "./old-builds-view";
import {
  availableSources,
  classJump,
  clearTargets,
  engineOn,
  flushSave,
  forgetDetachedClear,
  graph,
  keepIfLost,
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

/** The other game versions the app offers that hold builds, newest first (each one a button in the dialog). */
export const otherVersions = computed(() =>
  versionsWithBuilds(
    libraryIndex.value?.entries ?? [],
    availableSources().map((s) => s.version),
    source.value.version,
  ),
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
  // a new build waits for the change (`listSettled`): opening a build moves the open entry before the screen follows
  await trackListChange(
    (async () => {
      try {
        await job();
      } catch {
        // the list stays as it was; the player can try again
      } finally {
        busy = false;
      }
    })(),
  );
}

/**
 * Opens another build of the library on screen without reloading the page: the open build is saved, a search in progress
 * stops and its proposal goes, then the build's tree and marks replace the ones on screen and the engine loads its engine
 * part (without one, the engine ends as on a start without an import). The time to the first numbers goes to the Debug panel.
 */
export function openBuild(id: string): Promise<void> {
  return showBuild(id, false);
}

/**
 * Opens a build of the library on screen even when it is the open one already: for a build whose stored state was written
 * under the open entry (the best-build rule's winner), so that the screen and the engine load what is stored.
 */
export function reloadBuild(id: string): Promise<void> {
  return showBuild(id, true);
}

function showBuild(id: string, force: boolean): Promise<void> {
  return once(async () => {
    const t0 = performance.now();
    const g = graph.peek();
    if (!g) return;
    const library = await appLibrary();
    const version = source.peek().version;
    const entry = library.index().entries.find((e) => e.id === id);
    if (!entry || entry.deleted || entry.gameVersion !== version) return;
    if (!force && library.activeId(version) === id) return;
    optimise.close();
    // a reload shows what is stored: the screen's own state must not be written over it first
    if (!force) await flushSave();
    const stored = await library.readTree(id);
    if (!(await library.setOpen(version, id))) return;
    await keepIfLost(library, id, g, stored);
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

/**
 * Puts a saved version of a build back as its stored state (tree, name, engine part) and removes the version. When the build
 * is the open one, the screen and the engine load it the way they load an opened build. False when the version is gone.
 */
export function restoreVersion(id: string, rev: number): Promise<boolean> {
  let done = false;
  return once(async () => {
    const g = graph.peek();
    if (!g) return;
    const library = await appLibrary();
    const entry = library.index().entries.find((e) => e.id === id);
    if (!entry || entry.deleted) return;
    const open = library.activeId(source.peek().version) === id;
    // only the open build has a proposal or a search to close; another entry is stored without touching them
    if (open) optimise.close();
    // a change of the player's waiting to be saved goes first, so that it cannot land on the restored state
    await flushSave();
    if (!(await library.restoreVersion(id, rev))) return;
    done = true;
    if (open) {
      const restored = await library.readTree(id);
      await keepIfLost(library, id, g, restored);
      showStoredBuild(g, restored);
      forgetDetachedClear();
      classJump.value++;
      clearTargets();
      if (engineOn.peek()) void session.reopen(performance.now());
    }
    publishIndex(library);
  }).then(() => done);
}

/** "Restore the version before" in the list: the version saved before the assistant's last change. */
export async function restoreBeforeAssistant(id: string): Promise<boolean> {
  const rev = libraryIndex.peek()?.entries.find((e) => e.id === id)?.assistant;
  if (rev === undefined) return false;
  const done = await restoreVersion(id, rev);
  if (done && assistantNotice.peek()?.change.id === id) closeAssistantNotice();
  return done;
}

/**
 * "Undo" in the notice. For a new build that took over an untouched one, or any change: the saved version comes back. For a
 * new build in an entry of its own: the build that was open opens again and the new one is marked as deleted (the list's
 * usual two steps; it is gone at the next start, and "Undo" in the list brings it back before that).
 */
export async function undoAssistantNotice(): Promise<void> {
  const notice = assistantNotice.peek();
  if (!notice) return;
  const change = notice.change;
  closeAssistantNotice();
  if (change.kind === "changed") {
    await restoreVersion(change.id, change.rev);
  } else if (change.rev !== null) {
    await restoreVersion(change.id, change.rev);
  } else if (change.previousId !== null) {
    await openBuild(change.previousId);
    const library = await appLibrary();
    await library.markDeleted(change.id);
    publishIndex(library);
  }
}
