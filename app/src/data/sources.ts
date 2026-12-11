/**
 * Where the passive tree export comes from. The app downloads it at run time;
 * no game data is stored in this repository.
 *
 * Switching to another export (for example the 1.0 launch) is a change to this file only.
 */
export interface TreeSource {
  /** Human readable name of the export version. */
  readonly version: string;
  /** Pinned commit of grindinggear/poe2-skilltree-export. */
  readonly commit: string;
  readonly baseUrl: string;
}

/** The exports the app offers, newest first. The player may choose another than the newest (see tree-version.ts). */
export const TREE_SOURCES: readonly TreeSource[] = [
  {
    version: "1.0.0",
    commit: "73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18",
    baseUrl: "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export",
  },
  {
    version: "0.5.5",
    commit: "bd87e6512c92b868542eddfb1ba4ea8b6dc2da36",
    baseUrl: "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export",
  },
];

/** The newest export: the default for callers that need one. */
export const TREE_SOURCE: TreeSource = TREE_SOURCES[0] as TreeSource;

export function dataUrl(source: TreeSource = TREE_SOURCE): string {
  return `${source.baseUrl}/${source.commit}/data.json`;
}

/** Base URL for the atlas files (`assets/*.json`) of the same commit; used from M1 on. */
export function assetsUrl(source: TreeSource = TREE_SOURCE): string {
  return `${source.baseUrl}/${source.commit}/assets/`;
}
