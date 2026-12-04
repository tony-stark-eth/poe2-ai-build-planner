/**
 * What the planner reads of a guide's build XML before it goes to the engine. Plain string work (no DOM): a wrong root
 * node, unreadable XML or a passive tree the app does not hold makes Path of Building 2 raise an error dialog, and that
 * leaves its worker unusable, so these are refused first.
 */

/** The longest code the comparison takes, in characters. */
export const GUIDE_CODE_MAX = 200_000;

/** The most a guide's code may unpack to, in bytes. */
export const GUIDE_XML_MAX = 4 * 1024 * 1024;

export const GUIDE_STARTING = "The planner is still starting. Try again in a moment.";
export const GUIDE_NOT_POB2 = "This code does not hold a Path of Building 2 build.";
export const GUIDE_POE1 =
  "This is a Path of Building code for Path of Exile 1. Paste a Path of Building 2 code.";

/** The longest tree title the sentence quotes, in characters. */
const TITLE_MAX = 60;

/** The first node of the XML, after an XML declaration, comments and whitespace; null when there is none. */
function rootName(xml: string): string | null {
  const text = xml
    .replace(/^\s*<\?xml[^>]*\?>/, "")
    .replace(/^(\s|<!--[\s\S]*?-->)+/, "")
    .slice(0, 200);
  const m = /^<([A-Za-z][A-Za-z0-9]*)[\s>/]/.exec(text);
  return m ? (m[1] as string) : null;
}

function attribute(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? ((m[1] ?? m[2]) as string) : null;
}

const decode = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** The passive trees a build code holds: how many, the version of each and the title of the one the code has selected. */
export interface GuideTrees {
  count: number;
  versions: (string | null)[];
  /** The title of the selected tree, shortened; null when it has none. */
  selectedTitle: string | null;
}

export function guideTrees(xml: string): GuideTrees {
  const tags = xml.match(/<Spec\b[^<>]*>/g) ?? [];
  const active = Number(attribute(xml.match(/<Tree\b[^<>]*>/)?.[0] ?? "", "activeSpec"));
  // PoB2 takes the number or 1, and the last tree when the number is larger than the count (TreeTab:SetActiveSpec)
  const selected = tags[Number.isInteger(active) && active >= 1 ? Math.min(active, tags.length) - 1 : 0];
  const raw = selected ? attribute(selected, "title") : null;
  const title = raw === null ? "" : decode(raw).trim();
  return {
    count: tags.length,
    versions: tags.map((t) => attribute(t, "treeVersion")),
    selectedTitle:
      title === "" ? null : title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title,
  };
}

/**
 * The sentence why the planner will not calculate this build XML, or null when it may. `treeVersion` is the passive tree
 * version the rules name (null while they are not loaded).
 */
export function guideCodeRefusal(xml: string, treeVersion: string | null): string | null {
  const root = rootName(xml);
  if (root === "PathOfBuilding") return GUIDE_POE1;
  if (root !== "PathOfBuilding2") return GUIDE_NOT_POB2;
  if (treeVersion === null) return GUIDE_STARTING;
  for (const version of guideTrees(xml).versions) {
    if (version === null)
      return `This guide's code has a passive tree without a version; the planner calculates version ${treeVersion} only, so it cannot compare it.`;
    if (version !== treeVersion)
      return `This guide's code has a passive tree for version ${version}; the planner calculates version ${treeVersion} only, so it cannot compare it.`;
  }
  return null;
}
