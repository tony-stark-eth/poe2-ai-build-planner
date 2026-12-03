import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { input } from "./fixtures";
import { assembleGuide, type Guide } from "./guide";
import { guidePdf, PDF_PAGE, pdfTextWidth } from "./pdf";
import { WIDTHS_BOLD, WIDTHS_REGULAR } from "./pdf-widths";

const guide = (over: Parameters<typeof input>[0] = {}): Guide => assembleGuide(input(over));

/** A long guide: the fixture's sections repeated, with distinct labels. */
function longGuide(): Guide {
  const g = guide();
  const sections = [];
  for (let i = 0; i < 12; i++)
    for (const s of g.sections) sections.push({ ...s, label: `${s.label} round ${i + 1}` });
  return { ...g, sections };
}

const text = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};

type Op = { bold: boolean; size: number; x: number; y: number; text: string };

function unescapeLiteral(literal: string): string {
  return literal.replace(/\\([0-7]{3}|.)/g, (_, c: string) =>
    c.length === 3 ? String.fromCharCode(Number.parseInt(c, 8)) : c,
  );
}

/** The pages' text operators, read back from the uncompressed content streams. */
function readPages(file: string): Op[][] {
  const pages: Op[][] = [];
  const re = /\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g;
  for (let m = re.exec(file); m; m = re.exec(file)) {
    const ops: Op[] = [];
    const op = /BT \/F(\d) (\S+) Tf (\S+) (\S+) Td \(((?:\\.|[^\\)])*)\) Tj ET/g;
    for (let o = op.exec(m[2] as string); o; o = op.exec(m[2] as string))
      ops.push({
        bold: o[1] === "2",
        size: Number(o[2]),
        x: Number(o[3]),
        y: Number(o[4]),
        text: unescapeLiteral(o[5] as string),
      });
    pages.push(ops);
  }
  return pages;
}

describe("guidePdf", () => {
  it("gives the same bytes twice, and other bytes for another input id", () => {
    const a = guidePdf(guide()).bytes;
    expect(guidePdf(guide()).bytes).toEqual(a);
    const other = guidePdf(assembleGuide(input({ inputId: "fedcba9876543210" }))).bytes;
    expect(other).not.toEqual(a);
  });

  it("is a well-formed file: cross-reference table, page count, stream lengths", () => {
    const file = text(guidePdf(longGuide()).bytes);
    expect(file.startsWith("%PDF-1.4\n")).toBe(true);
    expect(file.trimEnd().endsWith("%%EOF")).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(file)?.[1]);
    expect(file.slice(xrefAt, xrefAt + 5)).toBe("xref\n");
    const entries = [...file.slice(xrefAt).matchAll(/^(\d{10}) 00000 n \n/gm)];
    expect(entries.length).toBeGreaterThan(10);
    entries.forEach((e, i) => {
      const at = Number(e[1]);
      expect(file.slice(at, at + `${i + 1} 0 obj\n`.length)).toBe(`${i + 1} 0 obj\n`);
    });
    expect(file).toContain(`/Size ${entries.length + 1}`);
    const pageObjects = [...file.matchAll(/\/Type \/Page /g)].length;
    expect(pageObjects).toBeGreaterThan(3);
    expect(file).toContain(`/Count ${pageObjects}`);
    const streams = [...file.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)];
    expect(streams.length).toBe(pageObjects);
    for (const s of streams) expect(s[2]?.length).toBe(Number(s[1]));
  });

  it("writes only the title and the producer as information, and an id from the input id and the rules id, the second with the format", () => {
    const file = text(guidePdf(guide()).bytes);
    expect(file).toContain(
      "/Title (Leveling guide: Class X / Ascendancy Y, Skill Z) /Producer (PoE2 Build Planner)",
    );
    expect(file).not.toMatch(/CreationDate|ModDate/);
    const id = "0123456789abcdefaaaabbbbccccdddd";
    expect(file).toContain(`/ID [<${id}> <${id}1f>]`);
    const none = text(guidePdf(assembleGuide(input({ inputId: "short" }))).bytes);
    expect(none).not.toContain("/ID");
  });

  it("breaks a long guide over pages with a footer on each and no heading at the end of a page", () => {
    const pages = readPages(text(guidePdf(longGuide()).bytes));
    expect(pages.length).toBeGreaterThan(3);
    pages.forEach((ops, i) => {
      const footer = ops.filter((o) => o.size === 8);
      const right = footer.find((o) => o.x > 300);
      expect(right?.text).toBe(`page ${i + 1} of ${pages.length}`);
      const left = footer.find((o) => o.x === PDF_PAGE.margin);
      expect(left?.text).toBe(
        "Game version 9.9.9 · Rules aaaabbbbccccdddd · Campaign 1111222233334444 · Input 0123456789abcdef",
      );
      const body = ops.filter((o) => o.size !== 8);
      const last = body[body.length - 1] as Op;
      expect(last.bold, `page ${i + 1} ends with "${last.text}"`).toBe(false);
    });
  });

  it("keeps every line inside the text width", () => {
    const long = guide({
      build: { ...input().build, goal: `${"Damage and more damage ".repeat(40)}${"x".repeat(200)}` },
    });
    const pages = readPages(text(guidePdf(long).bytes));
    const max = PDF_PAGE.width - 2 * PDF_PAGE.margin;
    let lines = 0;
    for (const ops of pages)
      for (const o of ops) {
        lines++;
        expect(o.x + pdfTextWidth(o.text, o.bold, o.size) - PDF_PAGE.margin, o.text).toBeLessThanOrEqual(
          max + 0.01,
        );
      }
    expect(lines).toBeGreaterThan(30);
  });

  it("replaces a character outside WinAnsi by a question mark and reports it once", () => {
    const g = guide();
    const odd = { ...g, assumptions: ["Arrow → and arrow → again, smile \u{1F600}", "Fine: ä ( ) \\ –"] };
    const { bytes, replaced } = guidePdf(odd);
    expect(replaced).toEqual(["→", "\u{1F600}"]);
    const all = readPages(text(bytes))
      .flat()
      .map((o) => o.text);
    expect(all).toContain("Arrow ? and arrow ? again, smile ?");
    // Parentheses, backslash and a-umlaut survive the escape; the en dash is WinAnsi 150.
    expect(all).toContain("Fine: ä ( ) \\ \u0096");
  });

  it("writes a line break or a tab inside a text as a space and does not report it", () => {
    const g = guide();
    const { bytes, replaced } = guidePdf({ ...g, assumptions: ["Gained\n\t+1 Charm Slot"] });
    expect(replaced).toEqual([]);
    expect(
      readPages(text(bytes))
        .flat()
        .map((o) => o.text),
    ).toContain("Gained +1 Charm Slot");
  });

  it("reports nothing for text WinAnsi holds", () => {
    expect(guidePdf(guide()).replaced).toEqual([]);
  });

  it("prints the number of a new Support Gem and the fixed sentence only when a gem carries one", () => {
    const plain = text(guidePdf(guide()).bytes);
    expect(plain).not.toContain("more damage");
    expect(plain).not.toContain("A percentage next to");
    const answers = (input().answers ?? []).map((a) => ({
      ...a,
      supports: a.supports.map((g) => ({ ...g, adds: 0.18 })),
    }));
    const file = text(guidePdf(guide({ answers })).bytes);
    expect(file).toContain("about 18 % more damage");
    expect(file).toContain("A percentage next to a new Support Gem");
  });
});

describe("width table", () => {
  it("holds the AFM widths checked by hand", () => {
    expect(WIDTHS_REGULAR[0]).toBe(278);
    expect(WIDTHS_REGULAR["A".charCodeAt(0) - 32]).toBe(667);
    expect(WIDTHS_BOLD["A".charCodeAt(0) - 32]).toBe(722);
    expect(WIDTHS_REGULAR.length).toBe(224);
    expect(WIDTHS_BOLD.length).toBe(224);
  });
});

// Not a check: GUIDE_PDF_OUT=<directory> writes the two PDFs for a look with a foreign tool (poppler, qpdf).
describe.skipIf(!process.env.GUIDE_PDF_OUT)("PDF files for a foreign tool", () => {
  it("writes the fixture guide and the long guide", () => {
    const dir = process.env.GUIDE_PDF_OUT as string;
    writeFileSync(`${dir}/fixture.pdf`, guidePdf(guide()).bytes);
    writeFileSync(`${dir}/long.pdf`, guidePdf(longGuide()).bytes);
  });

  it("carries the helper lines and How to play in the width table's alphabet", () => {
    const h = {
      id: "h.a",
      name: "Alpha",
      role: "buff",
      gemLevel: 1,
      spirit: 100,
      gain: 0.1,
    };
    const base = input();
    const g = assembleGuide(
      input({
        build: { ...base.build, companions: { exclude: [] } },
        answers: (base.answers ?? []).map((a) => ({ ...a, companions: [h] })),
        skillTexts: { "h.a": { role: "buff", description: "Invented text." } },
      }),
    );
    const lines = readPages(text(guidePdf(g).bytes))
      .flat()
      .map((o) => o.text)
      .join("\n");
    expect(lines).toContain("Helper skills: Alpha (buff, Spirit 100)");
    expect(lines).toContain("How to play");
    expect(lines).toContain("Path of Building says: Invented text.");
    expect(guidePdf(g).replaced).toEqual([]);
  });
});
