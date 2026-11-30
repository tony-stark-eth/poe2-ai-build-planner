/**
 * What stands where the numbers would be in tree mode: why there are none, what works and when they come, and, when the app
 * lists an older version that Path of Building 2 knows, how to get numbers now (the button below carries that text).
 */
export function treeModeSentence(olderVersion: string | null): string {
  const sentences = [
    "Path of Building 2 does not know this version of the tree yet, so there are no numbers.",
    "Planning, search and the export for the game work; the numbers come with an update of the app, usually within days of a new game version.",
  ];
  if (olderVersion) sentences.push(`To see numbers now, press "Use ${olderVersion} with numbers".`);
  return sentences.join(" ");
}
