import type { CheckpointInfo } from "../engine/protocol";
import { answer, input, node, pack, stats } from "./fixtures";
import type { GuideInput } from "./guide";

/** A guide the size of a real one: nine checkpoints, 14 nodes taken at each, six Support Gems, gear and quest rewards. */
export function bigInput(
  over: { kind?: "hit" | "damage over time" | "per minion"; limit?: number } = {},
): GuideInput {
  const checkpoints = Array.from({ length: 9 }, (_, i) => ({
    level: 10 + i * 10 + (i === 8 ? 0 : 0),
    label: i < 4 ? `End of Act ${i + 1}` : `Level ${10 + i * 10}`,
    ...(i < 4 ? { act: i + 1 } : {}),
  }));
  const passive = Array.from({ length: 9 * 14 }, (_, i) =>
    i % 3 === 0
      ? node(1000 + i, undefined, "notable", `Notable passive number ${i}`)
      : node(1000 + i, undefined, "small", `Small passive ${i}`),
  );
  const points = checkpoints.map((_, i) => ({
    passive: (i + 1) * 14,
    ascendancy: Math.min(8, i),
    assumed: [],
  }));
  const supports = Array.from({ length: 6 }, (_, i) => ({
    id: `sup.${i}`,
    name: `Support Gem Number ${i}`,
    tier: 3,
  }));
  const answers: CheckpointInfo[] = checkpoints.map((cp, i) =>
    answer({
      level: cp.level,
      gemLevel: 1 + i * 2,
      supports,
      resistancePenalty: 0,
      stats: stats({
        TotalDPS: 12345.6 * (i + 1),
        DamageKind: over.kind ?? "hit",
        ...(over.limit === undefined ? {} : { MinionLimit: over.limit }),
      }),
      gear: Array.from({ length: 10 }, (_, g) => ({
        slot: `Slot ${g}`,
        name: `Item ${g}`,
        base: "Some Base",
        mods: ["+10 to Strength", "+20% Fire Resistance", "12% increased Damage"],
      })),
      counted: {
        used: (i + 1) * 14,
        ascendancyUsed: Math.min(8, i),
        weaponSet1: 0,
        weaponSet2: 0,
        extra: 0,
        max: 99,
      },
    }),
  );
  return input({
    pack: pack(),
    checkpoints,
    points,
    answers,
    order: { passive, ascendancy: [], notOrdered: [] },
    build: { ...input().build, level: 90 },
  });
}
