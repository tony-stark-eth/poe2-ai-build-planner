// The tools that change the library: list_builds, open_build, create_build, copy_build, apply_proposal, update_build, set_unique.
// They change only what the interface can change (the same session functions), save a version before every change so
// that the player can take it back, show a notice in the app, and delete nothing. Every number they answer with comes from
// the engine, through the same summary `get_build` gives.
import { type GearTier, WEAR_SLOTS, type WearSlot } from "../engine/protocol";
import { DEFAULT_BUILD_NAME } from "../library/library";
import { changedChoices } from "../optimizer";
import {
  type Attribute,
  allocate,
  type BuildState,
  deallocate,
  invariantProblems,
  setAttribute,
} from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import { KIND_SENTENCE, sentenceOf } from "./common";
import { buildSummary } from "./get-build";
import { type JsonSchema, type JsonValue, READS, WRITES } from "./schema";
import { type AssistantDeps, type Tool, type ToolDeps, ToolError } from "./types";

const GEAR_TIERS: GearTier[] = ["starter", "typical", "strong"];
const ATTRIBUTES: Attribute[] = ["strength", "dexterity", "intelligence"];
const MAX_LISTED = 40;
const MAX_NAME = 60;

export const assistantOf = (deps: ToolDeps): AssistantDeps => {
  if (!deps.assistant)
    throw new ToolError("This version of the planner cannot read or change the list of builds.");
  return deps.assistant;
};

/** The assistant's access, refused with "busy" while a search or the guide of the player runs. */
function writer(deps: ToolDeps): AssistantDeps {
  const a = assistantOf(deps);
  const busy = a.busy();
  if (busy !== null) throw new ToolError(`Busy: ${busy} Ask again when it has ended.`);
  if (!deps.graph()) throw new ToolError("The passive tree is not loaded yet.");
  return a;
}

/** The id of the open build, when the engine holds it with numbers; a sentence otherwise. */
function openBuildId(a: AssistantDeps): string {
  const id = a.openId();
  if (id === null || !a.ready())
    throw new ToolError(
      "No build with numbers is open. Open one with open_build (list_builds shows them) or make one with create_build.",
    );
  return id;
}

export const norm = (text: string): string => text.trim().toLowerCase();

/** The entry of `names` that `typed` names, ignoring case; undefined when none does. */
export const matchName = (names: readonly string[], typed: string): string | undefined =>
  names.find((n) => norm(n) === norm(typed));

export function unknownName(what: string, typed: string, names: readonly string[]): ToolError {
  const shown = names.slice(0, MAX_LISTED).join(", ");
  const more = names.length > MAX_LISTED ? `, and ${names.length - MAX_LISTED} more` : "";
  return new ToolError(`There is no ${what} called "${typed}". Valid names: ${shown}${more}.`);
}

/** The summary of the build on screen with some fields in front. */
const withSummary = (deps: ToolDeps, front: { [key: string]: JsonValue }): JsonValue => ({
  ...front,
  ...(buildSummary(deps) as { [key: string]: JsonValue }),
});

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "12 nodes added" and "3 removed" for the nodes the two states differ in; empty when they hold the same. */
function nodeParts(before: BuildState, after: BuildState): string[] {
  let added = 0;
  let removed = 0;
  for (const i of after.allocated) if (!before.allocated.has(i)) added++;
  for (const i of before.allocated) if (!after.allocated.has(i)) removed++;
  const parts: string[] = [];
  if (added > 0) parts.push(`${plural(added, "node", "nodes")} added`);
  if (removed > 0) parts.push(`${removed} removed`);
  return parts;
}

/** Waits until `done` is true, polling; false when `ms` ran out. */
async function until(done: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 20));
  }
  return true;
}

const OPEN_FIRST =
  "Order for a request such as 'make the best build for class X with skill Y from level Z': create_build, then optimise, " +
  "then apply_proposal, then get_guide. ";

export function listBuildsTool(deps: ToolDeps): Tool {
  return {
    name: "list_builds",
    description:
      "Lists the builds the player has saved in the planner: id, name, class, ascendancy, level, main skill, game version, " +
      "which one is open and whether an assistant changed it. Only the open build has numbers (get_build). " +
      "Use the id with open_build or copy_build. Takes no input.",
    annotations: READS,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const a = assistantOf(deps);
      return {
        gameVersion: deps.treeVersion(),
        open: a.openId(),
        builds: a.entries().map((e) => ({ ...e })),
      };
    },
  };
}

export function openBuildTool(deps: ToolDeps): Tool {
  return {
    name: "open_build",
    description:
      "Opens a saved build in the planner (the player sees it change), so that get_build, optimise and the other tools work on " +
      "it. Takes the id from list_builds. Changes which build is open, nothing in any build, and deletes nothing. " +
      "Answers what get_build answers for it, or says that the build has no numbers.",
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, description: "The id of the build, from list_builds." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const id = String(input.id).trim();
      const entries = a.entries();
      const entry = entries.find((e) => e.id === id);
      if (!entry)
        throw new ToolError(
          `There is no build with the id "${id}". The ids are: ${entries.map((e) => e.id).join(", ") || "(none)"}.`,
        );
      if (entry.gameVersion !== deps.treeVersion())
        throw new ToolError(
          `That build belongs to game version ${entry.gameVersion}; the planner shows ${deps.treeVersion()}. The player has to choose that version first.`,
        );
      if (!(entry.open && a.ready())) {
        const r = await a.open(id);
        if ("error" in r) throw new ToolError(r.error);
        if (!r.numbers)
          return {
            opened: id,
            numbers: null,
            note: "The build is open, but it has no numbers: it was saved without its calculation. The player can import it again.",
          };
      }
      return withSummary(deps, { opened: id });
    },
  };
}

export function createBuildTool(deps: ToolDeps): Tool {
  return {
    name: "create_build",
    description:
      "Makes a new build from nothing, the way the New build dialog does, saves it as a new entry in the player's list and opens " +
      "it. Takes the class, the ascendancy (optional), the character level, the main skill by its name, the gear tier " +
      '("starter", "typical" or "strong"; assumed gear, default typical) and helperSkills (curses, marks, buffs the planner ' +
      "chooses; default true). When the open build is still empty (named " +
      `"${DEFAULT_BUILD_NAME}", nothing allocated, never calculated), the new build takes over its entry and its id instead of ` +
      "adding one; that empty build is saved first, so Undo brings it back. Any other build stays as it was. " +
      "An unknown name is answered with the valid ones. " +
      "Answers what get_build answers for the new build; the planner shows a notice with an Undo. " +
      KIND_SENTENCE +
      " " +
      OPEN_FIRST +
      "A new build has no passive points spent: call optimise next.",
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        className: { type: "string", minLength: 1, description: "The class, for example Witch." },
        ascendancy: { type: "string", description: "The ascendancy of the class; leave out for none." },
        level: { type: "integer", minimum: 1, maximum: 100, description: "The character level, 1 to 100." },
        skill: {
          type: "string",
          minLength: 1,
          description: "The main skill by name, for example Raging Spirits.",
        },
        gearTier: {
          type: "string",
          enum: GEAR_TIERS,
          description:
            "Assumed gear. Default typical. starter: what drops while levelling and in the first maps; typical: solid gear after some weeks, bought cheaply or crafted simply; strong: what characters at the top of the ladder wear. A guide or build says what each assumes.",
        },
        helperSkills: {
          type: "boolean",
          description: "Add helper skills (curses, marks, buffs). Default true.",
        },
      },
      required: ["className", "level", "skill"],
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const choices = await a.choices();
      if ("error" in choices) throw new ToolError(choices.error);
      const className = matchName(choices.classes, String(input.className));
      if (!className) throw unknownName("class", String(input.className), choices.classes);
      let ascendancy: string | null = null;
      if (typeof input.ascendancy === "string" && input.ascendancy.trim() !== "") {
        const names = choices.ascendancies.filter((x) => x.className === className).map((x) => x.name);
        ascendancy = matchName(names, input.ascendancy) ?? null;
        if (!ascendancy) throw unknownName(`ascendancy of ${className}`, input.ascendancy, names);
      }
      const skills = await a.skills();
      if ("error" in skills) throw new ToolError(skills.error);
      const typed = String(input.skill);
      const skill = skills.find((s) => norm(s.name) === norm(typed) || s.id === typed.trim());
      if (!skill) {
        const near = skills.filter((s) => norm(s.name).includes(norm(typed))).map((s) => s.name);
        throw unknownName("skill", typed, near.length > 0 ? near : skills.map((s) => s.name));
      }
      const made = await a.make({
        className,
        ascendancy,
        level: Number(input.level),
        skillId: skill.id,
        gearTier: (input.gearTier as GearTier | undefined) ?? "typical",
        helperSkills: input.helperSkills !== false,
      });
      if ("error" in made) throw new ToolError(made.error);
      await a.announce({
        kind: "made",
        id: made.id,
        name: made.name,
        previousId: made.previousId,
        rev: made.rev,
      });
      await a.settle();
      if (!a.ready())
        throw new ToolError(
          "The build was made, but the engine has no numbers for it yet. Ask get_build again in a moment.",
        );
      return withSummary(deps, { created: { id: made.id, name: made.name } });
    },
  };
}

export function copyBuildTool(deps: ToolDeps): Tool {
  return {
    name: "copy_build",
    description:
      "Copies a saved build into a new entry named 'Name (copy)' or the name given. The copy is not opened (open_build opens it). " +
      "Use it to try changes on a copy and keep the original. Takes the id from list_builds; without an id the open build is copied. " +
      "Nothing existing is changed or deleted.",
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, description: "The build to copy; default the open build." },
        name: { type: "string", minLength: 1, description: "The name of the copy, up to 60 characters." },
      },
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const entries = a.entries();
      const id = typeof input.id === "string" ? input.id.trim() : a.openId();
      if (id === null)
        throw new ToolError("No build is open. Give the id of the build to copy (list_builds).");
      if (!entries.some((e) => e.id === id))
        throw new ToolError(
          `There is no build with the id "${id}". The ids are: ${entries.map((e) => e.id).join(", ") || "(none)"}.`,
        );
      const name = typeof input.name === "string" ? input.name.trim() : null;
      if (name !== null && (name === "" || name.length > MAX_NAME))
        throw new ToolError(`The name must have 1 to ${MAX_NAME} characters.`);
      const copy = await a.copy(id, name);
      if ("error" in copy) throw new ToolError(copy.error);
      return {
        copied: { from: id, id: copy.id, name: copy.name },
        note: "The copy is in the player's list and is not open. open_build opens it.",
      };
    },
  };
}

export function applyProposalTool(deps: ToolDeps): Tool {
  return {
    name: "apply_proposal",
    description:
      "Applies a proposal of the last optimise run to the open build, the way the Apply button does, including choosing the " +
      "support gems and helper skills again for the new tree. The proposal is the one optimise answered (its proposalId), " +
      "or another of its proposals, named by id or by number. The previous state is saved first; the player sees a notice " +
      "with an Undo. Answers what changed and the engine's new numbers. Fails with a sentence when there is no proposal or a search is running. " +
      KIND_SENTENCE,
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        proposal: {
          type: "string",
          description:
            'Which proposal: its id ("safe", "balanced", "bold") or its number from optimise\'s list ("1", "2", "3"). Default the one shown.',
        },
      },
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const id = openBuildId(a);
      const optimise = deps.optimise;
      if (optimise.phase.peek() !== "proposal" || !optimise.proposal.peek())
        throw new ToolError("There is no proposal to apply. Run optimise first, then apply its proposal.");
      if (typeof input.proposal === "string" && input.proposal.trim() !== "") {
        const typed = norm(input.proposal);
        const rows = optimise.candidates.peek() ?? [];
        const row = rows.find((r, i) => r.kind === typed || String(i + 1) === typed);
        if (!row) {
          const shown = optimise.chosenKind.peek() ?? "only";
          if (typed !== shown && typed !== "1")
            throw new ToolError(
              `There is no proposal "${input.proposal}". The proposals are: ${rows.map((r, i) => `${r.kind} (${i + 1})`).join(", ") || "only the one shown"}.`,
            );
        } else {
          // a check of another proposal may still be running: chooseCandidate does nothing then
          await until(() => !optimise.choosing.peek(), 60_000);
          if (row.kind !== optimise.chosenKind.peek()) {
            optimise.chooseCandidate(row.kind);
            await until(() => !optimise.choosing.peek(), 60_000);
            if (!(optimise.candidates.peek() ?? []).some((r) => r.kind === row.kind))
              throw new ToolError(`The proposal "${row.kind}" is not offered any more. Run optimise again.`);
            if (optimise.chosenKind.peek() !== row.kind)
              throw new ToolError(
                `Another proposal was being checked meanwhile, so "${row.kind}" was not chosen. Nothing was changed; ask again.`,
              );
          }
        }
      }
      const proposal = optimise.proposal.peek();
      if (!proposal || optimise.phase.peek() !== "proposal")
        throw new ToolError("The proposal is gone; the build changed meanwhile. Run optimise again.");
      if (proposal.empty)
        return {
          applied: false,
          note: "The search found nothing better than the build as it is, so nothing was applied.",
        };
      const shown = optimise.shown.peek();
      if (
        shown.added.length === 0 &&
        shown.removed.length === 0 &&
        changedChoices(proposal.base, optimise.composed.peek() ?? proposal.base).length === 0
      )
        return {
          applied: false,
          note: "Every part of the proposal is switched off, so nothing was applied.",
        };
      const before = deps.build() as BuildState;
      const rev = await a.saveVersion(id);
      if (rev === null)
        throw new ToolError("The build could not be saved as a version first, so nothing was changed.");
      if (
        optimise.phase.peek() !== "proposal" ||
        optimise.proposal.peek() !== proposal ||
        deps.build() !== before
      )
        throw new ToolError(
          "The build changed meanwhile, so the proposal was not applied. Run optimise again.",
        );
      const shownId = optimise.chosenKind.peek() ?? "only";
      optimise.applyProposal();
      const after = deps.build() as BuildState;
      if (after === before)
        throw new ToolError(
          "The proposal could not be applied: it needs more points than the build has. Nothing was changed.",
        );
      await a.settle();
      const parts = nodeParts(before, after);
      if (a.openId() === id) {
        const name = a.entries().find((e) => e.id === id)?.name ?? "";
        await a.announce({
          kind: "changed",
          id,
          name,
          rev,
          parts: parts.length > 0 ? parts : ["proposal applied"],
        });
      }
      return withSummary(deps, { applied: true, proposal: shownId, changed: parts });
    },
  };
}

/** The unique items the build wears, as the writing tools and `get_uniques` answer them. */
function wearsJson(deps: ToolDeps): JsonValue {
  return deps.uniques.wears().map((w) => ({
    slot: w.slot,
    name: w.name,
    base: w.base,
    levelRequirement: w.levelRequirement,
    worn: w.worn,
    notCalculated: w.notCalculated.slice(0, 5).map((l) => (l.length > 240 ? `${l.slice(0, 237)}...` : l)),
    ...(w.notCalculated.length > 5 && { notCalculatedMore: w.notCalculated.length - 5 }),
    grantsSkill: w.grantsSkill,
  }));
}

export function setUniqueTool(deps: ToolDeps): Tool {
  return {
    name: "set_unique",
    description:
      "Wears a unique item in a place of the open build, or takes the one there off (`name`: null), with the same function the " +
      "interface uses; the previous state is saved first and the player sees a notice with an Undo. Take `slot` and `name` from a " +
      "row of get_uniques. Only for a build the planner made. The build is calculated again with the item worn: gear, Support Gems " +
      "and helper skills are chosen again around it, which takes several seconds, and the call waits for it. The numbers the build " +
      "shows afterwards are exactly the numbers of that row of get_uniques. An item whose level requirement is above the build's level " +
      "is kept in the list but not worn yet (`worn: false` in `wears`; the planner's own piece stays until then). Taking an item off " +
      "puts the planner's assumed piece back. Answers what changed (`wears`) and the engine's new numbers. " +
      KIND_SENTENCE,
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        slot: {
          type: "string",
          enum: [...WEAR_SLOTS],
          description: "The place, as the row of get_uniques names it (a ring is Ring 1 or Ring 2).",
        },
        name: {
          type: ["string", "null"],
          description:
            "The item's name, as the row of get_uniques names it; null takes the item in that place off.",
        },
      },
      required: ["slot", "name"],
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const id = openBuildId(a);
      if (!deps.made())
        throw new ToolError(
          "This build has its own items; only a build the planner made, with assumed gear, can wear unique items.",
        );
      const slot = input.slot as WearSlot;
      const before = deps.uniques.wears();
      const wearing = before.find((w) => w.slot === slot)?.name ?? null;
      let name: string | null = null;
      if (typeof input.name === "string") {
        const typed = input.name.trim();
        if (typed === "")
          throw new ToolError("Name the item, or give null to take the one in that place off.");
        // the engine takes the name as the ranking spells it: use that spelling when the findings know the item
        const state = deps.uniques.state.peek();
        const rows = state.kind === "ready" ? state.findings.rows : [];
        name = rows.find((r) => norm(r.name) === norm(typed))?.name ?? typed;
      } else if (wearing === null)
        return withSummary(deps, {
          changed: [],
          wears: wearsJson(deps),
          note: `Nothing is worn in ${slot}, so nothing was changed.`,
        });
      if (name === wearing)
        return withSummary(deps, {
          changed: [],
          wears: wearsJson(deps),
          note: "The build wears that item there already; nothing was changed.",
        });
      const rev = await a.saveVersion(id);
      if (rev === null)
        throw new ToolError("The build could not be saved as a version first, so nothing was changed.");
      const result = await a.setUnique(slot, name);
      if (result.error) throw new ToolError(result.error);
      await a.settle();
      const part = name === null ? `${wearing} taken off in ${slot}` : `${name} worn in ${slot}`;
      if (a.openId() === id) {
        const entry = a.entries().find((e) => e.id === id)?.name ?? "";
        await a.announce({ kind: "changed", id, name: entry, rev, parts: [part] });
      }
      return withSummary(deps, { changed: [part], wears: wearsJson(deps) });
    },
  };
}

const stringList = (description: string): JsonSchema => ({
  type: "array",
  items: { type: "string", minLength: 1 },
  description,
});

export function updateBuildTool(deps: ToolDeps): Tool {
  return {
    name: "update_build",
    description:
      "Changes the open build, with the same functions the interface uses; the previous state is saved first and the player sees a " +
      "notice with an Undo. Any of: name; level (for a made build the engine makes gear and gems again for it); mainSkill " +
      "(by name; a made build is made again for it, the tree is kept); gearTier; leaveOutSupports and leaveOutHelperSkills (the " +
      "gems or skills, by name, the planner must not choose; the list replaces the old one, an empty list allows all); addNodes and " +
      "removeNodes (skill ids from search_nodes; an added node brings the cheapest connection like a click, a removed node takes " +
      "the nodes that hang on it) and attributes (the choice of strength, dexterity or intelligence for attribute nodes). " +
      "A part the engine or the rules refuse is not written, and the answer says why under refused; the other parts are " +
      "still applied. Answers what changed and the engine's new numbers. Nothing is deleted. " +
      KIND_SENTENCE,
    annotations: WRITES,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1, description: "A new name, up to 60 characters." },
        level: { type: "integer", minimum: 1, maximum: 100, description: "The character level, 1 to 100." },
        mainSkill: { type: "string", minLength: 1, description: "The main skill by name." },
        gearTier: {
          type: "string",
          enum: GEAR_TIERS,
          description: "The assumed gear of a made build.",
        },
        leaveOutSupports: stringList("Support gems the planner must not choose, by name."),
        leaveOutHelperSkills: stringList("Helper skills the planner must not choose, by name."),
        addNodes: { type: "array", items: { type: "integer" }, description: "Skill ids of nodes to add." },
        removeNodes: {
          type: "array",
          items: { type: "integer" },
          description: "Skill ids of nodes to remove.",
        },
        attributes: {
          type: "array",
          description: "The attribute an attribute node gives.",
          items: {
            type: "object",
            properties: {
              nodeId: { type: "integer" },
              attribute: { type: "string", enum: ATTRIBUTES },
            },
            required: ["nodeId", "attribute"],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    async run(input) {
      const a = writer(deps);
      const id = openBuildId(a);
      const graph = deps.graph() as TreeGraph;
      const startState = deps.build() as BuildState;
      const asked = Object.keys(input).filter((k) => input[k] !== undefined);
      if (asked.length === 0)
        throw new ToolError("Say what to change: name, level, mainSkill, gearTier, nodes and so on.");

      const parts: string[] = [];
      const refused: { part: string; reason: string }[] = [];
      let rev: number | null = null;
      const save = async () => {
        if (rev !== null) return;
        rev = await a.saveVersion(id);
        if (rev === null)
          throw new ToolError("The build could not be saved as a version first, so nothing was changed.");
      };
      let stopped = false;
      const part = async (label: string, job: () => Promise<string | null>) => {
        if (stopped) return;
        try {
          const done = await job();
          if (done) parts.push(done);
        } catch (e) {
          if (e instanceof ToolError && e.message.startsWith("The build could not be saved")) throw e;
          refused.push({ part: label, reason: sentenceOf(e, "The engine could not do that.") });
        }
        if (a.openId() !== id) {
          stopped = true;
          refused.push({
            part: "the rest",
            reason: "The open build changed meanwhile, so the remaining parts were not written.",
          });
        }
      };
      const fromEngine = (r: { error: string | null }, done: string): string => {
        if (r.error) throw new ToolError(r.error);
        return done;
      };
      if (typeof input.level === "number" && input.level !== startState.level) {
        await part("level", async () => {
          const level = input.level as number;
          const next = { ...startState, level };
          const used = pointsOf(graph, next);
          if (used.passive.used > used.passive.max)
            throw new ToolError(
              `The tree spends ${used.passive.used} passive points and level ${level} gives ${used.passive.max}. Remove nodes first or choose a higher level.`,
            );
          await save();
          return fromEngine(await a.setLevel(level), `level ${startState.level} to ${level}`);
        });
      }
      if (typeof input.mainSkill === "string") {
        await part("mainSkill", async () => {
          const skills = await a.skills();
          if ("error" in skills) throw new ToolError(skills.error);
          const typed = input.mainSkill as string;
          const skill = skills.find((s) => norm(s.name) === norm(typed) || s.id === typed.trim());
          if (!skill) {
            const near = skills.filter((s) => norm(s.name).includes(norm(typed))).map((s) => s.name);
            throw unknownName("skill", typed, near.length > 0 ? near : skills.map((s) => s.name));
          }
          const current = deps.mainSkill();
          if (current !== null && norm(current) === norm(skill.name)) return null;
          await save();
          return fromEngine(await a.setSkill(skill.id), `main skill ${current ?? "none"} to ${skill.name}`);
        });
      }
      if (typeof input.gearTier === "string") {
        await part("gearTier", async () => {
          // Read after the level and skill parts: they make the build again.
          const made = deps.made();
          if (!made) throw new ToolError("Only a build made by the planner has assumed gear to change.");
          if (input.gearTier === made.gearTier) return null;
          await save();
          return fromEngine(
            await a.setGearTier(input.gearTier as GearTier),
            `gear ${made.gearTier} to ${input.gearTier}`,
          );
        });
      }
      if (Array.isArray(input.leaveOutSupports)) {
        await part("leaveOutSupports", async () => {
          const made = deps.made();
          const known = made?.supportChoices ?? [];
          if (!made || known.length === 0)
            throw new ToolError("Only a build made by the planner has support gems it chooses itself.");
          const ids = (input.leaveOutSupports as string[]).map((typed) => {
            const hit = known.find((k) => norm(k.name) === norm(typed) || k.id === typed.trim());
            if (!hit)
              throw unknownName(
                "support gem",
                typed,
                known.map((k) => k.name),
              );
            return hit.id;
          });
          if (
            sameSet(
              ids,
              known.filter((k) => k.leftOut).map((k) => k.id),
            )
          )
            return null;
          await save();
          return fromEngine(
            await a.setSupports(ids),
            ids.length === 0
              ? "support gems chosen again"
              : `support gems chosen again without ${plural(ids.length, "gem", "gems")}`,
          );
        });
      }
      if (Array.isArray(input.leaveOutHelperSkills)) {
        await part("leaveOutHelperSkills", async () => {
          const made = deps.made();
          const known = made?.helperChoices ?? null;
          if (!made || known === null)
            throw new ToolError("This build has no helper skills the planner chooses.");
          const ids = (input.leaveOutHelperSkills as string[]).map((typed) => {
            const hit = known.find((k) => norm(k.name) === norm(typed) || k.id === typed.trim());
            if (!hit)
              throw unknownName(
                "helper skill",
                typed,
                known.map((k) => k.name),
              );
            return hit.id;
          });
          if (
            sameSet(
              ids,
              known.filter((k) => k.leftOut).map((k) => k.id),
            )
          )
            return null;
          await save();
          return fromEngine(await a.setCompanions(ids), "helper skills chosen again");
        });
      }
      if (input.addNodes !== undefined || input.removeNodes !== undefined || input.attributes !== undefined) {
        await part("nodes", async () => {
          const state = deps.build() as BuildState;
          const next = changedTree(deps, graph, state, input);
          try {
            await a.verify(next);
          } catch (e) {
            throw new ToolError(
              `The engine refused this tree: ${sentenceOf(e, "it could not calculate it")}`,
            );
          }
          await save();
          if (deps.build() !== state)
            throw new ToolError("The tree changed meanwhile, so the node changes were not written.");
          a.applyTree(next);
          await a.settle();
          return nodeParts(state, next).join(", ");
        });
      }
      if (typeof input.name === "string") {
        await part("name", async () => {
          const name = input.name as string;
          if (name.trim() === "" || name.trim().length > MAX_NAME)
            throw new ToolError(`The name must have 1 to ${MAX_NAME} characters.`);
          const before = a.entries().find((e) => e.id === id)?.name;
          if (before === name.trim()) return null;
          await save();
          if (!(await a.rename(id, name))) throw new ToolError("The name could not be changed.");
          return `renamed from '${before ?? ""}'`;
        });
      }
      await a.settle();
      const savedAs = rev as number | null;
      if (parts.length > 0 && savedAs !== null && a.openId() === id) {
        const name = a.entries().find((e) => e.id === id)?.name ?? "";
        await a.announce({ kind: "changed", id, name, rev: savedAs, parts });
      }
      return withSummary(deps, {
        changed: parts,
        refused,
        ...(parts.length === 0 && { note: "Nothing was changed." }),
      });
    },
  };
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x) => b.includes(x));

/** The tree after the changes asked for, or a ToolError that says what the rules refuse. */
function changedTree(
  deps: ToolDeps,
  graph: TreeGraph,
  state: BuildState,
  input: Record<string, unknown>,
): BuildState {
  const indexOf = (nodeId: number): number => {
    const i = graph.indexById.get(nodeId);
    if (i === undefined) throw new ToolError(`There is no node ${nodeId} in this tree.`);
    return i;
  };
  const label = (i: number) => `node ${graph.nodes[i]?.id} ("${graph.nodes[i]?.name}")`;
  let next = state;
  for (const nodeId of (input.removeNodes as number[] | undefined) ?? []) {
    const i = indexOf(nodeId);
    if (!next.allocated.has(i))
      throw new ToolError(`The build does not hold ${label(i)}, so it cannot be removed.`);
    next = deallocate(graph, next, i);
  }
  for (const nodeId of (input.addNodes as number[] | undefined) ?? []) {
    const i = indexOf(nodeId);
    if (next.allocated.has(i)) continue;
    const after = allocate(graph, next, i);
    if (after === next) throw new ToolError(`${label(i)} cannot be connected to the build.`);
    next = after;
  }
  for (const choice of (input.attributes as { nodeId: number; attribute: Attribute }[] | undefined) ?? []) {
    const i = indexOf(choice.nodeId);
    if (!next.allocated.has(i) || !graph.nodes[i]?.attribute)
      throw new ToolError(`${label(i)} is not an attribute node the build holds.`);
    next = setAttribute(graph, next, i, choice.attribute);
  }
  const sameNodes =
    next.allocated.size === state.allocated.size && [...next.allocated].every((i) => state.allocated.has(i));
  const sameChoices = [...next.attributes].every(([i, a]) => state.attributes.get(i) === a);
  if (sameNodes && sameChoices) throw new ToolError("Those changes leave the tree as it is.");
  const problems = invariantProblems(graph, next);
  if (problems.length > 0) throw new ToolError(`The tree would not be valid: ${problems[0]}`);
  const have = deps.points();
  if (have) {
    const now = pointsOf(graph, state);
    const then = pointsOf(graph, next);
    for (const pool of ["passive", "ascendancy"] as const) {
      const used = have[pool].used + (then[pool].used - now[pool].used);
      if (used > have[pool].max)
        throw new ToolError(
          `That spends ${used} ${pool} points and the build has ${have[pool].max}. Remove nodes first or raise the level.`,
        );
    }
  }
  return next;
}
