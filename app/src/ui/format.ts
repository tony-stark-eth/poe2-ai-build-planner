/**
 * Stat texts in the export carry markup: `[Key|Shown text]` and `[Shown text]` for game terms,
 * and `<tag>{text}` for styled parts. Only the shown text is kept.
 */
export function formatStat(text: string): string {
  return text
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2")
    .replace(/\[([^\]]*)\]/g, "$1")
    .replace(/<[a-z]+>\{([^}]*)\}/gi, "$1");
}
