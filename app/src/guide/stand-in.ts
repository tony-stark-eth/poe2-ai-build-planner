// The stand-in skill of a leveling guide: while the main skill cannot be used yet, the guide calculates with another skill that
// is "like" it. The choice is a pure function of the engine's measures: the app only compares them. Nothing here reads the
// clock, random numbers or the device's locale, so the same measures give the same spans on every run and every device.

import { byName, comparisonFigure, gemAttributes, pickCandidates } from "../best/rule";
import type { SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import type { SkillFactsFile } from "../rules/skill-facts";

/** A change of the stand-in needs at least this much more damage than the skill that is held (a ratio). */
export const STAND_IN_GAIN = 1.1;

/** A stretch of levels played with one stand-in skill; `to` is the last level of it. */
export interface StandInSpan {
  from: number;
  to: number;
  id: string;
  name: string;
}

/** The measure the choice asks for: one build per skill, made from nothing at the level. */
export type StandInMeasure = (level: number, skillIds: readonly string[]) => Promise<RankRow[]>;

/** The level a skill is first usable at: the gem's first level asks for 0 when the data names no requirement, a character starts at 1. */
export const usableLevel = (s: Pick<SkillInfo, "minLevel">): number => Math.max(1, s.minLevel);

/** Whether two lists name the same attributes (order does not matter). */
function sameAttributes(a: readonly string[], b: readonly string[]): boolean {
  const x = [...new Set(a)].sort(byName);
  const y = [...new Set(b)].sort(byName);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/**
 * Whether the stand-in works with the weapon the main skill's gear has: a skill without a weapon restriction fits any
 * weapon; a skill with one fits when it shares a weapon type with the main skill. A main skill without a restriction
 * (a spell) takes only candidates without a restriction.
 */
function fitsWeapon(main: SkillInfo, candidate: SkillInfo): boolean {
  if (candidate.weaponTypes.length === 0) return true;
  return candidate.weaponTypes.some((w) => main.weaponTypes.includes(w));
}

/**
 * The skills that may stand in for `main`: the same main attributes, a weapon the main skill's weapon fits, usable before the
 * main skill is (a lower first level), not the main skill itself. Ascending by first level, then by name.
 */
export function standInPool(main: SkillInfo, all: readonly SkillInfo[]): SkillInfo[] {
  const mainAttributes = gemAttributes(main);
  return all
    .filter(
      (s) =>
        s.id !== main.id &&
        usableLevel(s) < usableLevel(main) &&
        sameAttributes(gemAttributes(s), mainAttributes) &&
        fitsWeapon(main, s),
    )
    .sort((a, b) => usableLevel(a) - usableLevel(b) || byName(a.name, b.name));
}

/** The pool cut by the level each skill becomes usable at, ascending. */
export function levelGroups(pool: readonly SkillInfo[]): { level: number; skills: SkillInfo[] }[] {
  const groups: { level: number; skills: SkillInfo[] }[] = [];
  for (const s of pool) {
    const last = groups[groups.length - 1];
    if (last && last.level === usableLevel(s)) last.skills.push(s);
    else groups.push({ level: usableLevel(s), skills: [s] });
  }
  return groups;
}

/** How many builds the choice measures for this pool: every candidate once, and the skill held with each later group. */
export function measureCount(pool: readonly SkillInfo[]): number {
  const groups = levelGroups(pool);
  return pool.length + Math.max(0, groups.length - 1);
}

/**
 * The stand-in skills as spans of levels, ending the level before the main skill becomes usable. Every candidate is measured
 * once, at the level it becomes usable, together with the skill held so far at that level; the held skill is replaced when
 * the best candidate does at least `STAND_IN_GAIN` times its damage (ties: the held skill stays, among equal candidates the
 * name decides). A group without a candidate that gives a damage figure changes nothing. Empty when no candidate ever does.
 */
export async function chooseStandIn(
  main: SkillInfo,
  all: readonly SkillInfo[],
  measure: StandInMeasure,
  facts: SkillFactsFile | null,
): Promise<StandInSpan[]> {
  const pool = standInPool(main, all);
  const byId = new Map(pool.map((s) => [s.id, s]));
  const spans: StandInSpan[] = [];
  let held: { id: string; name: string; from: number } | null = null;
  const close = (to: number): void => {
    if (held) spans.push({ from: held.from, to, id: held.id, name: held.name });
  };
  for (const group of levelGroups(pool)) {
    const ids = group.skills.map((s) => s.id);
    const rows = await measure(group.level, held ? [...ids, held.id] : ids);
    // the candidates of the group: the rule of the best build sets aside what needs preparation or hits one enemy only
    const picked = pickCandidates(
      rows.filter((r) => r.id !== held?.id),
      byId,
      new Set(),
      // a step with a stand-in asks for no trigger skill, so a skill that needs one is no stand-in
      facts && { ...facts, facts: facts.facts.map(({ needs: _needs, ...fact }) => fact) },
    );
    const best = picked.candidates[0];
    if (!best) continue;
    if (held === null) {
      held = { id: best.id, name: best.name, from: group.level };
      continue;
    }
    const current = rows.find((r) => r.id === held?.id);
    const currentFigure = current && current.error === undefined ? comparisonFigure(current) : 0;
    if (best.figure >= currentFigure * STAND_IN_GAIN && best.figure > currentFigure) {
      close(group.level - 1);
      held = { id: best.id, name: best.name, from: group.level };
    }
  }
  close(usableLevel(main) - 1);
  return spans;
}

/** The stand-in for a level: the span that holds it, or null (the main skill's own steps, and steps before the first span). */
export function standInAt(spans: readonly StandInSpan[], level: number): StandInSpan | null {
  return spans.find((s) => s.from <= level && level <= s.to) ?? null;
}
