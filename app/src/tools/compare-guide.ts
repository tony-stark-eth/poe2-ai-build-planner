import { damageFigure } from "../engine/figure";
import { GUIDE_CODE_MAX } from "../engine/guide-code";
import type { Stats } from "../engine/protocol";
import { COMPARE_SETTINGS, type CompareSide, compareView } from "../ui/guide-compare-view";
import { damageFields, KIND_SENTENCE, sentenceOf } from "./common";
import { type JsonValue, READS } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

function sideJson(side: CompareSide): { [key: string]: JsonValue } {
  const s: Stats = side.stats;
  return {
    className: side.className,
    ascendancy: side.ascendancyName === "" ? null : side.ascendancyName,
    mainSkill: side.mainSkill,
    level: side.level,
    numbers: {
      damage: damageFigure(s).value,
      TotalDPS: s.TotalDPS,
      CombinedDPS: s.CombinedDPS,
      ...damageFields(s),
      totalEhp: s.TotalEHP ?? null,
      life: s.Life ?? null,
      energyShield: s.EnergyShield ?? null,
      fireResist: s.FireResist ?? null,
      coldResist: s.ColdResist ?? null,
      lightningResist: s.LightningResist ?? null,
      chaosResist: s.ChaosResist ?? null,
    },
  };
}

/**
 * The numbers of a guide's build next to the build on screen, as the dialog "Compare with a guide" shows them. Read-only:
 * the guide is calculated on a helper and forgotten, the build on screen is not changed and nothing is kept.
 */
export function compareGuideTool(deps: ToolDeps): Tool {
  return {
    name: "compare_guide",
    description:
      "Compares the build on screen with the build of a guide the player found: class, ascendancy, main skill, level, damage, effective hit points, " +
      "life, energy shield and the four resistances of both, calculated by the same engine. Ask the player to copy the Path of Building 2 code of the " +
      "guide's build (not a link) and pass it on exactly as it came; never invent a code and never change it. Nothing of the guide is kept and the code is never " +
      "answered back. `yours` is the build on screen with the numbers of the header, `guide` the guide's build with its own Path of Building 2 settings. " +
      "`notLikeForLike` is a sentence about what the two builds do not share (assumed gear, level, kinds of damage, several passive trees in the code) or null: " +
      "say it with the numbers. `settings` says that each build is calculated with its own settings, so the guide's numbers can be higher than in play. " +
      "`trees` says how many passive trees the code holds and the title of the one that was calculated (the code's selected tree). " +
      KIND_SENTENCE +
      " Refused with a sentence for an empty code, a link, a code that is too long or not a Path of Building 2 build, a passive tree of another game version, " +
      "and while Optimise or the best-build search runs. Does not change the build.",
    annotations: READS,
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          minLength: 1,
          maxLength: GUIDE_CODE_MAX,
          description: "The Path of Building 2 code of the guide's build, unchanged.",
        },
      },
      required: ["code"],
      additionalProperties: false,
    },
    async run(input) {
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so no build can be compared.",
        );
      if (!deps.stats())
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      if (!deps.compareGuide) throw new ToolError("Guides cannot be compared here.");
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError(
          "The build is still being made: its gear and gems are being chosen. Ask again in a moment.",
        );
      let compared: Awaited<ReturnType<NonNullable<ToolDeps["compareGuide"]>>>;
      try {
        compared = await deps.compareGuide(String(input.code));
      } catch (e) {
        throw new ToolError(sentenceOf(e, "The guide's build could not be calculated."));
      }
      if (compared === null)
        throw new ToolError("There is no build with numbers to compare with; make or import a build first.");
      const view = compareView(compared);
      return {
        yours: sideJson(compared.mine),
        guide: sideJson(compared.guide),
        notLikeForLike: view.notLikeForLike,
        settings: COMPARE_SETTINGS,
        trees: compared.trees
          ? { count: compared.trees.count, selectedTitle: compared.trees.selectedTitle }
          : null,
        ...(deps.dataNote && { dataNote: deps.dataNote }),
      };
    },
  };
}
