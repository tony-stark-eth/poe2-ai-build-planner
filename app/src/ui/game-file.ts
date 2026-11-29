// How the build file for the game's build planner reaches the player: a save dialog in the Tauri app, a download in the
// browser, the clipboard when neither works. The ways are injected, so the choice can be tested without any of them.

export interface GameFileText {
  json: string;
  fileName: string;
}

export interface SaveWays {
  /** The Tauri app: the player picks the place; null when they cancel. Absent in a browser. */
  pick?: (fileName: string) => Promise<string | null>;
  /** Writes the text to a place `pick` returned. */
  write?: (path: string, text: string) => Promise<void>;
  /** The browser: offers the text as a download. */
  download?: (fileName: string, text: string) => void;
  copy?: (text: string) => Promise<void>;
}

/** "saved": a file was written or offered; "copied": only the clipboard worked; "cancelled": the player closed the dialog. */
export type SaveOutcome = "saved" | "copied" | "cancelled";

export async function saveGameFile(file: GameFileText, ways: SaveWays): Promise<SaveOutcome> {
  if (ways.pick && ways.write) {
    try {
      const path = await ways.pick(file.fileName);
      if (path === null) return "cancelled";
      await ways.write(path, file.json);
      return "saved";
    } catch {
      // fall through to the clipboard
    }
  } else if (ways.download) {
    try {
      ways.download(file.fileName, file.json);
      return "saved";
    } catch {
      // fall through to the clipboard
    }
  }
  if (!ways.copy) throw new Error("The file could not be saved and there is no clipboard.");
  await ways.copy(file.json);
  return "copied";
}

/** The ways of the running app: Tauri's dialog and file plugins when the app runs in Tauri, else a Blob download. */
export function browserWays(): SaveWays {
  const ways: SaveWays = {};
  if (typeof document !== "undefined") {
    ways.download = (fileName, text) => {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
  }
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    const clipboard = navigator.clipboard;
    ways.copy = (text) => clipboard.writeText(text);
  }
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    // a missing plugin fails the import, which sends the file to the clipboard
    ways.pick = async (fileName) => {
      const { save } = await import("@tauri-apps/plugin-dialog");
      return save({
        defaultPath: fileName,
        filters: [{ name: "Path of Exile 2 build", extensions: ["build"] }],
      });
    };
    ways.write = async (path, text) => {
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      await writeTextFile(path, text);
    };
  }
  return ways;
}
