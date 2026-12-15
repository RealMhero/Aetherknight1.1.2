import {
  ARMOR_SET_DEFS,
  ARMOR_SET_ORDER,
  type ArmorSetTier,
  createInitialPieceCounts,
  createInitialUpgradeLevels,
  type EquippedGearMap,
  GEAR_PIECE_ORDER,
  type GearPieceCounts,
  type GearPieceSlot,
  type GearUpgradeLevels,
} from './progression';
import type { WeaponMode } from './character/types';
import { resolveAssetUrl } from '../config/assetManifest';

export type SetPieceKey = GearPieceSlot;

export type GearPieceItemId = `gear_${ArmorSetTier}_${GearPieceSlot}`;

export type FullSetBagItemId =
  | 'set_lv1'
  | 'set_lv10'
  | 'set_lv20'
  | 'set_lv30'
  | 'set_lv40'
  | 'set_lv50';

export type BagItemId =
  | 'hp_potion'
  | 'exp_potion'
  | 'divine_elixir'
  | 'warp_scroll'
  | 'transform_scroll'
  | 'ancient_key'
  | 'mana_shard'
  | 'magic_scroll'
  | 'beast_trophy'
  | 'boss_core'
  | 'crystal_seal'
  | 'upgrade_stone_normal'
  | 'upgrade_stone_high'
  | 'upgrade_stone_super'
  | 'mining_gloves'
  | 'knight_helm'
  | 'silver_plate_armor'
  | 'knight_gauntlets'
  | 'knight_greaves'
  | 'lion_ring'
  | 'aether_pendant'
  | 'knight_sword_set'
  | 'celestial_bow'
  | 'mystic_orb'
  | FullSetBagItemId
  | GearPieceItemId;

export type BagItemCategory = 'equipment' | 'consumable' | 'material' | 'quest';

export interface BagItemDef {
  id: BagItemId;
  nameTh: string;
  category: BagItemCategory;
  shortEffect: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  buyGold?: number;
  sellGold?: number;
  expValue?: number;
  setTier?: ArmorSetTier;
  pieceSlot?: GearPieceSlot;
}

export interface InventoryState {
  gold: number;
  hpPotions: number;
  expPotions: number;
  divineElixirs: number;
  warpScrolls: number;
  transformScrolls: number;
  manaShards: number;
  ancientKeys: number;
  magicScrolls: number;
  beastTrophies: number;
  bossCores: number;
  crystalSeals: number;
  upgradeStonesNormal: number;
  upgradeStonesHigh: number;
  upgradeStonesSuper: number;
  miningGloves: number;
  miningGloveDurability: number;
  setCounts: Record<ArmorSetTier, number>;
  pieceCounts: GearPieceCounts;
  gearUpgradeLevels: GearUpgradeLevels;
}

export const DEFAULT_INVENTORY: InventoryState = {
  gold: 420,
  hpPotions: 5,
  expPotions: 1,
  divineElixirs: 2,
  warpScrolls: 3,
  transformScrolls: 5,
  manaShards: 0,
  ancientKeys: 0,
  magicScrolls: 0,
  beastTrophies: 0,
  bossCores: 0,
  crystalSeals: 0,
  upgradeStonesNormal: 0,
  upgradeStonesHigh: 0,
  upgradeStonesSuper: 0,
  miningGloves: 0,
  miningGloveDurability: 0,
  setCounts: {
    lv1: 1,
    lv10: 0,
    lv20: 0,
    lv30: 0,
    lv40: 0,
    lv50: 0,
  },
  pieceCounts: createInitialPieceCounts(1),
  gearUpgradeLevels: createInitialUpgradeLevels(),
};

export const PIECE_SLOT_LABEL_TH: Record<GearPieceSlot, string> = {
  helm: 'หมวกเกราะ',
  armor: 'เสื้อเกราะ',
  arms: 'ปลอกแขน/ถุงมือ',
  boots: 'รองเท้า/สนับแข้ง',
  ring: 'แหวน',
  neck: 'สร้อยคอ',
  sword: 'ดาบคู่',
  bow: 'คันธนู',
  orb: 'คฑาเวท',
};

export const SET_PIECE_NAMES_TH: Record<ArmorSetTier, Record<GearPieceSlot, string>> = {
  lv1: {
    helm: 'หมวกเหล็กฝึกหัด (Lv.1)',
    armor: 'เสื้อเกราะนักรบฝึกหัด (Lv.1)',
    arms: 'ถุงมือหนังฝึกหัด (Lv.1)',
    boots: 'รองเท้าหนังฝึกหัด (Lv.1)',
    ring: 'แหวนอัศวินฝึกหัด (Lv.1)',
    neck: 'สร้อยคริสตัลฝึกหัด (Lv.1)',
    sword: 'ดาบคู่ฝึกหัด (Lv.1)',
    bow: 'ธนูไม้ฝึกหัด (Lv.1)',
    orb: 'คฑาเวทฝึกหัด (Lv.1)',
  },
  lv10: {
    helm: 'หมวกเหล็กกล้ารุ่งอรุณ (Lv.10)',
    armor: 'เกราะเหล็กกล้ารุ่งอรุณ (Lv.10)',
    arms: 'ถุงมือเหล็กกล้า (Lv.10)',
    boots: 'สนับแข้งเหล็กกล้า (Lv.10)',
    ring: 'แหวนรุ่งอรุณ (Lv.10)',
    neck: 'สร้อยรุ่งอรุณ (Lv.10)',
    sword: 'ดาบคู่เหล็กกล้า (Lv.10)',
    bow: 'ธนูเหล็กกล้า (Lv.10)',
    orb: 'คฑาสายฟ้ารุ่งอรุณ (Lv.10)',
  },
  lv20: {
    helm: 'หมวกองครักษ์ราชันย์ (Lv.20)',
    armor: 'เกราะองครักษ์ราชันย์ (Lv.20)',
    arms: 'ปลอกแขนราชันย์ (Lv.20)',
    boots: 'สนับแข้งราชันย์ (Lv.20)',
    ring: 'แหวนราชันย์ (Lv.20)',
    neck: 'สร้อยราชันย์ (Lv.20)',
    sword: 'ดาบคู่องครักษ์ราชันย์ (Lv.20)',
    bow: 'ธนูทองคำราชันย์ (Lv.20)',
    orb: 'คฑาเวทอเวจีราชันย์ (Lv.20)',
  },
  lv30: {
    helm: 'หมวกขุนพลปีกแสง (Lv.30)',
    armor: 'เกราะขุนพลปีกแสง (Lv.30)',
    arms: 'ปลอกแขนปีกแสง (Lv.30)',
    boots: 'รองเท้าเกราะปีกแสง (Lv.30)',
    ring: 'แหวนขุนพลปีกแสง (Lv.30)',
    neck: 'สร้อยขุนพลปีกแสง (Lv.30)',
    sword: 'ดาบคู่ปีกแสง (Lv.30)',
    bow: 'ธนูปีกแสง (Lv.30)',
    orb: 'คฑาพายุอัสนี (Lv.30)',
  },
  lv40: {
    helm: 'หมวกมหาอัศวินสวรรค์ (Lv.40)',
    armor: 'เกราะมหาอัศวินสวรรค์ (Lv.40)',
    arms: 'ปลอกแขนสวรรค์ (Lv.40)',
    boots: 'สนับแข้งสวรรค์ (Lv.40)',
    ring: 'แหวนมหาอัศวิน (Lv.40)',
    neck: 'สร้อยมหาอัศวิน (Lv.40)',
    sword: 'ดาบคู่ศักดิ์สิทธิ์สวรรค์ (Lv.40)',
    bow: 'ธนูเทพสวรรค์ (Lv.40)',
    orb: 'คฑาจักรพรรดิดารา (Lv.40)',
  },
  lv50: {
    helm: 'มงกุฎเทพเซราฟิม (Lv.50)',
    armor: 'เกราะปีกเซราฟิมนิรันดร์ (Lv.50)',
    arms: 'ปลอกแขนเซราฟิม (Lv.50)',
    boots: 'สนับแข้งเซราฟิม (Lv.50)',
    ring: 'แหวนจักรพรรดิเซราฟิม (Lv.50)',
    neck: 'สร้อยดาราเซราฟิม (Lv.50)',
    sword: 'มหาดาบคู่เซราฟิมนิรันดร์ (Lv.50)',
    bow: 'มหาธนูเซราฟิมนิรันดร์ (Lv.50)',
    orb: 'มหาคฑาเซราฟิมนิรันดร์ (Lv.50)',
  },
};

export function makeGearPieceItemId(tier: ArmorSetTier, piece: GearPieceSlot): GearPieceItemId {
  return `gear_${tier}_${piece}`;
}

export function makeFullSetBagItemId(tier: ArmorSetTier): FullSetBagItemId {
  return `set_${tier}` as FullSetBagItemId;
}

export function parseGearPieceItemId(
  itemId: string,
): { tier: ArmorSetTier; piece: GearPieceSlot } | null {
  if (!itemId.startsWith('gear_')) return null;
  const parts = itemId.split('_');
  if (parts.length !== 3) return null;
  const tier = parts[1];
  const piece = parts[2] as GearPieceSlot;
  if (!ARMOR_SET_ORDER.includes(tier as ArmorSetTier)) return null;
  if (!GEAR_PIECE_ORDER.includes(piece)) return null;
  return { tier: tier as ArmorSetTier, piece };
}

export function getSetPieceIconPath(tier: ArmorSetTier, piece: SetPieceKey): string {
  const lvNum = tier.replace('lv', '');
  if (piece === 'helm' || piece === 'armor' || piece === 'arms' || piece === 'boots') {
    return resolveAssetUrl(`/ui/sets/lv${lvNum}_${piece}.webp`);
  }
  const legacyPrefix =
    tier === 'lv1' || tier === 'lv10'
      ? 'starter'
      : tier === 'lv20' || tier === 'lv30'
        ? 'kings1'
        : 'kings2';
  return resolveAssetUrl(`/ui/sets/${legacyPrefix}_${piece}.webp`);
}

const RARITY_BY_TIER: Record<ArmorSetTier, 'common' | 'rare' | 'epic' | 'legendary'> = {
  lv1: 'common',
  lv10: 'rare',
  lv20: 'rare',
  lv30: 'epic',
  lv40: 'epic',
  lv50: 'legendary',
};

const BUY_PIECE_GOLD_BY_TIER: Partial<Record<ArmorSetTier, Record<GearPieceSlot, number>>> = {
  lv1: { helm: 120, armor: 180, arms: 110, boots: 120, ring: 140, neck: 150, sword: 160, bow: 160, orb: 160 },
  lv10: { helm: 360, armor: 540, arms: 320, boots: 350, ring: 420, neck: 440, sword: 480, bow: 480, orb: 480 },
  lv20: { helm: 850, armor: 1280, arms: 760, boots: 820, ring: 960, neck: 1020, sword: 1150, bow: 1150, orb: 1150 },
  lv30: { helm: 1950, armor: 2800, arms: 1750, boots: 1880, ring: 2200, neck: 2350, sword: 2600, bow: 2600, orb: 2600 },
};

const SELL_PIECE_GOLD_BY_TIER: Record<ArmorSetTier, number> = {
  lv1: 28,
  lv10: 75,
  lv20: 190,
  lv30: 420,
  lv40: 920,
  lv50: 2100,
};

const PIECE_EFFECT_TH: Record<GearPieceSlot, string> = {
  helm: 'เพิ่มพลังป้องกัน, HP สูงสุด และคริติคอลส่วนหัว',
  armor: 'เกราะหลัก เพิ่มพลังชีวิต HP และป้องกันสูงมาก',
  arms: 'เสริมพลังโจมตี แม่นยำคริติคอล และป้องกันแขน',
  boots: 'เสริม HP พลังป้องกัน และความคล่องแคล่วช่วงล่าง',
  ring: 'เสริมอัตราคริติคอลและพลังโจมตีอย่างโดดเด่น',
  neck: 'เสริม HP พลังโจมตี และโบนัสป้องกันสมดุล',
  sword: 'เพิ่มพลังโจมตีสายดาบคู่ (อาวุธประจำอาชีพ Royal Knight)',
  bow: 'เพิ่มพลังโจมตีสายธนู (อาวุธประจำอาชีพ Elf Archer)',
  orb: 'เพิ่มพลังโจมตีเวทมนตร์สายฟ้า (อาวุธประจำอาชีพ Mage)',
};

const GENERATED_PIECE_DEFS: Record<GearPieceItemId, BagItemDef> = {} as Record<GearPieceItemId, BagItemDef>;
for (const tier of ARMOR_SET_ORDER) {
  const setDef = ARMOR_SET_DEFS[tier];
  for (const piece of GEAR_PIECE_ORDER) {
    const id = makeGearPieceItemId(tier, piece);
    GENERATED_PIECE_DEFS[id] = {
      id,
      nameTh: SET_PIECE_NAMES_TH[tier][piece],
      category: 'equipment',
      shortEffect: `${PIECE_EFFECT_TH[piece]} (กำหนด Lv.${setDef.requiredLevel}+)`,
      rarity: RARITY_BY_TIER[tier],
      buyGold: BUY_PIECE_GOLD_BY_TIER[tier]?.[piece],
      sellGold: SELL_PIECE_GOLD_BY_TIER[tier],
      setTier: tier,
      pieceSlot: piece,
    };
  }
}

export const SHOP_EQUIPMENT_TIERS: readonly ArmorSetTier[] = ['lv1', 'lv10', 'lv20', 'lv30'];

export const BAG_ITEM_DEFS: Record<BagItemId, BagItemDef> = {
  hp_potion: {
    id: 'hp_potion',
    nameTh: 'ยาฟื้นพลัง HP',
    category: 'consumable',
    shortEffect: 'ค่อยๆ ฟื้นฟู HP 20% นาน 5 วิ (คูลดาวน์ 5 วิ · กด [H] หรือแตะ)',
    rarity: 'common',
    buyGold: 35,
    sellGold: 10,
  },
  exp_potion: {
    id: 'exp_potion',
    nameTh: 'น้ำยาเพิ่ม EXP',
    category: 'consumable',
    shortEffect: 'กดใช้รับค่าประสบการณ์ +180 EXP ทันที',
    rarity: 'rare',
    sellGold: 45,
    expValue: 180,
  },
  divine_elixir: {
    id: 'divine_elixir',
    nameTh: 'ฟื้นฟูเซราฟิมสวรรค์',
    category: 'consumable',
    shortEffect: 'ค่อยๆ ฟื้นฟู HP 50% นาน 3 วิ (คูลดาวน์ 10 วิ · กด [G] หรือแตะ)',
    rarity: 'epic',
    buyGold: 140,
    sellGold: 55,
  },
  warp_scroll: {
    id: 'warp_scroll',
    nameTh: 'ใบวาร์ปกลับหมู่บ้าน',
    category: 'consumable',
    shortEffect: 'วาร์ปกลับสู่หมู่บ้านสเตมิน่าทันทีจากทุกแผนที่',
    rarity: 'rare',
    buyGold: 80,
    sellGold: 20,
  },
  transform_scroll: {
    id: 'transform_scroll',
    nameTh: 'ใบคัมภีร์แปลงร่าง',
    category: 'consumable',
    shortEffect: 'ใช้แปลงร่างเป็นเทพเซราฟิมนาน 10 นาที (กดใช้หรือปุ่มแปลงร่าง)',
    rarity: 'epic',
    buyGold: 3000,
    sellGold: 750,
  },
  ancient_key: {
    id: 'ancient_key',
    nameTh: 'กุญแจโบราณ',
    category: 'quest',
    shortEffect: 'กดใช้เปิดหีบสมบัติรับ +120 ทอง & +80 EXP',
    rarity: 'rare',
    sellGold: 60,
    expValue: 80,
  },
  mana_shard: {
    id: 'mana_shard',
    nameTh: 'ผลึกอัญมณีเวทมนตร์',
    category: 'material',
    shortEffect: 'กดใช้ดูดซับพลังเวท (+60 EXP) หรือขายแลกทอง',
    rarity: 'rare',
    sellGold: 25,
    expValue: 60,
  },
  magic_scroll: {
    id: 'magic_scroll',
    nameTh: 'คัมภีร์โบราณ',
    category: 'quest',
    shortEffect: 'กดใช้ศึกษาคัมภีร์รับ +120 EXP หรือขาย 50 ทอง',
    rarity: 'epic',
    sellGold: 50,
    expValue: 120,
  },
  beast_trophy: {
    id: 'beast_trophy',
    nameTh: 'เขี้ยวอสูร',
    category: 'quest',
    shortEffect: 'วัตถุดิบจากมอนสเตอร์ ขายในร้านค้าได้ 18 ทอง',
    rarity: 'common',
    sellGold: 18,
  },
  boss_core: {
    id: 'boss_core',
    nameTh: 'แก่นวิญญาณบอส',
    category: 'quest',
    shortEffect: 'กดใช้รับ +240 EXP หรือขายแลก 150 ทอง',
    rarity: 'legendary',
    sellGold: 150,
    expValue: 240,
  },
  crystal_seal: {
    id: 'crystal_seal',
    nameTh: 'ผนึกคริสตั้น',
    category: 'material',
    shortEffect: 'แร่สกัดจากคริสตั้น ใช้หลอมหินตีบวกที่ช่างตีเหล็ก (หน้าบ้าน)',
    rarity: 'rare',
  },
  upgrade_stone_normal: {
    id: 'upgrade_stone_normal',
    nameTh: 'หินตีบวกธรรมดา',
    category: 'material',
    shortEffect: 'ใช้ตีบวกอุปกรณ์ +1 ถึง +15 ที่ NPC ช่างตีเหล็ก',
    rarity: 'rare',
  },
  upgrade_stone_high: {
    id: 'upgrade_stone_high',
    nameTh: 'หินสกัดระดับสูง',
    category: 'material',
    shortEffect: 'หินตีบวกพิเศษ: ป้องกันการลดระดับ/เสียหาย 100% หากตีพลาด',
    rarity: 'epic',
  },
  upgrade_stone_super: {
    id: 'upgrade_stone_super',
    nameTh: 'หินซุปเปอร์',
    category: 'material',
    shortEffect: 'หินเทพตีบวกติด 100% ทุกระดับ (ถึง +15)',
    rarity: 'legendary',
  },
  mining_gloves: {
    id: 'mining_gloves',
    nameTh: 'ถุงมือขุดแร่ (100 ครั้ง)',
    category: 'material',
    shortEffect: 'ลดเวลาขุดแร่ผนึกคริสตั้นจาก 5 วิ เหลือ 3 วิ (ใช้ครบ 100 ครั้งพังอัตโนมัติ)',
    rarity: 'rare',
    buyGold: 180,
    sellGold: 45,
  },
  knight_helm: {
    id: 'knight_helm',
    nameTh: 'หมวกเกราะอัศวิน',
    category: 'equipment',
    shortEffect: 'สวมใส่ป้องกันศีรษะ เพิ่ม HP & DEF ตามเซ็ตที่เลือก',
    rarity: 'rare',
  },
  silver_plate_armor: {
    id: 'silver_plate_armor',
    nameTh: 'เสื้อเกราะอัศวิน',
    category: 'equipment',
    shortEffect: 'สวมใส่เกราะลำตัวหลักของอัศวิน',
    rarity: 'epic',
  },
  knight_gauntlets: {
    id: 'knight_gauntlets',
    nameTh: 'ปลอกแขนและถุงมือเกราะ',
    category: 'equipment',
    shortEffect: 'สวมใส่ป้องกันแขนและเพิ่มแรงฟัน/ง้างธนู',
    rarity: 'rare',
  },
  knight_greaves: {
    id: 'knight_greaves',
    nameTh: 'สนับแข้งและรองเท้าเกราะ',
    category: 'equipment',
    shortEffect: 'สวมใส่เสริมพลังช่วงล่างและความคล่องตัว',
    rarity: 'rare',
  },
  lion_ring: {
    id: 'lion_ring',
    nameTh: 'แหวนตราอัศวิน',
    category: 'equipment',
    shortEffect: 'เพิ่มอัตราคริติคอลและพลังโจมตี',
    rarity: 'epic',
  },
  aether_pendant: {
    id: 'aether_pendant',
    nameTh: 'สร้อยเอเธอร์ศักดิ์สิทธิ์',
    category: 'equipment',
    shortEffect: 'เสริม HP สูงสุดและพลังป้องกันเวท',
    rarity: 'epic',
  },
  knight_sword_set: {
    id: 'knight_sword_set',
    nameTh: 'ดาบคู่พิทักษ์อัศวิน',
    category: 'equipment',
    shortEffect: 'สลับถือดาบคู่ (โจมตีประชิด +9% ATK)',
    rarity: 'rare',
  },
  celestial_bow: {
    id: 'celestial_bow',
    nameTh: 'คันธนูอัศวิน',
    category: 'equipment',
    shortEffect: 'สลับถือธนู (ยิงไกล +5% ATK)',
    rarity: 'rare',
  },
  mystic_orb: {
    id: 'mystic_orb',
    nameTh: 'คฑาเวทอเวจี',
    category: 'equipment',
    shortEffect: 'ถือคฑาเวท (โจมตีเวท +8% ATK)',
    rarity: 'rare',
  },
  set_lv1: {
    id: 'set_lv1',
    nameTh: 'เซ็ตชุดอัศวินฝึกหัด (Lv.1)',
    category: 'equipment',
    shortEffect: 'Lv.1+ · กดใส่ครบเซ็ต setlv1 (+60 HP, +6 DEF)',
    rarity: 'common',
    buyGold: 620,
    sellGold: 120,
    setTier: 'lv1',
  },
  set_lv10: {
    id: 'set_lv10',
    nameTh: 'เซ็ตเหล็กกล้ารุ่งอรุณ (Lv.10)',
    category: 'equipment',
    shortEffect: 'Lv.10+ · กดใส่ครบเซ็ต setlv10 (+150 HP, ATK x1.15)',
    rarity: 'rare',
    buyGold: 1950,
    sellGold: 360,
    setTier: 'lv10',
  },
  set_lv20: {
    id: 'set_lv20',
    nameTh: 'เซ็ตองครักษ์ราชันย์ (Lv.20)',
    category: 'equipment',
    shortEffect: 'Lv.20+ · กดใส่ครบเซ็ต setlv20 (+280 HP, ATK x1.26)',
    rarity: 'rare',
    buyGold: 4600,
    sellGold: 850,
    setTier: 'lv20',
  },
  set_lv30: {
    id: 'set_lv30',
    nameTh: 'เซ็ตขุนพลปีกแสง (Lv.30)',
    category: 'equipment',
    shortEffect: 'Lv.30+ · กดใส่ครบเซ็ต setlv30 (+440 HP, ATK x1.38)',
    rarity: 'epic',
    buyGold: 10500,
    sellGold: 1850,
    setTier: 'lv30',
  },
  set_lv40: {
    id: 'set_lv40',
    nameTh: 'เซ็ตมหาอัศวินสวรรค์ (Lv.40)',
    category: 'equipment',
    shortEffect: 'Lv.40+ · กดใส่ครบเซ็ต setlv40 (+660 HP, ATK x1.54)',
    rarity: 'epic',
    sellGold: 4200,
    setTier: 'lv40',
  },
  set_lv50: {
    id: 'set_lv50',
    nameTh: 'เซ็ตเทพเซราฟิมนิรันดร์ (Lv.50)',
    category: 'equipment',
    shortEffect: 'Lv.50+ · กดใส่ครบเซ็ต setlv50 (+950 HP, ATK x1.74)',
    rarity: 'legendary',
    sellGold: 9500,
    setTier: 'lv50',
  },
  ...GENERATED_PIECE_DEFS,
};

export interface BagGridEntry {
  slotIndex: number;
  itemId: BagItemId;
  count: number;
  equipped: boolean;
}

export const MAX_BAG_SLOTS = 200;

export function buildBagGridEntries(
  inv: InventoryState,
  _weaponMode: WeaponMode,
  _armorEquipped: boolean,
  _equippedSet: ArmorSetTier = 'lv1',
  equippedGear?: EquippedGearMap,
): BagGridEntry[] {
  const list: Omit<BagGridEntry, 'slotIndex'>[] = [];

  if (inv.hpPotions > 0) list.push({ itemId: 'hp_potion', count: inv.hpPotions, equipped: false });
  if (inv.warpScrolls > 0) list.push({ itemId: 'warp_scroll', count: inv.warpScrolls, equipped: false });
  if (inv.transformScrolls > 0) list.push({ itemId: 'transform_scroll', count: inv.transformScrolls, equipped: false });
  if (inv.divineElixirs > 0) list.push({ itemId: 'divine_elixir', count: inv.divineElixirs, equipped: false });
  if (inv.expPotions > 0) list.push({ itemId: 'exp_potion', count: inv.expPotions, equipped: false });
  if (inv.ancientKeys > 0) list.push({ itemId: 'ancient_key', count: inv.ancientKeys, equipped: false });
  if (inv.magicScrolls > 0) list.push({ itemId: 'magic_scroll', count: inv.magicScrolls, equipped: false });
  if (inv.manaShards > 0) list.push({ itemId: 'mana_shard', count: inv.manaShards, equipped: false });
  if (inv.beastTrophies > 0) list.push({ itemId: 'beast_trophy', count: inv.beastTrophies, equipped: false });
  if (inv.bossCores > 0) list.push({ itemId: 'boss_core', count: inv.bossCores, equipped: false });

  if (inv.crystalSeals > 0) list.push({ itemId: 'crystal_seal', count: inv.crystalSeals, equipped: false });
  if (inv.upgradeStonesNormal > 0) list.push({ itemId: 'upgrade_stone_normal', count: inv.upgradeStonesNormal, equipped: false });
  if (inv.upgradeStonesHigh > 0) list.push({ itemId: 'upgrade_stone_high', count: inv.upgradeStonesHigh, equipped: false });
  if (inv.upgradeStonesSuper > 0) list.push({ itemId: 'upgrade_stone_super', count: inv.upgradeStonesSuper, equipped: false });
  const totalGloves = inv.miningGloves + (inv.miningGloveDurability > 0 ? 1 : 0);
  if (totalGloves > 0) {
    list.push({ itemId: 'mining_gloves', count: totalGloves, equipped: inv.miningGloveDurability > 0 });
  }

  // Individual gear pieces owned (1:1 per piece)
  const tiersHighToLow: ArmorSetTier[] = [...ARMOR_SET_ORDER].reverse();
  for (const tier of tiersHighToLow) {
    const counts = inv.pieceCounts?.[tier];
    if (!counts) continue;
    for (const piece of GEAR_PIECE_ORDER) {
      const cnt = counts[piece] ?? 0;
      if (cnt > 0) {
        const isEquipped = equippedGear ? equippedGear[piece] === tier : false;
        for (let i = 0; i < cnt; i++) {
          list.push({
            itemId: makeGearPieceItemId(tier, piece),
            count: 1,
            equipped: isEquipped && i === 0,
          });
        }
      }
    }
  }

  return list.slice(0, MAX_BAG_SLOTS).map((entry, idx) => ({
    ...entry,
    slotIndex: idx,
  }));
}

export interface KnightRankInfo {
  title: string;
  tier: number;
  badgeColor: string;
  nextGoal: string;
}

export function computeKnightRank(
  level: number,
  bossesSlain: number,
  monstersSlain: number,
): KnightRankInfo {
  if (level >= 40 || bossesSlain >= 12) {
    return {
      title: 'Seraphic Sovereign',
      tier: 5,
      badgeColor: '#7dd3fc',
      nextGoal: 'ราชาอัศวินสูงสุดแห่ง Aether Knight Realm',
    };
  }
  if (level >= 25 || bossesSlain >= 5) {
    return {
      title: 'Grand Aether Knight',
      tier: 4,
      badgeColor: '#fbbf24',
      nextGoal: 'เลเวล 40 หรือโค่นบอส 12 ตัว เพื่อสู่ระดับ 5',
    };
  }
  if (level >= 14 || bossesSlain >= 2 || monstersSlain >= 40) {
    return {
      title: 'Royal Paladin',
      tier: 3,
      badgeColor: '#e2e8f0',
      nextGoal: 'เลเวล 25 หรือโค่นบอส 5 ตัว เพื่อสู่ระดับ 4',
    };
  }
  if (level >= 5 || monstersSlain >= 10) {
    return {
      title: 'Silver Vanguard',
      tier: 2,
      badgeColor: '#86efac',
      nextGoal: 'เลเวล 14 หรือโค่นบอส 2 ตัว เพื่อสู่ระดับ 3',
    };
  }
  return {
    title: 'Initiate Squire',
    tier: 1,
    badgeColor: '#d6d3d1',
    nextGoal: 'เลเวล 5 หรือกำจัดมอนสเตอร์ 10 ตัว เพื่อเลื่อนขั้น',
  };
}
