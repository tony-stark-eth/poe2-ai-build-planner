/** The index of the library as the page shows it: set when the library opens and after every change the page makes. */
import { signal } from "@preact/signals";
import type { Library, LibraryIndex } from "./library";

export const libraryIndex = signal<LibraryIndex | null>(null);

/** Shows the library's index as it is now. */
export function publishIndex(library: Library): void {
  libraryIndex.value = library.index();
}
