import type { NodeKind } from "../data/tree-format";
import type { CheckpointInfo, Stats } from "../engine/protocol";
import type { CampaignFile } from "../rules/campaign";
import type { Checkpoint, PointsAtLevel } from "./checkpoints";
import type { GuideInput, GuideOrder, GuidePack } from "./guide";

// Invented data for the guide tests; nothing here is the game's.
export const node = (
  id: number,
  attribute?: "strength" | "dexterity" | "intelligence",
  kind: NodeKind = "small",
  name = `Node ${id}`,
) => ({
  id,
  name,
  kind,
  ...(attribute ? { attribute } : {}),
});

export const campaign: CampaignFile = {
  gameVersion: "9.9.9",
  treeVersion: "9_9",
  checked: "2000-01-01",
  facts: [],
  unconfirmed: [],
};

export const pack = (over: Partial<GuidePack> = {}): GuidePack => ({
  gameVersion: "9.9.9",
  pobCommit: "pob0000",
  upstreamCommit: "up00000",
  rulesId: "aaaabbbbccccdddd",
  campaignId: "1111222233334444",
  appVersion: "0.0.0-test",
  engineId: "eeee0000ffff1111",
  rules: {
    levels: { maxLevel: 50, passivePointsPerLevel: 2 },
    questRewards: {
      entries: [
        { act: 1, areaLevel: 5, weaponSetPoints: 0, description: "Quest A", reward: "Reward A" },
        {
          key: "quest-b",
          act: 2,
          areaLevel: 12,
          weaponSetPoints: 2,
          description: "Quest B",
          options: ["Choice 1", "Choice 2"],
        },
        { act: 2, areaLevel: 20, weaponSetPoints: 1 },
      ],
    },
    resistancePenalty: {
      entries: [
        { index: 1, label: "Act 1 (0%)", penalty: 0 },
        { index: 2, label: "Act 2 (-10%)", penalty: -10 },
        { index: 3, label: "Endgame (-60%)", penalty: -60 },
      ],
    },
  },
  campaign,
  ...over,
});

export const stats = (over: Partial<Stats> = {}): Stats => ({
  TotalDPS: 1234.56,
  CombinedDPS: 0,
  AverageDamage: 100,
  Life: 1000,
  Mana: 50,
  EnergyShield: 0,
  Spirit: 30,
  TotalEHP: 20000,
  Armour: 0,
  Evasion: 0,
  FireResist: 75,
  ColdResist: -10,
  LightningResist: 0,
  ChaosResist: -60,
  Str: 10,
  Dex: 10,
  Int: 10,
  Ward: 0,
  ReqStr: 0,
  ReqDex: 0,
  ReqInt: 0,
  SpiritUnreserved: 0,
  ...over,
});

export const counted = (used: number, ascendancyUsed: number) => ({
  used,
  ascendancyUsed,
  weaponSet1: 0,
  weaponSet2: 0,
  extra: 0,
  max: 99,
});

export const answer = (over: Partial<CheckpointInfo> = {}): CheckpointInfo => ({
  className: "Class X",
  ascendancyName: "Ascendancy Y",
  level: 1,
  nodes: [],
  weaponSetNodes: {},
  attributeChoices: {},
  skillGroups: [],
  mainSkillGroup: 1,
  stats: stats(),
  points: { extra: 0, freeNodes: [] },
  gear: [],
  gearTier: "typical",
  supports: [],
  skillDisabled: null,
  untemplated: [],
  gemLevel: 1,
  unknownNodes: [],
  counted: { used: 0, ascendancyUsed: 0, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
  resistancePenalty: -60,
  ...over,
});

export const order: GuideOrder = {
  passive: [
    node(1),
    node(2, "strength"),
    node(3, undefined, "notable"),
    node(4, "dexterity"),
    node(5),
    node(6, undefined, "notable"),
  ],
  ascendancy: [node(101, undefined, "notable"), node(102, "intelligence"), node(103)],
  notOrdered: [node(900, undefined, "keystone"), node(901)],
};

export const checkpoints: Checkpoint[] = [
  { level: 5, label: "End of Act 1", act: 1 },
  { level: 12, label: "End of Act 2", act: 2 },
  { level: 20, label: "Level 20" },
];

export const points: PointsAtLevel[] = [
  { passive: 2, ascendancy: 0, assumed: [] },
  { passive: 4, ascendancy: 2, assumed: ["Assumption P."] },
  { passive: 20, ascendancy: 3, assumed: ["Assumption P.", "Assumption Q."] },
];

export const exactAnswers = (): CheckpointInfo[] => [
  answer({
    resistancePenalty: 0,
    gemLevel: 1,
    supports: [{ id: "sup.a", name: "Support A", tier: 1 }],
    counted: { used: 2, ascendancyUsed: 0, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
  }),
  answer({
    resistancePenalty: -10,
    gemLevel: 3,
    supports: [
      { id: "sup.a", name: "Support A", tier: 1 },
      { id: "sup.b", name: "Support B", tier: 2 },
    ],
    counted: { used: 4, ascendancyUsed: 2, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
  }),
  answer({
    gemLevel: 5,
    supports: [
      { id: "sup.b", name: "Support B", tier: 2 },
      { id: "sup.c", name: "Support C", tier: 3 },
    ],
    // All six ordered nodes plus the two the order did not place.
    counted: { used: 8, ascendancyUsed: 3, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
  }),
];

export const input = (over: Partial<GuideInput> = {}): GuideInput => ({
  pack: pack(),
  build: {
    className: "Class X",
    ascendancyName: "Ascendancy Y",
    level: 20,
    skill: { id: "skill.z", name: "Skill Z" },
    gearTier: "typical",
    exclude: ["sup.q", "sup.p"],
    goal: "Damage",
  },
  inputId: "0123456789abcdef",
  order,
  checkpoints,
  points,
  answers: exactAnswers(),
  skillUsableFrom: 3,
  ...over,
});

/** Invented gear plan and check for the guide's gear block (the stat names are made up). */
export const gearPlan = (): NonNullable<CheckpointInfo["gearPlan"]> => [
  {
    slot: "Slot One",
    base: "Invented Base One",
    mods: [
      {
        id: "m1",
        text: "+10% to Invented Resistance",
        kind: "suffix",
        why: "resistance",
        damage: null,
        ehp: null,
      },
      {
        id: "m2",
        text: "Invented damage stat 25",
        kind: "prefix",
        why: "damage",
        damage: 0.25,
        ehp: 0,
        tier: 1,
        tiers: 5,
        itemLevel: 81,
      },
    ],
    ranking: [
      { id: "mod.a", text: "Invented damage stat 25", kind: "prefix", damage: 0.25, ehp: 0 },
      { id: "mod.b", text: "Invented speed stat 8", kind: "suffix", damage: 0.1, ehp: 0.02 },
    ],
    damage: 0.3,
    ehp: 0.1,
    requires: { level: 58, str: 0, dex: 0, int: 121 },
  },
  {
    slot: "Slot Two",
    base: "Invented Base Two",
    mods: [
      {
        id: "m3",
        text: "Invented life stat 30",
        kind: "prefix",
        why: "defence",
        damage: 0,
        ehp: 0.3,
        tier: 2,
        tiers: 4,
        itemLevel: 45,
      },
      {
        id: "m4",
        text: "Invented template stat",
        kind: "prefix",
        why: "template",
        damage: null,
        ehp: null,
        tier: 3,
        tiers: 4,
        itemLevel: 30,
      },
    ],
    // another piece, another ranking: the same stat at another roll counts once, at its best figure
    ranking: [
      { id: "mod.a2", text: "Invented damage stat 30", kind: "prefix", damage: 0.4, ehp: 0 },
      { id: "mod.c", text: "Invented life stat 30", kind: "prefix", damage: 0, ehp: 0.3 },
      { id: "mod.d", text: "Invented ward stat 5", kind: "prefix", damage: 0, ehp: 0.2 },
    ],
    damage: null,
    ehp: null,
  },
];

/** Invented facts of the gear tier. */
export const gearFacts = (): NonNullable<CheckpointInfo["gearFacts"]> => ({
  prefixes: 3,
  suffixes: 2,
  roll: 0.5,
  below: 2,
  belowPicked: 1,
  resists: 1,
  picks: 3,
});

export const gearCheck = (): NonNullable<CheckpointInfo["gearCheck"]> => [
  { element: "fire", resist: 75, cap: 75, atCap: true },
  { element: "cold", resist: 63, cap: 75, atCap: false },
  { element: "lightning", resist: 75, cap: 75, atCap: true },
];
