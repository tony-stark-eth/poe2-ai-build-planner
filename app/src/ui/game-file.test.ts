import { describe, expect, it, vi } from "vitest";
import { type BytesFile, saveBytesFile, saveGameFile } from "./game-file";

const file = { json: '{"name":"x"}', fileName: "x [0.5].build" };

describe("saveGameFile", () => {
  it("writes to the place the player picked", async () => {
    const write = vi.fn(async () => {});
    const pick = vi.fn(async () => "/home/me/x.build");
    expect(await saveGameFile(file, { pick, write, copy: vi.fn() })).toBe("saved");
    expect(pick).toHaveBeenCalledWith("x [0.5].build");
    expect(write).toHaveBeenCalledWith("/home/me/x.build", file.json);
  });

  it("writes nothing when the player cancels", async () => {
    const write = vi.fn();
    const copy = vi.fn();
    expect(await saveGameFile(file, { pick: async () => null, write, copy })).toBe("cancelled");
    expect(write).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  });

  it("copies when the dialog or the write fails", async () => {
    const copy = vi.fn(async () => {});
    const pick = async () => {
      throw new Error("plugin missing");
    };
    expect(await saveGameFile(file, { pick, write: vi.fn(), copy })).toBe("copied");
    expect(copy).toHaveBeenCalledWith(file.json);
    const write = async () => {
      throw new Error("denied");
    };
    expect(await saveGameFile(file, { pick: async () => "p", write, copy })).toBe("copied");
  });

  it("downloads in a browser", async () => {
    const download = vi.fn();
    expect(await saveGameFile(file, { download, copy: vi.fn() })).toBe("saved");
    expect(download).toHaveBeenCalledWith("x [0.5].build", file.json);
  });

  it("copies when the download throws, and fails when there is no way left", async () => {
    const download = () => {
      throw new Error("blocked");
    };
    const copy = vi.fn(async () => {});
    expect(await saveGameFile(file, { download, copy })).toBe("copied");
    await expect(saveGameFile(file, { download })).rejects.toThrow();
  });
});

describe("saveBytesFile", () => {
  const pdf: BytesFile = {
    bytes: new Uint8Array([37, 80, 68, 70]),
    fileName: "g.pdf",
    mime: "application/pdf",
    filterName: "PDF",
    extension: "pdf",
  };

  it("writes the bytes to the place the player picked", async () => {
    const write = vi.fn(async () => {});
    expect(await saveBytesFile(pdf, { pick: async () => "/home/me/g.pdf", write })).toBe("saved");
    expect(write).toHaveBeenCalledWith("/home/me/g.pdf", pdf.bytes);
  });

  it("writes nothing when the player cancels", async () => {
    const write = vi.fn();
    expect(await saveBytesFile(pdf, { pick: async () => null, write })).toBe("cancelled");
    expect(write).not.toHaveBeenCalled();
  });

  it("downloads in a browser", async () => {
    const download = vi.fn();
    expect(await saveBytesFile(pdf, { download })).toBe("saved");
    expect(download).toHaveBeenCalledWith(pdf);
  });

  it("fails when the dialog or the write fails, or when there is no way", async () => {
    const boom = async () => {
      throw new Error("denied");
    };
    expect(await saveBytesFile(pdf, { pick: boom, write: vi.fn() })).toBe("failed");
    expect(await saveBytesFile(pdf, { pick: async () => "p", write: boom })).toBe("failed");
    expect(await saveBytesFile(pdf, {})).toBe("failed");
  });
});
