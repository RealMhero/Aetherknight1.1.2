import type { WeaponMode } from './character/types';

export type ArmorSetTier = 'lv1' | 'lv10' | 'lv20' | 'lv30' | 'lv40' | 'lv50';
export type GearSlotTier = ArmorSetTier | 'none';
export type GearPieceSlot =
  | 'helm'
  | 'armor'
  | 'arms'
  | 'boots'
  | 'ring'
  | 'neck'
  | 'sword'
  | 'bow'
  | 'orb';

export type EquippedGearMap = Record<GearPieceSlot, GearSlotTier>;
export type GearPieceCounts = Record<ArmorSetTier, Record<GearPieceSlot, number>>;
export type GearUpgradeLevels = Record<ArmorSetTier, Record<GearPieceSlot, number>>;
export type UpgradeStoneType = 'normal' | 'high' | 'super';
export type UpgradeVisualTier = 0 | 6 | 8 | 13 | 15;

export const MAX_UPGRADE_LEVEL = 15;

export const GEAR_PIECE_ORDER: readonly GearPieceSlot[] = [
  'helm',
  'armor',
  'arms',
  'boots',
  'ring',
  'neck',
  'sword',
  'bow',
  'orb',
];

export const ARMOR_BODY_SLOTS: readonly GearPieceSlot[] = [
  'helm',
  'armor',
  'arms',
  'boots',
];

export const ARMOR_SET_ORDER: readonly ArmorSetTier[] = [
  'lv1',
  'lv10',
  'lv20',
  'lv30',
  'lv40',
  'lv50',
];

// Player starts visually in hero-v2.glb (`none` on armor/accessories) with Lv.1 armor set in bag
export const DEFAULT_EQUIPPED_GEAR: EquippedGearMap = {
  helm: 'none',
  armor: 'none',
  arms: 'none',
  boots: 'none',
  ring: 'none',
  neck: 'none',
  sword: 'lv1',
  bow: 'lv1',
  orb: 'lv1',
};

export function normalizeArmorSetTier(
  raw: unknown,
  fallback: ArmorSetTier = 'lv1',
): ArmorSetTier {
  if (typeof raw !== 'string') return fallback;
  if (raw === 'starter') return 'lv1';
  if (raw === 'kings1') return 'lv20';
  if (raw === 'kings2') return 'lv30';
  if (
    raw === 'lv1' ||
    raw === 'lv10' ||
    raw === 'lv20' ||
    raw === 'lv30' ||
    raw === 'lv40' ||
    raw === 'lv50'
  ) {
    return raw;
  }
  return fallback;
}

export function normalizeGearSlotTier(
  raw: unknown,
  fallback: GearSlotTier = 'none',
): GearSlotTier {
  if (raw === 'none') return 'none';
  if (typeof raw !== 'string') return fallback;
  if (
    raw === 'starter' ||
    raw === 'kings1' ||
    raw === 'kings2' ||
    raw === 'lv1' ||
    raw === 'lv10' ||
    raw === 'lv20' ||
    raw === 'lv30' ||
    raw === 'lv40' ||
    raw === 'lv50'
  ) {
    return normalizeArmorSetTier(raw);
  }
  return fallback;
}

export function isValidArmorSetTier(raw: unknown): raw is ArmorSetTier {
  return (
    raw === 'lv1' ||
    raw === 'lv10' ||
    raw === 'lv20' ||
    raw === 'lv30' ||
    raw === 'lv40' ||
    raw === 'lv50'
  );
}

export function isValidGearSlotTier(raw: unknown): raw is GearSlotTier {
  return raw === 'none' || isValidArmorSetTier(raw);
}

export interface ArmorSetDefinition {
  id: ArmorSetTier;
  nameTh: string;
  shortName: string;
  requiredLevel: number;
  minDropMonsterLevel: number;
  dropChance: number;
  hpBonus: number;
  atkMultiplier: number;
  defBonus: number;
  critChanceBonus: number;
  accentColor: string;
  description: string;
}

export const ARMOR_SET_DEFS: Record<ArmorSetTier, ArmorSetDefinition> = {
  lv1: {
    id: 'lv1',
    nameTh: 'ชุดอัศวินฝึกหัด (Lv.1)',
    shortName: 'Set Lv.1',
    requiredLevel: 1,
    minDropMonsterLevel: 2,
    dropChance: 0.01,
    hpBonus: 60,
    atkMultiplier: 1.06,
    defBonus: 6,
    critChanceBonus: 0.02,
    accentColor: '#cbd5e1',
    description: 'ชุดเกราะเริ่มต้น Lv.1 · แจกฟรีในกระเป๋าตอนเริ่มผจญภัย',
  },
  lv10: {
    id: 'lv10',
    nameTh: 'ชุดเหล็กกล้ารุ่งอรุณ (Lv.10)',
    shortName: 'Set Lv.10',
    requiredLevel: 10,
    minDropMonsterLevel: 11,
    dropChance: 0.01,
    hpBonus: 150,
    atkMultiplier: 1.15,
    defBonus: 15,
    critChanceBonus: 0.04,
    accentColor: '#86efac',
    description: 'เกราะอัศวินเหล็กกล้า Lv.10 · ดรอปจากมอนสเตอร์ Lv.11+ (1%)',
  },
  lv20: {
    id: 'lv20',
    nameTh: 'ชุดองครักษ์ราชันย์ (Lv.20)',
    shortName: 'Set Lv.20',
    requiredLevel: 20,
    minDropMonsterLevel: 21,
    dropChance: 0.01,
    hpBonus: 280,
    atkMultiplier: 1.26,
    defBonus: 28,
    critChanceBonus: 0.06,
    accentColor: '#38bdf8',
    description: 'เกราะราชองครักษ์สลักทอง Lv.20 · ดรอปจากมอนสเตอร์ Lv.21+ (1%)',
  },
  lv30: {
    id: 'lv30',
    nameTh: 'ชุดขุนพลปีกแสง (Lv.30)',
    shortName: 'Set Lv.30',
    requiredLevel: 30,
    minDropMonsterLevel: 31,
    dropChance: 0.01,
    hpBonus: 440,
    atkMultiplier: 1.38,
    defBonus: 42,
    critChanceBonus: 0.09,
    accentColor: '#c084fc',
    description: 'เกราะขุนพลเกียรติยศ Lv.30 · ดรอปจากมอนสเตอร์ Lv.31+ (1%)',
  },
  lv40: {
    id: 'lv40',
    nameTh: 'ชุดมหาอัศวินสวรรค์ (Lv.40)',
    shortName: 'Set Lv.40',
    requiredLevel: 40,
    minDropMonsterLevel: 41,
    dropChance: 0.01,
    hpBonus: 660,
    atkMultiplier: 1.54,
    defBonus: 62,
    critChanceBonus: 0.12,
    accentColor: '#fbbf24',
    description: 'เกราะศักดิ์สิทธิ์ Lv.40 · ดรอปจากมอนสเตอร์ Lv.41+ (1%)',
  },
  lv50: {
    id: 'lv50',
    nameTh: 'ชุดเทพเซราฟิมนิรันดร์ (Lv.50)',
    shortName: 'Set Lv.50',
    requiredLevel: 50,
    minDropMonsterLevel: 50,
    dropChance: 0.01,
    hpBonus: 950,
    atkMultiplier: 1.74,
    defBonus: 88,
    critChanceBonus: 0.16,
    accentColor: '#fb7185',
    description: 'สุดยอดศาสตราวุธแห่งเซราฟิม Lv.50 · ดรอปจากบอส Lv.50 (1%)',
  },
};

const TIER_RANK: Record<ArmorSetTier, number> = {
  lv1: 1,
  lv10: 2,
  lv20: 3,
  lv30: 4,
  lv40: 5,
  lv50: 6,
};

export const PIECE_STAT_SHARE: Record<GearPieceSlot, { hp: number; atk: number; def: number; crit: number }> = {
  helm: { hp: 0.14, atk: 0.06, def: 0.17, crit: 0.08 },
  armor: { hp: 0.30, atk: 0.08, def: 0.34, crit: 0.10 },
  arms: { hp: 0.12, atk: 0.14, def: 0.13, crit: 0.16 },
  boots: { hp: 0.14, atk: 0.05, def: 0.16, crit: 0.10 },
  ring: { hp: 0.14, atk: 0.15, def: 0.10, crit: 0.30 },
  neck: { hp: 0.16, atk: 0.12, def: 0.10, crit: 0.26 },
  sword: { hp: 0.0, atk: 0.40, def: 0.0, crit: 0.0 },
  bow: { hp: 0.0, atk: 0.40, def: 0.0, crit: 0.0 },
  orb: { hp: 0.0, atk: 0.40, def: 0.0, crit: 0.0 },
};

const TIER_UPGRADE_SCALE: Record<ArmorSetTier, number> = {
  lv1: 1.0,
  lv10: 1.35,
  lv20: 1.75,
  lv30: 2.25,
  lv40: 2.85,
  lv50: 3.55,
};

export const UPGRADE_SUCCESS_RATES: readonly number[] = [
  1.0,  // 0 -> +1
  1.0,  // 1 -> +2
  1.0,  // 2 -> +3
  1.0,  // 3 -> +4
  1.0,  // 4 -> +5
  0.80, // 5 -> +6
  0.75, // 6 -> +7
  0.60, // 7 -> +8
  0.50, // 8 -> +9
  0.40, // 9 -> +10
  0.35, // 10 -> +11
  0.30, // 11 -> +12
  0.20, // 12 -> +13
  0.10, // 13 -> +14
  0.05, // 14 -> +15
];

export interface UpgradeAttemptOutcome {
  outcome: 'success' | 'no_change' | 'downgrade_1' | 'downgrade_2' | 'damaged';
  nextLevel: number;
  protectedByStone: boolean;
}

export type UpgradeOutcome = UpgradeAttemptOutcome['outcome'];

export function clampUpgradeLevel(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.round(val)));
}

export function rollUpgradeAttempt(
  currentLevel: number,
  stoneType: UpgradeStoneType,
): UpgradeAttemptOutcome {
  const lv = Math.max(0, Math.min(MAX_UPGRADE_LEVEL - 1, Math.round(currentLevel)));
  if (stoneType === 'super') {
    return { outcome: 'success', nextLevel: lv + 1, protectedByStone: false };
  }

  const rate = UPGRADE_SUCCESS_RATES[lv] ?? 0.05;
  if (Math.random() < rate) {
    return { outcome: 'success', nextLevel: lv + 1, protectedByStone: false };
  }

  if (stoneType === 'high') {
    return { outcome: 'no_change', nextLevel: lv, protectedByStone: true };
  }

  // On failure: 80% keep level, 15% -1 level, 4% -2 levels, 1% damaged
  const failRoll = Math.random();
  if (failRoll < 0.80) {
    return { outcome: 'no_change', nextLevel: lv, protectedByStone: false };
  }
  if (failRoll < 0.95) {
    return { outcome: 'downgrade_1', nextLevel: Math.max(0, lv - 1), protectedByStone: false };
  }
  if (failRoll < 0.99) {
    return { outcome: 'downgrade_2', nextLevel: Math.max(0, lv - 2), protectedByStone: false };
  }
  return { outcome: 'damaged', nextLevel: 0, protectedByStone: false };
}

export function getPieceUpgradeStatBonus(
  tier: ArmorSetTier,
  piece: GearPieceSlot,
  upgradeLevel: number,
): { atk: number; def: number; hp: number; crit: number } {
  const lv = Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.round(upgradeLevel)));
  if (lv <= 0) return { atk: 0, def: 0, hp: 0, crit: 0 };

  const tierScale = TIER_UPGRADE_SCALE[tier];
  const milestone = lv >= 13 ? 1.42 : lv >= 8 ? 1.24 : lv >= 6 ? 1.12 : 1.0;
  const eff = (lv + Math.max(0, lv - 5) * 0.55 + Math.max(0, lv - 10) * 0.95) * tierScale * milestone;

  if (piece === 'sword' || piece === 'bow' || piece === 'orb') {
    return {
      atk: Math.round(eff * 2.9),
      def: 0,
      hp: 0,
      crit: Number((lv * 0.002).toFixed(4)),
    };
  }
  if (piece === 'ring') {
    return {
      atk: Math.round(eff * 1.15),
      def: Math.round(eff * 0.45),
      hp: Math.round(eff * 5.2),
      crit: Number((lv * 0.0025).toFixed(4)),
    };
  }
  if (piece === 'neck') {
    return {
      atk: Math.round(eff * 0.95),
      def: Math.round(eff * 0.55),
      hp: Math.round(eff * 6.5),
      crit: Number((lv * 0.002).toFixed(4)),
    };
  }
  const slotWeight = piece === 'armor' ? 1.42 : 0.88;
  return {
    atk: Math.round(eff * 0.35 * slotWeight),
    def: Math.round(eff * 1.15 * slotWeight),
    hp: Math.round(eff * 8.2 * slotWeight),
    crit: Number((lv * 0.001).toFixed(4)),
  };
}

export interface GearPieceStatBreakdown {
  tier: ArmorSetTier;
  piece: GearPieceSlot;
  upgradeLevel: number;
  requiredLevel: number;
  baseHp: number;
  baseDef: number;
  baseAtkPct: number;
  baseCritPct: number;
  stanceAtkPct: number;
  upgradeHp: number;
  upgradeAtk: number;
  upgradeDef: number;
  upgradeCritPct: number;
  totalHp: number;
  totalDef: number;
  totalCritPct: number;
}

export function getGearPieceStatBreakdown(
  tier: ArmorSetTier,
  piece: GearPieceSlot,
  upgradeLevel = 0,
): GearPieceStatBreakdown {
  const def = ARMOR_SET_DEFS[tier];
  const share = PIECE_STAT_SHARE[piece];
  const lv = clampUpgradeLevel(upgradeLevel);
  const upg = getPieceUpgradeStatBonus(tier, piece, lv);

  const baseHp = Number((def.hpBonus * share.hp).toFixed(1));
  const baseDef = Number((def.defBonus * share.def).toFixed(1));
  const baseAtkPct = Number(((def.atkMultiplier - 1) * share.atk * 100).toFixed(1));
  const baseCritPct = Number((def.critChanceBonus * share.crit * 100).toFixed(1));
  const stanceAtkPct = piece === 'sword' ? 9 : piece === 'orb' ? 8 : piece === 'bow' ? 5 : 0;
  const upgradeCritPct = Number((upg.crit * 100).toFixed(1));

  return {
    tier,
    piece,
    upgradeLevel: lv,
    requiredLevel: def.requiredLevel,
    baseHp,
    baseDef,
    baseAtkPct,
    baseCritPct,
    stanceAtkPct,
    upgradeHp: upg.hp,
    upgradeAtk: upg.atk,
    upgradeDef: upg.def,
    upgradeCritPct,
    totalHp: Number((baseHp + upg.hp).toFixed(1)),
    totalDef: Number((baseDef + upg.def).toFixed(1)),
    totalCritPct: Number((baseCritPct + upgradeCritPct).toFixed(1)),
  };
}

export function upgradeLevelToVisualTier(level: number): UpgradeVisualTier {
  if (level >= 15) return 15;
  if (level >= 13) return 13;
  if (level >= 8) return 8;
  if (level >= 6) return 6;
  return 0;
}

export function getActiveWeaponUpgradeTier(
  weaponMode: WeaponMode,
  equippedGear: EquippedGearMap,
  upgradeLevels?: GearUpgradeLevels,
): UpgradeVisualTier {
  if (!upgradeLevels) return 0;
  const slot: GearPieceSlot = weaponMode === 'bow' ? 'bow' : weaponMode === 'orb' ? 'orb' : 'sword';
  const tier = equippedGear[slot];
  if (tier === 'none') return 0;
  return upgradeLevelToVisualTier(upgradeLevels[tier]?.[slot] ?? 0);
}

export function getArmorSetButterflyTier(
  armorEquipped: boolean,
  equippedGear: EquippedGearMap,
  upgradeLevels?: GearUpgradeLevels,
): UpgradeVisualTier {
  if (!armorEquipped || !upgradeLevels) return 0;
  let minLevel = Infinity;
  for (const slot of ARMOR_BODY_SLOTS) {
    const tier = equippedGear[slot];
    if (tier === 'none') return 0;
    const lv = upgradeLevels[tier]?.[slot] ?? 0;
    if (lv < minLevel) minLevel = lv;
  }
  return upgradeLevelToVisualTier(Number.isFinite(minLevel) ? minLevel : 0);
}

export function createEmptyPieceRecord<T extends number>(fillValue: T): Record<ArmorSetTier, Record<GearPieceSlot, number>> {
  const makeRow = () => ({
    helm: fillValue,
    armor: fillValue,
    arms: fillValue,
    boots: fillValue,
    ring: fillValue,
    neck: fillValue,
    sword: fillValue,
    bow: fillValue,
    orb: fillValue,
  });
  return {
    lv1: makeRow(),
    lv10: { helm: 0, armor: 0, arms: 0, boots: 0, ring: 0, neck: 0, sword: 0, bow: 0, orb: 0 },
    lv20: { helm: 0, armor: 0, arms: 0, boots: 0, ring: 0, neck: 0, sword: 0, bow: 0, orb: 0 },
    lv30: { helm: 0, armor: 0, arms: 0, boots: 0, ring: 0, neck: 0, sword: 0, bow: 0, orb: 0 },
    lv40: { helm: 0, armor: 0, arms: 0, boots: 0, ring: 0, neck: 0, sword: 0, bow: 0, orb: 0 },
    lv50: { helm: 0, armor: 0, arms: 0, boots: 0, ring: 0, neck: 0, sword: 0, bow: 0, orb: 0 },
  };
}

export function createInitialPieceCounts(lv1SetCount = 1): GearPieceCounts {
  const cnt = Math.max(1, Math.round(lv1SetCount));
  const counts = createEmptyPieceRecord(cnt);
  return counts;
}

export function createInitialUpgradeLevels(): GearUpgradeLevels {
  const zero = () => ({
    helm: 0,
    armor: 0,
    arms: 0,
    boots: 0,
    ring: 0,
    neck: 0,
    sword: 0,
    bow: 0,
    orb: 0,
  });
  return {
    lv1: zero(),
    lv10: zero(),
    lv20: zero(),
    lv30: zero(),
    lv40: zero(),
    lv50: zero(),
  };
}

export function getDominantArmorTier(gear: EquippedGearMap): ArmorSetTier {
  const slots: readonly GearPieceSlot[] = ['armor', 'helm', 'boots', 'arms', 'sword', 'bow', 'orb', 'ring', 'neck'];
  let best: ArmorSetTier = 'lv1';
  let bestRank = 0;
  for (const s of slots) {
    const t = gear[s];
    if (t !== 'none' && TIER_RANK[t] > bestRank) {
      bestRank = TIER_RANK[t];
      best = t;
    }
  }
  return best;
}

/**
 * Monster item drops based strictly on item required level:
 * - Monster level must exceed the item's required level (e.g. Lv.10 item drops from monster Lv > 10; Lv.50 drops from Lv.50 Boss)
 * - 1% drop chance (0.01)
 * - Random initial enhancement level +1 to +3!
 */
export function rollGearPieceDropForMonsterLevel(
  monsterLevel: number,
  _isBoss = false,
): { tier: ArmorSetTier; piece: GearPieceSlot; upgradePlus: number } | null {
  const eligibleTiers = ARMOR_SET_ORDER.filter((tier) => {
    const req = ARMOR_SET_DEFS[tier].requiredLevel;
    return tier === 'lv50' ? monsterLevel >= 50 : monsterLevel > req;
  });
  if (eligibleTiers.length === 0) return null;

  if (Math.random() >= 0.01) return null;

  // Bias selection toward tiers closest to the monster's level while keeping earlier tiers possible
  const weights = eligibleTiers.map((_, idx) => Math.pow(2.2, idx));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalW;
  let chosenTier: ArmorSetTier = eligibleTiers[eligibleTiers.length - 1];
  for (let i = 0; i < eligibleTiers.length; i++) {
    r -= weights[i];
    if (r <= 0) {
      chosenTier = eligibleTiers[i];
      break;
    }
  }

  const piece = GEAR_PIECE_ORDER[Math.floor(Math.random() * GEAR_PIECE_ORDER.length)];
  const upgradePlus = Math.floor(Math.random() * 3) + 1; // +1 to +3
  return { tier: chosenTier, piece, upgradePlus };
}

export type RolledUpgradeStoneKind =
  | 'upgrade_stone_normal'
  | 'upgrade_stone_high'
  | 'upgrade_stone_super';

export function rollUpgradeStoneDrops(isBoss: boolean): RolledUpgradeStoneKind[] {
  const drops: RolledUpgradeStoneKind[] = [];
  if (Math.random() < (isBoss ? 0.01 : 0.0024)) {
    drops.push('upgrade_stone_normal');
  }
  if (Math.random() < 0.003) {
    drops.push('upgrade_stone_high');
  }
  if (Math.random() < 0.0001) {
    drops.push('upgrade_stone_super');
  }
  return drops;
}

export interface LevelMilestoneReward {
  level: number;
  upgradeStonesNormal?: number;
  upgradeStonesHigh?: number;
  upgradeStonesSuper?: number;
  transformScrolls?: number;
  summaryTh: string;
}

export const LEVEL_MILESTONE_REWARDS: readonly LevelMilestoneReward[] = [
  {
    level: 10,
    upgradeStonesNormal: 20,
    summaryTh: 'หินตีบวกธรรมดา x20',
  },
  {
    level: 20,
    upgradeStonesNormal: 20,
    transformScrolls: 3,
    summaryTh: 'หินตีบวกธรรมดา x20, ใบคัมภีร์แปลงร่าง x3',
  },
  {
    level: 30,
    upgradeStonesNormal: 10,
    upgradeStonesHigh: 5,
    summaryTh: 'หินตีบวกธรรมดา x10, หินสกัดระดับสูง x5',
  },
  {
    level: 40,
    upgradeStonesHigh: 3,
    upgradeStonesSuper: 1,
    summaryTh: 'หินสกัดระดับสูง x3, หินซุปเปอร์ x1',
  },
  {
    level: 50,
    upgradeStonesHigh: 5,
    upgradeStonesSuper: 3,
    summaryTh: 'หินสกัดระดับสูง x5, หินซุปเปอร์ x3',
  },
];

export const TRANSFORM_DURATION_SECONDS = 600;

export interface PlayerCombatStats {
  level: number;
  exp: number;
  expToNext: number;
  maxHp: number;
  atk: number;
  def: number;
  critChance: number;
  critMultiplier: number;
}

export const MAX_PLAYER_LEVEL = 50;

export function getXpRequiredForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(level)));
  if (clamped <= 8) {
    return Math.round(70 + (clamped - 1) * 45 + Math.pow(clamped - 1, 1.5) * 14) * 2;
  }
  if (clamped <= 25) {
    return Math.round(520 + (clamped - 8) * 155 + Math.pow(clamped - 8, 1.85) * 24) * 2;
  }
  return Math.round(5800 + (clamped - 25) * 520 + Math.pow(clamped - 25, 2.05) * 52) * 2;
}

export function computePlayerStats(
  level: number,
  exp: number,
  armorEquipped: boolean,
  isTransformed: boolean,
  weaponMode: WeaponMode,
  equippedSet: ArmorSetTier = 'lv1',
  equippedGear?: EquippedGearMap,
  upgradeLevels?: GearUpgradeLevels,
): PlayerCombatStats {
  const lv = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(level)));
  const gearMap: EquippedGearMap = equippedGear ?? {
    helm: armorEquipped ? equippedSet : 'none',
    armor: armorEquipped ? equippedSet : 'none',
    arms: armorEquipped ? equippedSet : 'none',
    boots: armorEquipped ? equippedSet : 'none',
    ring: equippedSet,
    neck: equippedSet,
    sword: equippedSet,
    bow: equippedSet,
    orb: equippedSet,
  };

  let setHpBonus = 0;
  let setDefBonus = 0;
  let setCritBonus = 0;
  let setAtkMultBonus = 0;
  let upgradeHpBonus = 0;
  let upgradeAtkBonus = 0;
  let upgradeDefBonus = 0;
  let upgradeCritBonus = 0;

  for (const piece of GEAR_PIECE_ORDER) {
    const slotTier = gearMap[piece];
    if (slotTier === 'none') continue;
    const isBodyArmorPiece =
      piece === 'helm' || piece === 'armor' || piece === 'arms' || piece === 'boots';
    if (isBodyArmorPiece && !armorEquipped) continue;

    if (piece === 'sword' && weaponMode !== 'sword') continue;
    if (piece === 'bow' && weaponMode !== 'bow') continue;
    if (piece === 'orb' && weaponMode !== 'orb') continue;

    const def = ARMOR_SET_DEFS[slotTier];
    const share = PIECE_STAT_SHARE[piece];
    setHpBonus += def.hpBonus * share.hp;
    setDefBonus += def.defBonus * share.def;
    setCritBonus += def.critChanceBonus * share.crit;
    setAtkMultBonus += (def.atkMultiplier - 1) * share.atk;

    const upgLv = upgradeLevels?.[slotTier]?.[piece] ?? 0;
    if (upgLv > 0) {
      const bonus = getPieceUpgradeStatBonus(slotTier, piece, upgLv);
      upgradeHpBonus += bonus.hp;
      upgradeAtkBonus += bonus.atk;
      upgradeDefBonus += bonus.def;
      upgradeCritBonus += bonus.crit;
    }
  }

  const hpRoleMult = weaponMode === 'sword' ? 1.32 : weaponMode === 'bow' ? 0.96 : 0.72;
  const defRoleMult = weaponMode === 'sword' ? 1.4 : weaponMode === 'bow' ? 0.88 : 0.68;
  const atkRoleMult = weaponMode === 'sword' ? 0.92 : weaponMode === 'bow' ? 1.05 : 1.32;
  const critRoleBonus = weaponMode === 'bow' ? 0.05 : weaponMode === 'orb' ? 0.02 : 0;

  const baseMaxHp = Math.round(
    (180 +
      (lv - 1) * 44 +
      Math.pow(Math.max(0, lv - 1), 1.38) * 14 +
      setHpBonus +
      upgradeHpBonus +
      (isTransformed ? 140 + lv * 10 : 0)) *
      hpRoleMult,
  );
  const rawBaseAtk = Math.round(
    24 +
      (lv - 1) * 7.2 +
      Math.pow(Math.max(0, lv - 1), 1.28) * 2.1 +
      upgradeAtkBonus,
  );
  const atkMult =
    (1 + setAtkMultBonus) *
    (isTransformed ? 1.55 : 1.0) *
    atkRoleMult;

  const def = Math.round(
    (8 +
      (lv - 1) * 3.1 +
      Math.pow(Math.max(0, lv - 1), 1.2) * 1.15 +
      setDefBonus +
      upgradeDefBonus +
      (isTransformed ? 26 + lv * 0.9 : 0)) *
      defRoleMult,
  );
  const critChance = Math.min(
    0.65,
    0.09 +
      (lv - 1) * 0.007 +
      setCritBonus +
      upgradeCritBonus +
      critRoleBonus +
      (isTransformed ? 0.14 : 0),
  );
  const critMultiplier = isTransformed ? 1.78 : 1.54;

  return {
    level: lv,
    exp: lv >= MAX_PLAYER_LEVEL ? 0 : Math.max(0, exp),
    expToNext: lv >= MAX_PLAYER_LEVEL ? 0 : getXpRequiredForLevel(lv),
    maxHp: baseMaxHp,
    atk: Math.round(rawBaseAtk * atkMult),
    def,
    critChance,
    critMultiplier,
  };
}

export type MonsterArchetype =
  | 'quadruped_agile'
  | 'quadruped_prowl'
  | 'quadruped_heavy'
  | 'quadruped_boss'
  | 'flyer'
  | 'arachnid'
  | 'serpent'
  | 'worm_boss'
  | 'flyer_spirit'
  | 'biped_warrior'
  | 'biped_shaman'
  | 'biped_colossus';

export type MonsterKind =
  | 'lv3_deer'
  | 'lv6_wolf'
  | 'lv11_bear'
  | 'lv18_panther_boss'
  | 'lv20_bat'
  | 'lv23_spider'
  | 'lv26_serpent'
  | 'lv31_worm_boss'
  | 'lv33_skeleton'
  | 'lv37_shaman'
  | 'lv44_spirit'
  | 'lv50_red_giant_boss'
  | 'lv51_pharaoh_guard'
  | 'lv54_pharaoh_warden'
  | 'lv57_pharaoh_champion'
  | 'lv60_pharaoh_boss';

export interface MonsterTierStats {
  kind: MonsterKind;
  name: string;
  level: number;
  isBoss: boolean;
  glbFile: string;
  archetype: MonsterArchetype;
  combatStyle: 'melee' | 'ranged';
  projectileSpeed?: number;
  maxHp: number;
  atk: number;
  def: number;
  xpReward: number;
  respawnSec: number;
  targetHeight: number;
  hoverHeight: number;
  hpBarHeight: number;
  bodyRadius: number;
  yawOffset: number;
  moveSpeed: number;
  leashRange: number;
  aggroRange: number;
  attackRange: number;
  hitReach: number;
  portraitUrl: string;
  accentHex: number;
  attackLightHex: number;
  vfxCoreColor: [number, number, number];
  vfxEdgeColor: [number, number, number];
}

export const MONSTER_TIER_STATS: Record<MonsterKind, MonsterTierStats> = {
  lv3_deer: {
    kind: 'lv3_deer',
    name: 'กวางป่าเขาเหล็ก',
    level: 3,
    isBoss: false,
    glbFile: 'mon3.glb',
    archetype: 'quadruped_agile',
    combatStyle: 'melee',
    maxHp: 210,
    atk: 17,
    def: 5,
    xpReward: 24,
    respawnSec: 6.5,
    targetHeight: 1.9,
    hoverHeight: 0,
    hpBarHeight: 2.35,
    bodyRadius: 0.9,
    yawOffset: 0,
    moveSpeed: 4.1,
    leashRange: 17,
    aggroRange: 8.5,
    attackRange: 2.35,
    hitReach: 3.15,
    portraitUrl: '',
    accentHex: 0xa3e635,
    attackLightHex: 0x84cc16,
    vfxCoreColor: [0.92, 1.0, 0.72],
    vfxEdgeColor: [0.45, 0.85, 0.16],
  },
  lv6_wolf: {
    kind: 'lv6_wolf',
    name: 'หมาป่าเงาจันทร์',
    level: 6,
    isBoss: false,
    glbFile: 'mon6-v1.glb',
    archetype: 'quadruped_prowl',
    combatStyle: 'melee',
    maxHp: 420,
    atk: 26,
    def: 10,
    xpReward: 46,
    respawnSec: 7.5,
    targetHeight: 1.8,
    hoverHeight: 0,
    hpBarHeight: 2.3,
    bodyRadius: 0.96,
    yawOffset: 0,
    moveSpeed: 4.35,
    leashRange: 18,
    aggroRange: 9.2,
    attackRange: 2.45,
    hitReach: 3.3,
    portraitUrl: '',
    accentHex: 0xf59e0b,
    attackLightHex: 0xf97316,
    vfxCoreColor: [1.0, 0.92, 0.65],
    vfxEdgeColor: [0.96, 0.45, 0.08],
  },
  lv11_bear: {
    kind: 'lv11_bear',
    name: 'หมีเกราะเหล็ก',
    level: 11,
    isBoss: false,
    glbFile: 'mon11-v1.glb',
    archetype: 'quadruped_heavy',
    combatStyle: 'melee',
    maxHp: 820,
    atk: 42,
    def: 17,
    xpReward: 93,
    respawnSec: 8.5,
    targetHeight: 2.05,
    hoverHeight: 0,
    hpBarHeight: 2.55,
    bodyRadius: 1.05,
    yawOffset: 0,
    moveSpeed: 4.5,
    leashRange: 20,
    aggroRange: 10.5,
    attackRange: 2.6,
    hitReach: 3.55,
    portraitUrl: '',
    accentHex: 0x38bdf8,
    attackLightHex: 0x60a5fa,
    vfxCoreColor: [0.82, 0.96, 1.0],
    vfxEdgeColor: [0.22, 0.65, 0.98],
  },
  lv18_panther_boss: {
    kind: 'lv18_panther_boss',
    name: 'เสือดำปีศาจแห่งพงไพร',
    level: 18,
    isBoss: true,
    glbFile: 'boss15.glb',
    archetype: 'quadruped_boss',
    combatStyle: 'melee',
    maxHp: 3800,
    atk: 78,
    def: 30,
    xpReward: 475,
    respawnSec: 300,
    targetHeight: 3.1,
    hoverHeight: 0,
    hpBarHeight: 3.85,
    bodyRadius: 1.45,
    yawOffset: 0,
    moveSpeed: 5.25,
    leashRange: 30,
    aggroRange: 14.5,
    attackRange: 3.55,
    hitReach: 4.65,
    portraitUrl: '',
    accentHex: 0xef4444,
    attackLightHex: 0xff5a1f,
    vfxCoreColor: [1.0, 0.85, 0.55],
    vfxEdgeColor: [0.94, 0.22, 0.14],
  },
  lv20_bat: {
    kind: 'lv20_bat',
    name: 'ค้างคาวปีศาจรัตติกาล',
    level: 20,
    isBoss: false,
    glbFile: 'mon20-v1.glb',
    archetype: 'flyer',
    combatStyle: 'melee',
    maxHp: 2100,
    atk: 82,
    def: 34,
    xpReward: 240,
    respawnSec: 9,
    targetHeight: 2.05,
    hoverHeight: 0.72,
    hpBarHeight: 3.15,
    bodyRadius: 1.0,
    yawOffset: 0,
    moveSpeed: 4.85,
    leashRange: 21,
    aggroRange: 12.5,
    attackRange: 2.75,
    hitReach: 3.65,
    portraitUrl: '',
    accentHex: 0x5eead4,
    attackLightHex: 0x2dd4bf,
    vfxCoreColor: [0.85, 1.0, 0.96],
    vfxEdgeColor: [0.18, 0.84, 0.75],
  },
  lv23_spider: {
    kind: 'lv23_spider',
    name: 'แมงมุมยักษ์ใต้พิภพ',
    level: 23,
    isBoss: false,
    glbFile: 'mon24-v1.glb',
    archetype: 'arachnid',
    combatStyle: 'melee',
    maxHp: 3150,
    atk: 102,
    def: 42,
    xpReward: 360,
    respawnSec: 9.5,
    targetHeight: 2.1,
    hoverHeight: 0,
    hpBarHeight: 2.75,
    bodyRadius: 1.12,
    yawOffset: 0,
    moveSpeed: 4.95,
    leashRange: 22,
    aggroRange: 13.0,
    attackRange: 2.85,
    hitReach: 3.8,
    portraitUrl: '',
    accentHex: 0xc084fc,
    attackLightHex: 0xa855f7,
    vfxCoreColor: [0.95, 0.85, 1.0],
    vfxEdgeColor: [0.66, 0.33, 0.97],
  },
  lv26_serpent: {
    kind: 'lv26_serpent',
    name: 'อสรพิษศิลาอาถรรพ์',
    level: 26,
    isBoss: false,
    glbFile: 'mon27-v1.glb',
    archetype: 'serpent',
    combatStyle: 'melee',
    maxHp: 4600,
    atk: 124,
    def: 54,
    xpReward: 530,
    respawnSec: 10.5,
    targetHeight: 2.4,
    hoverHeight: 0,
    hpBarHeight: 3.05,
    bodyRadius: 1.18,
    yawOffset: 0,
    moveSpeed: 4.5,
    leashRange: 22,
    aggroRange: 11.5,
    attackRange: 3.0,
    hitReach: 3.95,
    portraitUrl: '',
    accentHex: 0xfacc15,
    attackLightHex: 0xeab308,
    vfxCoreColor: [1.0, 0.96, 0.65],
    vfxEdgeColor: [0.85, 0.65, 0.08],
  },
  lv31_worm_boss: {
    kind: 'lv31_worm_boss',
    name: 'หนอนยักษ์ปีศาจแห่งหุบเหว',
    level: 31,
    isBoss: true,
    glbFile: 'boss31-v1.glb',
    archetype: 'worm_boss',
    combatStyle: 'ranged',
    projectileSpeed: 20.5,
    maxHp: 12800,
    atk: 175,
    def: 72,
    xpReward: 1700,
    respawnSec: 300,
    targetHeight: 3.45,
    hoverHeight: 0,
    hpBarHeight: 4.35,
    bodyRadius: 1.6,
    yawOffset: 0,
    moveSpeed: 4.95,
    leashRange: 32,
    aggroRange: 16.5,
    attackRange: 10.8,
    hitReach: 14.3,
    portraitUrl: '',
    accentHex: 0x38bdf8,
    attackLightHex: 0x38bdf8,
    vfxCoreColor: [0.85, 0.98, 1.0],
    vfxEdgeColor: [0.16, 0.72, 0.98],
  },
  lv33_skeleton: {
    kind: 'lv33_skeleton',
    name: 'นักรบโครงกระดูกต้องสาป',
    level: 33,
    isBoss: false,
    glbFile: 'mon33-v1.glb',
    archetype: 'biped_warrior',
    combatStyle: 'melee',
    maxHp: 6800,
    atk: 185,
    def: 74,
    xpReward: 825,
    respawnSec: 10.5,
    targetHeight: 2.25,
    hoverHeight: 0,
    hpBarHeight: 2.9,
    bodyRadius: 1.08,
    yawOffset: 0,
    moveSpeed: 5.0,
    leashRange: 24,
    aggroRange: 13.5,
    attackRange: 2.9,
    hitReach: 3.85,
    portraitUrl: '',
    accentHex: 0xfb7185,
    attackLightHex: 0xf43f5e,
    vfxCoreColor: [1.0, 0.85, 0.88],
    vfxEdgeColor: [0.95, 0.25, 0.37],
  },
  lv37_shaman: {
    kind: 'lv37_shaman',
    name: 'หมอผีวิญญาณอเวจี',
    level: 37,
    isBoss: false,
    glbFile: 'mon37-v1.glb',
    archetype: 'biped_shaman',
    combatStyle: 'ranged',
    projectileSpeed: 19.0,
    maxHp: 9400,
    atk: 220,
    def: 88,
    xpReward: 1175,
    respawnSec: 11.5,
    targetHeight: 2.35,
    hoverHeight: 0,
    hpBarHeight: 3.05,
    bodyRadius: 1.15,
    yawOffset: 0,
    moveSpeed: 5.15,
    leashRange: 25,
    aggroRange: 14.0,
    attackRange: 9.6,
    hitReach: 13.1,
    portraitUrl: '',
    accentHex: 0xf97316,
    attackLightHex: 0xea580c,
    vfxCoreColor: [1.0, 0.88, 0.68],
    vfxEdgeColor: [0.92, 0.35, 0.05],
  },
  lv44_spirit: {
    kind: 'lv44_spirit',
    name: 'ภูตวิญญาณแค้น',
    level: 44,
    isBoss: false,
    glbFile: 'mon44-v1.glb',
    archetype: 'flyer_spirit',
    combatStyle: 'ranged',
    projectileSpeed: 21.0,
    maxHp: 14200,
    atk: 268,
    def: 108,
    xpReward: 1750,
    respawnSec: 12.5,
    targetHeight: 2.65,
    hoverHeight: 0.55,
    hpBarHeight: 3.75,
    bodyRadius: 1.28,
    yawOffset: 0,
    moveSpeed: 5.2,
    leashRange: 26,
    aggroRange: 14.5,
    attackRange: 10.2,
    hitReach: 13.7,
    portraitUrl: '',
    accentHex: 0xe11d48,
    attackLightHex: 0xdc2626,
    vfxCoreColor: [1.0, 0.78, 0.86],
    vfxEdgeColor: [0.88, 0.11, 0.28],
  },
  lv50_red_giant_boss: {
    kind: 'lv50_red_giant_boss',
    name: 'ปีศาจยักษ์แดงจ้าวอเวจี',
    level: 50,
    isBoss: true,
    glbFile: 'boss50-v1.glb',
    archetype: 'biped_colossus',
    combatStyle: 'melee',
    maxHp: 38000,
    atk: 360,
    def: 145,
    xpReward: 5500,
    respawnSec: 300,
    targetHeight: 3.85,
    hoverHeight: 0,
    hpBarHeight: 4.85,
    bodyRadius: 1.85,
    yawOffset: 0,
    moveSpeed: 5.3,
    leashRange: 34,
    aggroRange: 17.0,
    attackRange: 4.05,
    hitReach: 5.15,
    portraitUrl: '',
    accentHex: 0xdc2626,
    attackLightHex: 0xef4444,
    vfxCoreColor: [1.0, 0.82, 0.58],
    vfxEdgeColor: [0.86, 0.15, 0.15],
  },
  lv51_pharaoh_guard: {
    kind: 'lv51_pharaoh_guard',
    name: 'ผู้พิทักษ์วิหารฟาโร',
    level: 51,
    isBoss: false,
    glbFile: 'mon51-v1.glb',
    archetype: 'biped_warrior',
    combatStyle: 'melee',
    maxHp: 21000,
    atk: 315,
    def: 128,
    xpReward: 2550,
    respawnSec: 12,
    targetHeight: 2.38,
    hoverHeight: 0,
    hpBarHeight: 3.1,
    bodyRadius: 1.12,
    yawOffset: 0,
    moveSpeed: 4.9,
    leashRange: 18,
    aggroRange: 11.5,
    attackRange: 2.95,
    hitReach: 3.9,
    portraitUrl: '',
    accentHex: 0xf59e0b,
    attackLightHex: 0xfbbf24,
    vfxCoreColor: [1.0, 0.94, 0.72],
    vfxEdgeColor: [0.96, 0.62, 0.08],
  },
  lv54_pharaoh_warden: {
    kind: 'lv54_pharaoh_warden',
    name: 'องครักษ์ศิลาฟาโร',
    level: 54,
    isBoss: false,
    glbFile: 'mon54-v1.glb',
    archetype: 'biped_warrior',
    combatStyle: 'melee',
    maxHp: 28500,
    atk: 360,
    def: 148,
    xpReward: 3350,
    respawnSec: 13,
    targetHeight: 2.52,
    hoverHeight: 0,
    hpBarHeight: 3.25,
    bodyRadius: 1.18,
    yawOffset: 0,
    moveSpeed: 5.05,
    leashRange: 19,
    aggroRange: 12.0,
    attackRange: 3.05,
    hitReach: 4.05,
    portraitUrl: '',
    accentHex: 0x38bdf8,
    attackLightHex: 0x0ea5e9,
    vfxCoreColor: [0.85, 0.96, 1.0],
    vfxEdgeColor: [0.14, 0.68, 0.96],
  },
  lv57_pharaoh_champion: {
    kind: 'lv57_pharaoh_champion',
    name: 'แชมเปี้ยนต้องสาปฟาโร',
    level: 57,
    isBoss: false,
    glbFile: 'mon57-v1.glb',
    archetype: 'biped_warrior',
    combatStyle: 'melee',
    maxHp: 38000,
    atk: 410,
    def: 170,
    xpReward: 4350,
    respawnSec: 14,
    targetHeight: 2.66,
    hoverHeight: 0,
    hpBarHeight: 3.45,
    bodyRadius: 1.24,
    yawOffset: 0,
    moveSpeed: 5.2,
    leashRange: 20,
    aggroRange: 12.5,
    attackRange: 3.15,
    hitReach: 4.2,
    portraitUrl: '',
    accentHex: 0xa855f7,
    attackLightHex: 0xc084fc,
    vfxCoreColor: [0.95, 0.85, 1.0],
    vfxEdgeColor: [0.66, 0.25, 0.95],
  },
  lv60_pharaoh_boss: {
    kind: 'lv60_pharaoh_boss',
    name: 'มหาเทพฟาโรผู้พิทักษ์',
    level: 60,
    isBoss: true,
    glbFile: 'boss60-v1.glb',
    archetype: 'biped_colossus',
    combatStyle: 'melee',
    maxHp: 98000,
    atk: 545,
    def: 215,
    xpReward: 15000,
    respawnSec: 300,
    targetHeight: 4.25,
    hoverHeight: 0,
    hpBarHeight: 5.35,
    bodyRadius: 1.95,
    yawOffset: 0,
    moveSpeed: 5.25,
    leashRange: 24,
    aggroRange: 14.5,
    attackRange: 4.25,
    hitReach: 5.4,
    portraitUrl: '',
    accentHex: 0xf59e0b,
    attackLightHex: 0xff6b1a,
    vfxCoreColor: [1.0, 0.9, 0.56],
    vfxEdgeColor: [0.96, 0.36, 0.08],
  },
};

export function calculatePlayerDamage(
  stats: PlayerCombatStats,
  skillRatio: number,
  targetLevel: number,
  targetDef: number,
): { damage: number; isCrit: boolean } {
  const isCrit = Math.random() < stats.critChance;
  const variance = 0.92 + Math.random() * 0.16;
  const levelDiff = Math.max(-8, Math.min(8, stats.level - targetLevel));
  const levelFactor = 1 + levelDiff * 0.032;
  const defMitigation = 100 / (100 + targetDef * 1.45);
  const raw =
    stats.atk *
    skillRatio *
    levelFactor *
    defMitigation *
    variance *
    (isCrit ? stats.critMultiplier : 1);
  return {
    damage: Math.max(4, Math.round(raw)),
    isCrit,
  };
}

export function calculateMonsterDamage(
  monsterAtk: number,
  monsterLevel: number,
  attackMult: number,
  playerStats: PlayerCombatStats,
): number {
  const levelDiff = Math.max(-6, Math.min(10, monsterLevel - playerStats.level));
  const levelFactor = 1 + levelDiff * 0.04;
  const defMitigation = 95 / (95 + playerStats.def * 1.85);
  const variance = 0.9 + Math.random() * 0.2;
  const raw = monsterAtk * attackMult * levelFactor * defMitigation * variance;
  return Math.max(2, Math.round(raw));
}
