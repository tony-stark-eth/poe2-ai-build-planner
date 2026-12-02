import { type GuideBlocksOptions, guideBlocks, type PrintBlock, printBlocks } from "./blocks";
import type { Guide } from "./guide";

export { formatGuideNumber } from "./blocks";

const PREFIX = { title: "# ", h2: "## ", h3: "### ", paragraph: "" } as const;

/** An item under another item (a choice under its quest, a detail under its gear piece) is indented as Markdown nests it. */
function blockLine(block: PrintBlock): string {
  return block.kind === "item"
    ? `${"  ".repeat(block.depth)}${block.marker} ${block.text}`
    : `${PREFIX[block.kind]}${block.text}`;
}

/** The guide as Markdown in English. The same guide always gives the same string; it ends with one newline. */
export function guideText(guide: Guide, options?: GuideBlocksOptions): string {
  const blocks = printBlocks(guideBlocks(guide, options));
  let out = "";
  blocks.forEach((block, i) => {
    const before = blocks[i - 1];
    // A blank line between blocks, none between the items of one list.
    if (before !== undefined) out += before.kind === "item" && block.kind === "item" ? "\n" : "\n\n";
    out += blockLine(block);
  });
  return `${out}\n`;
}
