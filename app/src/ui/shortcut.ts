/** The name of the command key on this machine, for tooltips: Cmd on a Mac, Ctrl elsewhere. */
export const commandKey = (): string =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl";
