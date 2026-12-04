import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodePobCode, encodePobCode, PobCodeError } from "./pob-code";

// Invented build, not a real one.
const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding2><Build level="42" className="Witch"/><Notes>Grüße — ${"x".repeat(5000)}</Notes></PathOfBuilding2>`;

/** What PoB itself does: zlib, Base64, then "+" to "-" and "/" to "_". */
const likePob = (xml: string) =>
  deflateSync(Buffer.from(xml, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

describe("PoB code", () => {
  it("round-trips the XML, including non-ASCII text", async () => {
    expect(await decodePobCode(await encodePobCode(XML))).toBe(XML);
  });

  it("writes only the URL-safe alphabet", async () => {
    const code = await encodePobCode(
      `<a>${Array.from({ length: 400 }, (_, i) => String.fromCharCode(0xc0 + (i % 60))).join("")}</a>`,
    );
    expect(code).not.toMatch(/[+/]/);
    expect(code).toMatch(/^[A-Za-z0-9_-]+=*$/);
  });

  it("reads a code made by zlib as PoB makes it", async () => {
    expect(await decodePobCode(likePob(XML))).toBe(XML);
  });

  it("our code is a zlib stream that other software unpacks", async () => {
    const { inflateSync } = await import("node:zlib");
    const code = await encodePobCode(XML);
    const bytes = Buffer.from(code.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    expect(inflateSync(bytes).toString("utf8")).toBe(XML);
  });

  it("reads a code made by zlib from a reference build, as `python3 -c zlib.compress` would", async () => {
    const xml = readFileSync(join(__dirname, "../../engine/reference/druid-oracle.xml"), "utf8");
    const code = likePob(xml);
    expect(code.length).toBeLessThan(xml.length);
    expect(await decodePobCode(code)).toBe(xml);
    expect(await decodePobCode(await encodePobCode(xml))).toBe(xml);
  });

  it("accepts whitespace and line breaks around and inside the code", async () => {
    const code = likePob(XML);
    const wrapped = `  \n${code.slice(0, 40)}\r\n${code.slice(40, 100)} \t${code.slice(100)}\n\n`;
    expect(await decodePobCode(wrapped)).toBe(XML);
  });

  it("accepts the standard alphabet and a missing padding", async () => {
    const standard = deflateSync(Buffer.from(XML, "utf8")).toString("base64");
    expect(await decodePobCode(standard)).toBe(XML);
    expect(await decodePobCode(standard.replace(/=+$/, ""))).toBe(XML);
    expect(await decodePobCode(likePob(XML).replace(/=+$/, ""))).toBe(XML);
  });

  it("says what is wrong with damaged input", async () => {
    await expect(decodePobCode("")).rejects.toThrow(/empty/);
    await expect(decodePobCode("   \n ")).rejects.toThrow(/empty/);
    await expect(decodePobCode("abc$def")).rejects.toThrow(/not part of Base64/);
    await expect(decodePobCode("https://pobb.in/abc")).rejects.toThrow(PobCodeError);
    await expect(decodePobCode("A")).rejects.toThrow(/cut off/);
    await expect(decodePobCode("AB=CD")).rejects.toThrow(/padding/);
    // valid Base64 of text that is not zlib
    await expect(decodePobCode(btoa("this is no zlib stream"))).rejects.toThrow(/does not unpack/);
    // a cut-off code: the first half of a real one
    const code = likePob(XML);
    await expect(decodePobCode(code.slice(0, Math.floor(code.length / 2)))).rejects.toThrow(PobCodeError);
    // zlib of something that is not a build
    await expect(decodePobCode(likePob("just words"))).rejects.toThrow(/not a build/);
  });
});

describe("decodePobCode size limit", () => {
  it("refuses a code that unpacks to more than maxBytes, and takes one below it", async () => {
    const xml = `<PathOfBuilding2>${"a".repeat(2_000_000)}</PathOfBuilding2>`;
    const code = await encodePobCode(xml);
    await expect(decodePobCode(code, 1_000_000)).rejects.toThrow(/more than a build can hold/);
    expect(await decodePobCode(code, 3_000_000)).toBe(xml);
    expect(await decodePobCode(code)).toBe(xml);
  });
});
