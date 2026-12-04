// PoB codes: a build's XML, zlib-compressed, as Base64 with "-" and "_" in place of "+" and "/". The browser does the
// compression (CompressionStream / DecompressionStream, format "deflate" = zlib).

export class PobCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PobCodeError";
  }
}

async function collect(stream: ReadableStream<Uint8Array>, maxBytes?: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.byteLength;
    if (maxBytes !== undefined && size > maxBytes) {
      reader.cancel().catch(() => {});
      throw new PobCodeError("This code unpacks to more than a build can hold.");
    }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

async function pipe(
  data: Uint8Array,
  transform: CompressionStream | DecompressionStream,
  maxBytes?: number,
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  // Errors surface on the readable side; the write side only needs to not stay unhandled.
  writer.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  return collect(transform.readable, maxBytes);
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Text of a code without whitespace and with the standard Base64 alphabet and padding; throws on stray characters. */
function normalise(code: string): string {
  const compact = code.replace(/\s+/g, "");
  if (compact === "") throw new PobCodeError("The code is empty");
  const bad = compact.match(/[^A-Za-z0-9+/_=-]/);
  if (bad) throw new PobCodeError(`The code contains a character that is not part of Base64: "${bad[0]}"`);
  const body = compact.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  if (body.includes("=")) throw new PobCodeError("The code has padding in the middle");
  if (body.length % 4 === 1) throw new PobCodeError("The code is cut off (its length cannot be Base64)");
  return body + "=".repeat((4 - (body.length % 4)) % 4);
}

/** The build XML inside a PoB code. Accepts surrounding whitespace, line breaks, and both Base64 alphabets. */
export async function decodePobCode(code: string, maxBytes?: number): Promise<string> {
  const bytes = Uint8Array.from(atob(normalise(code)), (c) => c.charCodeAt(0));
  let raw: Uint8Array;
  try {
    raw = await pipe(bytes, new DecompressionStream("deflate"), maxBytes);
  } catch (e) {
    if (e instanceof PobCodeError) throw e;
    throw new PobCodeError("The code is damaged or is not a PoB code (it does not unpack)");
  }
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(raw).replace(/^﻿/, "");
  if (!xml.trimStart().startsWith("<"))
    throw new PobCodeError("The code unpacks to something that is not a build");
  return xml;
}

/** A PoB code for the build XML. */
export async function encodePobCode(xml: string): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(xml), new CompressionStream("deflate"));
  return toBase64(packed).replace(/\+/g, "-").replace(/\//g, "_");
}
