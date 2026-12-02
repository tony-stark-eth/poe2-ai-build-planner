/**
 * The guide as a PDF file, written by hand: no library, no compression, no date, no random id. The same guide gives the same
 * bytes. The file is PDF 1.4 with plain objects and the standard fonts Helvetica and Helvetica-Bold (nothing is embedded), the
 * text in WinAnsi. The content comes from `guideBlocks`, the same list the Markdown text is written from.
 */
import { type GuideBlocksOptions, guideBlocks, type PrintBlock, printBlocks } from "./blocks";
import type { Guide } from "./guide";
import { WIDTHS_BOLD, WIDTHS_REGULAR } from "./pdf-widths";

/** A4 portrait in points, and the margin on all four sides. */
export const PDF_PAGE = { width: 595.28, height: 841.89, margin: 56 } as const;

const LEADING = 1.4;
const SIZES = { title: 18, h2: 14, h3: 11, paragraph: 10, item: 10, footer: 8 } as const;
/** Space above a block, in points. */
const SPACE_BEFORE = { title: 0, h2: 16, h3: 9, paragraph: 5, item: 5 } as const;
const SPACE_BETWEEN_ITEMS = 1.5;
const MIN_HANGING = 16;
const DEPTH_INDENT = 14;
const FOOTER_BASELINE = 40;
const TEXT_WIDTH = PDF_PAGE.width - 2 * PDF_PAGE.margin;

/** Unicode code points of WinAnsi codes 128 to 159 (Windows-1252); the other codes equal their Unicode value. */
const WIN_ANSI_HIGH: Readonly<Record<number, number>> = {
  8364: 0x80,
  8218: 0x82,
  402: 0x83,
  8222: 0x84,
  8230: 0x85,
  8224: 0x86,
  8225: 0x87,
  710: 0x88,
  8240: 0x89,
  352: 0x8a,
  8249: 0x8b,
  338: 0x8c,
  381: 0x8e,
  8216: 0x91,
  8217: 0x92,
  8220: 0x93,
  8221: 0x94,
  8226: 0x95,
  8211: 0x96,
  8212: 0x97,
  732: 0x98,
  8482: 0x99,
  353: 0x9a,
  8250: 0x9b,
  339: 0x9c,
  382: 0x9e,
  376: 0x9f,
};
const BULLET = 0x95;

/** WinAnsi codes the width table has no width for (they are undefined in WinAnsi). */
const UNDEFINED_CODES = new Set([0x7f, 0x81, 0x8d, 0x8f, 0x90, 0x9d]);

/** The text as a string whose character codes are WinAnsi codes; what is not in WinAnsi becomes "?" and is reported once. */
function toWinAnsi(text: string, replaced: Set<string>): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    let code: number | undefined;
    // A line break or a tab inside a text (PoB2 puts them into some quest options) is white space, not a missing character.
    if (cp === 9 || cp === 10 || cp === 13) code = 32;
    else if (cp >= 32 && cp <= 126) code = cp;
    else if (cp >= 160 && cp <= 255) code = cp;
    else code = WIN_ANSI_HIGH[cp];
    if (code === undefined || UNDEFINED_CODES.has(code)) {
      replaced.add(ch);
      out += "?";
    } else out += String.fromCharCode(code);
  }
  return out;
}

/** The width of a WinAnsi string in points. */
function widthOf(winAnsi: string, bold: boolean, size: number): number {
  const table = bold ? WIDTHS_BOLD : WIDTHS_REGULAR;
  let units = 0;
  for (let i = 0; i < winAnsi.length; i++) units += table[winAnsi.charCodeAt(i) - 32] ?? 0;
  return (units * size) / 1000;
}

/** The width in points of a text in Helvetica (or Helvetica-Bold) at a size, as the writer measures it. */
export function pdfTextWidth(text: string, bold: boolean, size: number): number {
  return widthOf(toWinAnsi(text, new Set()), bold, size);
}

/** Breaks at spaces by the width table; a word wider than the line is split. */
function wrap(text: string, bold: boolean, size: number, maxWidth: number): string[] {
  const words = text.split(" ").filter((w) => w !== "");
  const lines: string[] = [];
  let current = "";
  const space = widthOf(" ", bold, size);
  for (let word of words) {
    while (widthOf(word, bold, size) > maxWidth) {
      if (current !== "") {
        lines.push(current);
        current = "";
      }
      let cut = 1;
      while (cut < word.length && widthOf(word.slice(0, cut + 1), bold, size) <= maxWidth) cut++;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    if (word === "") continue;
    if (current === "") current = word;
    else if (widthOf(current, bold, size) + space + widthOf(word, bold, size) <= maxWidth)
      current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== "" || lines.length === 0) lines.push(current);
  return lines;
}

type Line = {
  text: string;
  bold: boolean;
  size: number;
  x: number;
  /** The marker of a list item, on its first line, at `markerX`. */
  marker?: { text: string; x: number };
  before: number;
  height: number;
  heading: boolean;
};

function layoutLines(blocks: PrintBlock[], replaced: Set<string>): Line[] {
  const lines: Line[] = [];
  let previous: PrintBlock | undefined;
  for (const block of blocks) {
    const size = SIZES[block.kind];
    const height = size * LEADING;
    const heading = block.kind === "title" || block.kind === "h2" || block.kind === "h3";
    const bold = heading;
    const before =
      block.kind === "item" && previous?.kind === "item" ? SPACE_BETWEEN_ITEMS : SPACE_BEFORE[block.kind];
    const text = toWinAnsi(block.text, replaced);
    if (block.kind === "item") {
      const markerText =
        block.marker === "-" ? String.fromCharCode(BULLET) : toWinAnsi(block.marker, replaced);
      const markerX = PDF_PAGE.margin + block.depth * DEPTH_INDENT;
      const hanging = Math.max(MIN_HANGING, widthOf(markerText, false, size) + 4);
      const x = markerX + hanging;
      const parts = wrap(text, false, size, PDF_PAGE.margin + TEXT_WIDTH - x);
      for (const [i, part] of parts.entries())
        lines.push({
          text: part,
          bold: false,
          size,
          x,
          ...(i === 0 && { marker: { text: markerText, x: markerX } }),
          before: i === 0 ? before : 0,
          height,
          heading: false,
        });
    } else {
      for (const [i, part] of wrap(text, bold, size, TEXT_WIDTH).entries())
        lines.push({
          text: part,
          bold,
          size,
          x: PDF_PAGE.margin,
          before: i === 0 ? before : 0,
          height,
          heading,
        });
    }
    previous = block;
  }
  return lines;
}

type Placed = { line: Line; baseline: number };

/** Puts the lines on pages. A heading moves to the next page when the two lines that follow it would not fit below it. */
function paginate(lines: Line[]): Placed[][] {
  const bottom = PDF_PAGE.margin;
  const top = PDF_PAGE.height - PDF_PAGE.margin;
  const pages: Placed[][] = [[]];
  let y = top;
  lines.forEach((line, i) => {
    let page = pages[pages.length - 1] as Placed[];
    let gap = page.length === 0 ? 0 : line.before;
    if (page.length > 0) {
      let need = gap + line.height;
      if (line.heading) {
        let counted = 0;
        for (let j = i + 1; j < lines.length && counted < 2; j++) {
          const next = lines[j] as Line;
          need += next.before + next.height;
          if (!next.heading) counted++;
        }
      }
      if (y - need < bottom) {
        page = [];
        pages.push(page);
        y = top;
        gap = 0;
      }
    }
    const lineTop = y - gap;
    page.push({ line, baseline: lineTop - line.size * 1.05 });
    y = lineTop - line.height;
  });
  return pages;
}

/** A number as PDF text: at most two decimals, a point, never an exponent. */
function num(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** A WinAnsi string as a PDF literal string: `(`, `)` and `\` escaped, codes above 126 as octal. */
function literal(winAnsi: string): string {
  let out = "(";
  for (let i = 0; i < winAnsi.length; i++) {
    const code = winAnsi.charCodeAt(i);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${winAnsi.charAt(i)}`;
    else if (code > 126 || code < 32) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += winAnsi.charAt(i);
  }
  return `${out})`;
}

const textOp = (font: 1 | 2, size: number, x: number, y: number, winAnsi: string) =>
  `BT /F${font} ${size} Tf ${num(x)} ${num(y)} Td ${literal(winAnsi)} Tj ET`;

function footerLines(guide: Guide): string[] {
  const h = guide.header;
  const left = `Game version ${h.gameVersion ?? "unknown"} · Rules ${h.rulesId} · Campaign ${h.campaignId ?? "none"} · Input ${h.inputId}`;
  return [left];
}

function pageContent(placed: Placed[], footer: string[], number: number, total: number): string {
  const ops: string[] = [];
  for (const { line, baseline } of placed) {
    if (line.marker) ops.push(textOp(1, line.size, line.marker.x, baseline, line.marker.text));
    if (line.text !== "") ops.push(textOp(line.bold ? 2 : 1, line.size, line.x, baseline, line.text));
  }
  const size = SIZES.footer;
  const right = `page ${number} of ${total}`;
  const rightWidth = widthOf(right, false, size);
  // The left text wraps below itself when it is too long for the line next to the page number.
  const leftLines = wrap(footer.join(" "), false, size, TEXT_WIDTH - rightWidth - 12);
  for (const [i, left] of leftLines.entries())
    ops.push(textOp(1, size, PDF_PAGE.margin, FOOTER_BASELINE - i * size * LEADING, left));
  ops.push(textOp(1, size, PDF_PAGE.margin + TEXT_WIDTH - rightWidth, FOOTER_BASELINE, right));
  return ops.join("\n");
}

/** A PDF text string: a plain literal for ASCII, UTF-16BE in hex otherwise. */
function infoString(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return literal(text);
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  return `<${hex}>`;
}

const HEX16 = /^[0-9a-f]{16}$/;

/**
 * The guide as a PDF 1.4 file. `replaced` lists the characters outside WinAnsi that were written as "?", each once, in order of
 * first appearance. Synchronous and pure: no clock, no random numbers, no locale.
 */
export function guidePdf(
  guide: Guide,
  options?: GuideBlocksOptions,
): { bytes: Uint8Array; replaced: string[] } {
  const replaced = new Set<string>();
  const blocks = printBlocks(guideBlocks(guide, options));
  const pages = paginate(layoutLines(blocks, replaced));
  const footer = footerLines(guide);
  const contents = pages.map((placed, i) => pageContent(placed, footer, i + 1, pages.length));

  // Objects: 1 catalog, 2 page tree, 3 and 4 the fonts, 5 the information, then page and content stream per page.
  const objects: string[] = [];
  const pageId = (i: number) => 6 + 2 * i;
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`,
  );
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const title = blocks[0]?.text ?? "Leveling guide";
  objects.push(`<< /Title ${infoString(title)} /Producer (PoE2 Build Planner) >>`);
  contents.forEach((content, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE.width} ${PDF_PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId(i) + 1} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  // One character is one byte: everything above is ASCII, the header comment holds four bytes above 127.
  let file = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(file.length);
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, "0")} 00000 n \n`;
  const h = guide.header;
  const id = HEX16.test(h.inputId) && HEX16.test(h.rulesId) ? `${h.inputId}${h.rulesId}` : null;
  // the first id names the guide's input and rules; the second adds the format, so another wording of the same guide differs
  const version = `${id}${h.format.toString(16).padStart(2, "0")}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R${id === null ? "" : ` /ID [<${id}> <${version}>]`} >>\n`;
  file += `startxref\n${xrefAt}\n%%EOF\n`;

  const bytes = new Uint8Array(file.length);
  for (let i = 0; i < file.length; i++) bytes[i] = file.charCodeAt(i);
  return { bytes, replaced: [...replaced] };
}
