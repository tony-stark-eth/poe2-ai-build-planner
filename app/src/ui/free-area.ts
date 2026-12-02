/**
 * The part of the tree that nothing covers, as two offsets from the top and the bottom of the canvas (CSS pixels): on a
 * phone the row with Node value lies over the top and the floating buttons, with the sheet below them, over the bottom.
 * Search jumps, class jumps and Fit centre or frame inside it. Wider screens have no covered strip.
 */
export function freeArea(host: HTMLElement): { top: number; bottom: number } {
  if (!window.matchMedia("(max-width: 640px)").matches) return { top: 0, bottom: 0 };
  const box = host.getBoundingClientRect();
  const row = document.querySelector(".heat-control")?.getBoundingClientRect();
  const floating = document.querySelector(".float-actions")?.getBoundingClientRect();
  const top = row && row.height > 0 ? Math.max(0, row.bottom - box.top) + 8 : 8;
  const bottom = floating && floating.height > 0 ? Math.max(0, box.bottom - floating.top) + 8 : 24;
  return { top, bottom };
}
