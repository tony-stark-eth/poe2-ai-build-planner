/** What the build sheet offers next (phone): spend free points with Optimise, or follow the leveling guide. */
export interface NextActionView {
  title: string;
  sentence: string;
  /** The primary button; the other one is the secondary button. */
  primary: "optimise" | "guide";
}

export function nextActionView(free: number, passiveMax: number | null): NextActionView {
  if (free > 0)
    return {
      title: `${free} point${free === 1 ? "" : "s"} not spent`,
      sentence: "Optimise looks for where they help most.",
      primary: "optimise",
    };
  return {
    title: passiveMax === null ? "All points are spent" : `All ${passiveMax} points are spent`,
    sentence: "The leveling guide shows the order to take them, level by level.",
    primary: "guide",
  };
}
