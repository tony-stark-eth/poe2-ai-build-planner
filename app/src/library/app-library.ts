/** The one library of the page, over the app's store. Opened once by `load`; the engine session waits for it. */
import { appStore } from "../data/kv";
import { type Library, openLibrary } from "./library";

let resolveOpen: (l: Promise<Library>) => void = () => {};
const opened = new Promise<Library>((resolve) => {
  resolveOpen = (l) => resolve(l);
});
let started: Promise<Library> | undefined;

/** Opens the library (the first call does it, later calls answer the same promise). */
export function openAppLibrary(chosenVersion: string): Promise<Library> {
  if (!started) {
    started = openLibrary(appStore(), { now: Date.now, chosenVersion });
    resolveOpen(started);
  }
  return started;
}

/** The library once `load` has opened it. */
export function appLibrary(): Promise<Library> {
  return opened;
}
