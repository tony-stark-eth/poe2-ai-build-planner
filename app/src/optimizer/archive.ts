/**
 * Up to three proposals from one search: while the search runs, the archive keeps for each class the best complete tree the
 * engine calculated that meets the class's floor of the other value (safe 1.0, balanced 0.9, bold 0.75). Nothing is
 * calculated here; the figures are the engine's answers to the candidates the search sends.
 */
import type { Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import { createGoal } from "./goal";
import { candidateKey } from "./moves";
import { attributeGaps, type RequirementsReport } from "./requirements";
import type { Candidate, Evaluator } from "./types";

export type CandidateKind = "safe" | "balanced" | "bold";

/** Share of the other value (defence for a damage goal, damage for a defence goal) each class keeps. */
export const FLOORS: Readonly<Record<CandidateKind, number>> = { safe: 1, balanced: 0.9, bold: 0.75 };
export const KINDS: readonly CandidateKind[] = ["safe", "balanced", "bold"];

/** One of the proposals a search hands out, named by the strictest class it wins. */
export interface ResultCandidate {
  kind: CandidateKind;
  floor: number;
  state: BuildState;
  stats: Stats;
  /** Goal score of `stats`, relative to the build (see goal.ts). */
  score: number;
  requirements?: RequirementsReport;
}

export interface ArchiveWinner {
  kind: CandidateKind;
  candidate: Candidate;
  stats: Stats;
}

interface Held {
  candidate: Candidate;
  stats: Stats;
  primary: number;
  key: string;
}

type DamageKey = "CombinedDPS" | "TotalDPS";

export class CandidateArchive {
  private baseStats: Stats | null = null;
  private readonly bests: (Held | null)[] = KINDS.map(() => null);

  constructor(
    private readonly goal: "damage" | "defence",
    private readonly damageKey: DamageKey,
    /** The figures the other side's share is measured against, when not those of the first tree calculated (see `GoalOptions.keepReference`). */
    private readonly reference?: Stats,
  ) {}

  /** The goal's figure as a ratio to the build; null before the build's numbers are known or without a usable figure. */
  primaryOf(stats: Stats): number | null {
    return this.ratios(stats)?.primary ?? null;
  }

  /** The best tree of a class, or null when no tree met its floor. */
  best(kind: CandidateKind): ArchiveWinner | null {
    const held = this.bests[KINDS.indexOf(kind)];
    return held ? { kind, candidate: held.candidate, stats: held.stats } : null;
  }

  /** The figures of the goal and of the other side, as ratios to the build; null when the build has no usable figure. */
  private ratios(stats: Stats): { primary: number; other: number; onScreen: number } | null {
    const base = this.baseStats;
    if (!base) return null;
    const own = this.goal === "damage" ? this.damageKey : "TotalEHP";
    const side = this.goal === "damage" ? "TotalEHP" : this.damageKey;
    const [a, b, c, d] = [stats[own], base[own], stats[side], (this.reference ?? base)[side]];
    const own2 = base[side];
    if (
      a === null ||
      c === null ||
      b === null ||
      d === null ||
      own2 === null ||
      !(b > 0) ||
      !(d > 0) ||
      !(own2 > 0)
    )
      return null;
    // `other` against the first tree calculated; `onScreen` against the build on screen when one is given (else the same)
    return { primary: a / b, other: c / own2, onScreen: c / d };
  }

  /** Looks at the answers to a batch the search sent. */
  record(candidates: readonly Candidate[], answers: readonly (Stats | null)[]): void {
    candidates.forEach((candidate, k) => {
      const stats = answers[k] ?? null;
      if (!stats) return;
      if (candidate.add.length === 0 && candidate.remove.length === 0) {
        this.baseStats ??= stats;
        return;
      }
      const base = this.baseStats;
      const r = this.ratios(stats);
      if (!base || !r || r.primary <= 1 + 1e-9) return;
      const goal = createGoal({ kind: this.goal, damageKey: this.damageKey }, base);
      if (goal.violations(stats).length > 0) return;
      const was = attributeGaps(base);
      const now = attributeGaps(stats);
      if (now.str > was.str || now.dex > was.dex || now.int > was.int) return;
      const key = candidateKey(candidate);
      KINDS.forEach((kind, i) => {
        // a floor never lies above what the round's own start has: the fit may have lowered it below the build on screen's share
        if (r.onScreen < FLOORS[kind] - 1e-9 && r.other < 1 - 1e-9) return;
        const held = this.bests[i];
        if (!held || r.primary > held.primary) this.bests[i] = { candidate, stats, primary: r.primary, key };
      });
    });
  }

  /** The distinct winners, stricter classes first; a class whose winner is the tree of a stricter class is left out. */
  winners(): ArchiveWinner[] {
    const out: ArchiveWinner[] = [];
    const seen = new Set<string>();
    KINDS.forEach((kind, i) => {
      const held = this.bests[i];
      if (!held || seen.has(held.key)) return;
      seen.add(held.key);
      out.push({ kind, candidate: held.candidate, stats: held.stats });
    });
    return out;
  }

  /** The evaluator with this archive looking at every answer. */
  watch(inner: Evaluator): Evaluator {
    return {
      evaluate: async (candidates, signal) => {
        const answers = await inner.evaluate(candidates, signal);
        this.record(candidates, answers);
        return answers;
      },
    };
  }
}

/** The tree a candidate (a difference to `base`) stands for. */
export function stateOfCandidate(base: BuildState, c: Candidate): BuildState {
  const allocated = new Set(base.allocated);
  for (const i of c.remove) allocated.delete(i);
  for (const i of c.add) allocated.add(i);
  const attributes = new Map([...base.attributes].filter(([i]) => allocated.has(i)));
  for (const [i, choice] of Object.entries(c.attributes ?? {})) attributes.set(Number(i), choice);
  return { ...base, allocated, attributes };
}
