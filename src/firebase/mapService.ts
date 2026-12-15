import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  get as rtdbGet,
  onValue as rtdbOnValue,
  ref as rtdbRef,
  remove as rtdbRemove,
  serverTimestamp as rtdbServerTimestamp,
  set as rtdbSet,
} from 'firebase/database';
import type { User } from 'firebase/auth';
import {
  ALL_PRELOAD_IMAGE_PATHS,
  preloadImageWithFallback,
} from '../config/assetManifest';
import {
  ACTIVE_MAP_ID,
  ALL_DEFAULT_MAPS,
  CHARACTER_SLOT_IDS,
  type CharacterClass,
  type CharacterSlotId,
  getFallbackWorldMap,
  isAdminEmail,
  MAP_ID_PATTERN,
  MAP_LIMITS,
  type PlayerSaveData,
  sanitizeWorldMapData,
  type WorldMapData,
} from '../game/mapData';
import { sanitizePlayerPreferences } from '../game/settings';
import { DEFAULT_INVENTORY } from '../game/inventory';
import { isSuperGmEmail, sanitizeSafeCharacterName, validateCharacterName } from '../shared/moderation';
import {
  ARMOR_SET_DEFS,
  ARMOR_SET_ORDER,
  type ArmorSetTier,
  clampUpgradeLevel,
  createInitialPieceCounts,
  createInitialUpgradeLevels,
  DEFAULT_EQUIPPED_GEAR,
  type EquippedGearMap,
  GEAR_PIECE_ORDER,
  type GearPieceCounts,
  type GearUpgradeLevels,
  getDominantArmorTier,
  LEVEL_MILESTONE_REWARDS,
  MAX_PLAYER_LEVEL,
  normalizeArmorSetTier,
  normalizeGearSlotTier,
  TRANSFORM_DURATION_SECONDS,
} from '../game/progression';
import {
  auth,
  clearPendingRegistrationName,
  db,
  formatFirestoreSaveError,
  getPendingRegistrationName,
  handleFirestoreError,
  isFirebasePermissionError,
  OperationType,
  rtdb,
  testConnection,
  USE_REALTIME_DATABASE,
} from './client';

export type MapLoadSource = 'firebase' | 'cache' | 'local';

export interface MapPreloadResult {
  mapData: WorldMapData;
  source: MapLoadSource;
  fromServer: boolean;
}

const MAP_CACHE_PREFIX = 'aetherknight_world_map_v3_';
const memoryMapCache = new Map<string, MapPreloadResult>();

function readCachedMap(mapId: string): WorldMapData | null {
  try {
    const raw = window.localStorage.getItem(`${MAP_CACHE_PREFIX}${mapId}`);
    if (!raw) return null;
    const parsed = sanitizeWorldMapData(JSON.parse(raw));
    if (!parsed || parsed.version < getFallbackWorldMap(mapId).version) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedMap(mapData: WorldMapData): void {
  try {
    window.localStorage.setItem(`${MAP_CACHE_PREFIX}${mapData.mapId}`, JSON.stringify(mapData));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

async function fetchSingleWorldMap(
  validId: string,
  reachable: boolean,
): Promise<MapPreloadResult> {
  const cached = readCachedMap(validId);
  const fallbackMap = cached ?? getFallbackWorldMap(validId);

  if (!reachable) {
    const res: MapPreloadResult = {
      mapData: fallbackMap,
      source: cached ? 'cache' : 'local',
      fromServer: false,
    };
    memoryMapCache.set(validId, res);
    return res;
  }

  const mapPath = `worldMaps/${validId}`;
  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      const snap = await rtdbGet(rtdbRef(rtdb, mapPath));
      if (snap.exists()) {
        const parsed = sanitizeWorldMapData(snap.val());
        if (parsed && parsed.version >= fallbackMap.version) {
          writeCachedMap(parsed);
          const res: MapPreloadResult = { mapData: parsed, source: 'firebase', fromServer: true };
          memoryMapCache.set(validId, res);
          return res;
        }
      }
    } else {
      const snap = await getDoc(doc(db, 'worldMaps', validId));
      if (snap.exists()) {
        const parsed = sanitizeWorldMapData(snap.data());
        if (parsed && parsed.version >= fallbackMap.version) {
          writeCachedMap(parsed);
          const res: MapPreloadResult = { mapData: parsed, source: 'firebase', fromServer: true };
          memoryMapCache.set(validId, res);
          return res;
        }
      }
    }
    const res: MapPreloadResult = {
      mapData: fallbackMap,
      source: cached ? 'cache' : 'local',
      fromServer: false,
    };
    memoryMapCache.set(validId, res);
    return res;
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (
      msg.includes('offline') ||
      msg.includes('unavailable') ||
      msg.includes('network') ||
      msg.includes('fetch') ||
      msg.includes('timeout') ||
      msg.includes('permission') ||
      msg.includes('not-found')
    ) {
      const res: MapPreloadResult = {
        mapData: fallbackMap,
        source: cached ? 'cache' : 'local',
        fromServer: false,
      };
      memoryMapCache.set(validId, res);
      return res;
    }
    const res: MapPreloadResult = {
      mapData: fallbackMap,
      source: cached ? 'cache' : 'local',
      fromServer: false,
    };
    memoryMapCache.set(validId, res);
    return res;
  }
}

export async function preloadWorldMap(
  mapId: string = ACTIVE_MAP_ID,
  onProgress?: (pct: number, statusLabel: string) => void,
): Promise<MapPreloadResult> {
  const validId =
    MAP_ID_PATTERN.test(mapId) && mapId.length <= MAP_LIMITS.maxIdLength
      ? mapId
      : ACTIVE_MAP_ID;
  const cached = memoryMapCache.get(validId);
  if (cached) {
    onProgress?.(44, `แผนที่ "${cached.mapData.name}" พร้อมใช้งานแล้ว`);
    return cached;
  }
  const fallbackMap = readCachedMap(validId) ?? getFallbackWorldMap(validId);
  onProgress?.(18, `กำลังโหลดข้อมูลแผนที่ "${fallbackMap.name}"...`);
  const reachable = await testConnection();
  const res = await fetchSingleWorldMap(validId, reachable);
  onProgress?.(44, `เตรียมแผนที่ "${res.mapData.name}" เรียบร้อย`);
  return res;
}

export async function preloadAllWorldMaps(
  primaryMapId: string = ACTIVE_MAP_ID,
  onProgress?: (completed: number, total: number, mapName: string) => void,
): Promise<MapPreloadResult> {
  const validPrimary =
    MAP_ID_PATTERN.test(primaryMapId) && primaryMapId.length <= MAP_LIMITS.maxIdLength
      ? primaryMapId
      : ACTIVE_MAP_ID;
  const reachable = await testConnection();
  const mapList = ALL_DEFAULT_MAPS;
  let completed = 0;

  const results = await Promise.all(
    mapList.map(async (m) => {
      const res = await fetchSingleWorldMap(m.mapId, reachable);
      completed += 1;
      onProgress?.(completed, mapList.length, res.mapData.name);
      return res;
    }),
  );

  return (
    results.find((r) => r.mapData.mapId === validPrimary) ??
    memoryMapCache.get(validPrimary) ??
    fetchSingleWorldMap(validPrimary, reachable)
  );
}

export async function loadWorldMapForPortal(
  mapId: string,
  onProgress?: (pct: number, statusLabel: string) => void,
): Promise<MapPreloadResult> {
  const validId =
    MAP_ID_PATTERN.test(mapId) && mapId.length <= MAP_LIMITS.maxIdLength
      ? mapId
      : ACTIVE_MAP_ID;
  const mem = memoryMapCache.get(validId);
  if (mem) {
    onProgress?.(44, `กำลังเปิดประตูสู่ "${mem.mapData.name}"...`);
    return mem;
  }
  return preloadWorldMap(validId, onProgress);
}

export function subscribeToWorldMap(
  mapId: string,
  onMapUpdate: (mapData: WorldMapData, source: MapLoadSource) => void,
): Unsubscribe {
  const validId =
    MAP_ID_PATTERN.test(mapId) && mapId.length <= MAP_LIMITS.maxIdLength
      ? mapId
      : ACTIVE_MAP_ID;
  const mapPath = `worldMaps/${validId}`;
  if (USE_REALTIME_DATABASE && rtdb) {
    return rtdbOnValue(
      rtdbRef(rtdb, mapPath),
      (snap) => {
        if (!snap.exists()) return;
        const parsed = sanitizeWorldMapData(snap.val());
        if (parsed && parsed.version >= getFallbackWorldMap(validId).version) {
          writeCachedMap(parsed);
          onMapUpdate(parsed, 'firebase');
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('permission')) return;
        handleFirestoreError(error, OperationType.GET, mapPath);
      },
    );
  }
  return onSnapshot(
    doc(db, 'worldMaps', validId),
    (snap) => {
      if (!snap.exists()) return;
      const parsed = sanitizeWorldMapData(snap.data());
      if (parsed && parsed.version >= getFallbackWorldMap(validId).version) {
        writeCachedMap(parsed);
        onMapUpdate(parsed, 'firebase');
      }
    },
    (error) => {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('permission')) return;
      handleFirestoreError(error, OperationType.GET, mapPath);
    },
  );
}

export function isVerifiedAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(user && user.emailVerified && isAdminEmail(user.email));
}

function buildStrictMapPayload(sanitized: WorldMapData, uid: string) {
  return {
    mapId: sanitized.mapId.slice(0, MAP_LIMITS.maxIdLength),
    name: sanitized.name.slice(0, MAP_LIMITS.maxNameLength),
    biome: sanitized.biome,
    version: sanitized.version,
    playableRadius: sanitized.playableRadius,
    terrainSize: sanitized.terrainSize,
    playerSpawn: {
      x: sanitized.playerSpawn.x,
      z: sanitized.playerSpawn.z,
      yaw: sanitized.playerSpawn.yaw,
    },
    bossSpawn: {
      x: sanitized.bossSpawn.x,
      z: sanitized.bossSpawn.z,
      name: sanitized.bossSpawn.name.slice(0, 64),
      level: sanitized.bossSpawn.level,
    },
    shrineCenter: {
      x: sanitized.shrineCenter.x,
      z: sanitized.shrineCenter.z,
    },
    castlePos: {
      x: sanitized.castlePos.x,
      y: sanitized.castlePos.y,
      z: sanitized.castlePos.z,
    },
    portals: JSON.parse(JSON.stringify(sanitized.portals.slice(0, MAP_LIMITS.maxPortals))),
    guardSpawns: JSON.parse(JSON.stringify(sanitized.guardSpawns.slice(0, MAP_LIMITS.maxGuards))),
    landmarks: JSON.parse(JSON.stringify(sanitized.landmarks.slice(0, MAP_LIMITS.maxLandmarks))),
    monsterSpawns: JSON.parse(JSON.stringify(sanitized.monsterSpawns.slice(0, MAP_LIMITS.maxMonsterSpawns))),
    crystalCoords: JSON.parse(JSON.stringify(sanitized.crystalCoords.slice(0, MAP_LIMITS.maxCrystals))),
    treeCoords: JSON.parse(JSON.stringify(sanitized.treeCoords.slice(0, MAP_LIMITS.maxTrees))),
    rockCoords: JSON.parse(JSON.stringify(sanitized.rockCoords.slice(0, MAP_LIMITS.maxRocks))),
    updatedBy: uid,
    updatedAt: USE_REALTIME_DATABASE ? rtdbServerTimestamp() : serverTimestamp(),
  };
}

export async function publishWorldMapToFirebase(mapData: WorldMapData): Promise<WorldMapData> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !isAdminEmail(user.email)) {
    throw new Error('เฉพาะผู้ดูแลระบบที่ยืนยันอีเมลแล้วเท่านั้นที่สามารถอัปเดตแผนที่บน Firebase ได้');
  }

  const sanitized = sanitizeWorldMapData(mapData) ?? getFallbackWorldMap(ACTIVE_MAP_ID);
  const mapPath = `worldMaps/${sanitized.mapId}`;
  const payload = buildStrictMapPayload(sanitized, user.uid);

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      await rtdbSet(rtdbRef(rtdb, mapPath), payload);
    } else {
      await setDoc(doc(db, 'worldMaps', sanitized.mapId), payload);
    }
    writeCachedMap(sanitized);
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, mapPath);
  }
}

export async function publishAllWorldMapsToFirebase(): Promise<WorldMapData[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !isAdminEmail(user.email)) {
    throw new Error('เฉพาะผู้ดูแลระบบที่ยืนยันอีเมลแล้วเท่านั้นที่สามารถซิงค์แผนที่ทั้ง 5 แมพขึ้น Firebase ได้');
  }

  const results: WorldMapData[] = [];
  for (const mapDef of ALL_DEFAULT_MAPS) {
    const published = await publishWorldMapToFirebase(mapDef);
    results.push(published);
  }
  return results;
}

function sanitizeDisplayName(
  name: string | null | undefined,
  email?: string | null,
  allowGmOverride?: boolean,
): string {
  const allowGm = allowGmOverride ?? isSuperGmEmail(email ?? auth.currentUser?.email);
  const emailLocal = email?.split('@')[0];
  const safeEmailFallback = sanitizeSafeCharacterName(emailLocal, 'อัศวินแห่งเอเธอร์', 48, { allowGm });
  return sanitizeSafeCharacterName(name, safeEmailFallback, 48, { allowGm });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return Math.PI;
  let wrapped = (yaw + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return round2(wrapped - Math.PI);
}

function clampCoord(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return round2(Math.min(max, Math.max(min, n)));
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const LEGACY_TIER_ALIAS: ReadonlyArray<{ legacy: string; tier: ArmorSetTier }> = [
  { legacy: 'starter', tier: 'lv1' },
  { legacy: 'kings1', tier: 'lv20' },
  { legacy: 'kings2', tier: 'lv30' },
];

function sanitizeSetCounts(raw: Record<string, unknown>): Record<ArmorSetTier, number> {
  const out: Record<ArmorSetTier, number> = {
    lv1: Math.min(999, Math.max(1, Math.round(typeof raw.starterSets === 'number' ? raw.starterSets : DEFAULT_INVENTORY.setCounts.lv1))),
    lv10: 0,
    lv20: Math.min(999, Math.max(0, Math.round(typeof raw.kings1Sets === 'number' ? raw.kings1Sets : 0))),
    lv30: Math.min(999, Math.max(0, Math.round(typeof raw.kings2Sets === 'number' ? raw.kings2Sets : 0))),
    lv40: 0,
    lv50: 0,
  };
  const src = raw.setCounts && typeof raw.setCounts === 'object' ? (raw.setCounts as Record<string, unknown>) : null;
  if (src) {
    for (const tier of ARMOR_SET_ORDER) {
      const val = src[tier];
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[tier] = Math.min(999, Math.max(tier === 'lv1' ? 1 : 0, Math.round(val)));
      }
    }
  }
  return out;
}

function sanitizePieceCounts(
  raw: unknown,
  setCounts: Record<ArmorSetTier, number>,
): GearPieceCounts {
  const out = createInitialPieceCounts(1);
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  for (const tier of ARMOR_SET_ORDER) {
    const alias = LEGACY_TIER_ALIAS.find((a) => a.tier === tier);
    const tierRawObj =
      src[tier] && typeof src[tier] === 'object'
        ? (src[tier] as Record<string, unknown>)
        : alias && src[alias.legacy] && typeof src[alias.legacy] === 'object'
          ? (src[alias.legacy] as Record<string, unknown>)
          : null;
    for (const piece of GEAR_PIECE_ORDER) {
      const val = tierRawObj?.[piece];
      const minWeapon = tier === 'lv1' && (piece === 'sword' || piece === 'bow' || piece === 'orb') ? 1 : 0;
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[tier][piece] = Math.min(999, Math.max(minWeapon, Math.round(val)));
      } else {
        out[tier][piece] = Math.min(999, Math.max(minWeapon, setCounts[tier] ?? 0));
      }
    }
  }
  return out;
}

function sanitizeUpgradeLevels(raw: unknown): GearUpgradeLevels {
  const out = createInitialUpgradeLevels();
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const tier of ARMOR_SET_ORDER) {
    const alias = LEGACY_TIER_ALIAS.find((a) => a.tier === tier);
    const tierRaw =
      src[tier] && typeof src[tier] === 'object'
        ? (src[tier] as Record<string, unknown>)
        : alias && src[alias.legacy] && typeof src[alias.legacy] === 'object'
          ? (src[alias.legacy] as Record<string, unknown>)
          : null;
    if (!tierRaw) continue;
    for (const piece of GEAR_PIECE_ORDER) {
      out[tier][piece] = clampUpgradeLevel(tierRaw[piece]);
    }
  }
  return out;
}

function sanitizeEquippedGear(
  raw: unknown,
  pieceCounts: GearPieceCounts,
  level: number,
  legacySet: ArmorSetTier,
): EquippedGearMap {
  const out: EquippedGearMap = { ...DEFAULT_EQUIPPED_GEAR };
  if (raw && typeof raw === 'object') {
    const src = raw as Record<string, unknown>;
    for (const piece of GEAR_PIECE_ORDER) {
      const candidate = normalizeGearSlotTier(src[piece], 'none');
      if (candidate === 'none') {
        out[piece] = piece === 'sword' || piece === 'bow' || piece === 'orb' ? 'lv1' : 'none';
      } else if (
        (pieceCounts[candidate]?.[piece] ?? 0) > 0 &&
        level >= ARMOR_SET_DEFS[candidate].requiredLevel
      ) {
        out[piece] = candidate;
      }
    }
    return out;
  }

  if (legacySet !== 'lv1' && level >= ARMOR_SET_DEFS[legacySet].requiredLevel) {
    for (const piece of GEAR_PIECE_ORDER) {
      if ((pieceCounts[legacySet]?.[piece] ?? 0) > 0) {
        out[piece] = legacySet;
      }
    }
  }
  return out;
}

const VALID_MILESTONE_LEVELS = new Set(LEVEL_MILESTONE_REWARDS.map((r) => r.level));

function sanitizeClaimedLevelRewards(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  for (const val of raw) {
    const n = Math.round(Number(val));
    if (VALID_MILESTONE_LEVELS.has(n)) {
      seen.add(n);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function getDefaultLearnedSkillsForClass(characterClass: CharacterClass): string[] {
  if (characterClass === 'elf') return ['elf_bow_1'];
  if (characterClass === 'mage') return ['mage_orb_1'];
  return ['knight_ds_1'];
}

export function sanitizeCharacterClass(raw: unknown): CharacterClass {
  if (raw === 'elf') return 'elf';
  if (raw === 'mage') return 'mage';
  return 'knight';
}

export function sanitizeLearnedSkills(raw: unknown, characterClass: CharacterClass): string[] {
  const starter =
    characterClass === 'elf' ? 'elf_bow_1' : characterClass === 'mage' ? 'mage_orb_1' : 'knight_ds_1';
  const out = new Set<string>([starter]);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.length >= 1 && item.length <= 48 && out.size < 64) {
        out.add(item);
      }
    }
  }
  return Array.from(out);
}

function sanitizeSlotId(raw: unknown): CharacterSlotId | undefined {
  if (typeof raw !== 'string') return undefined;
  return (CHARACTER_SLOT_IDS as readonly string[]).includes(raw) ? (raw as CharacterSlotId) : undefined;
}

export function parsePlayerSaveDoc(
  userId: string,
  raw: Record<string, unknown>,
  fallbackName: string,
  allowGm = false,
): PlayerSaveData {
  const rawMapId =
    typeof raw.lastMapId === 'string' && MAP_ID_PATTERN.test(raw.lastMapId)
      ? raw.lastMapId.slice(0, MAP_LIMITS.maxIdLength)
      : ACTIVE_MAP_ID;
  const fallbackMap = getFallbackWorldMap(rawMapId);
  const maxCoord = Math.max(20, fallbackMap.playableRadius - 3);
  const rawHp = typeof raw.playerHp === 'number' ? raw.playerHp : Number(raw.playerHp);
  const parsedHp = Number.isFinite(rawHp) ? Math.min(500000, Math.max(0, Math.round(rawHp))) : 120;

  const characterClass = sanitizeCharacterClass(raw.characterClass);
  const slotId = sanitizeSlotId(raw.slotId);
  const learnedSkills = sanitizeLearnedSkills(raw.learnedSkills, characterClass);

  const level = Math.min(MAX_PLAYER_LEVEL, Math.max(1, Math.round(Number(raw.level) || 1)));
  const setCounts = sanitizeSetCounts(raw);
  const pieceCounts = sanitizePieceCounts(raw.pieceCounts, setCounts);
  const gearUpgradeLevels = sanitizeUpgradeLevels(raw.gearUpgradeLevels);
  const candidateSet = normalizeArmorSetTier(raw.equippedSet, 'lv1');
  const ownsCandidate =
    (setCounts[candidateSet] ?? 0) > 0 && level >= ARMOR_SET_DEFS[candidateSet].requiredLevel;
  const legacyEquippedSet = ownsCandidate ? candidateSet : 'lv1';
  const equippedGear = sanitizeEquippedGear(raw.equippedGear, pieceCounts, level, legacyEquippedSet);
  const equippedSet = getDominantArmorTier(equippedGear);
  const isTransformed = typeof raw.isTransformed === 'boolean' ? raw.isTransformed : false;
  const rawRemainingSec =
    typeof raw.transformRemainingSec === 'number' && Number.isFinite(raw.transformRemainingSec)
      ? Math.min(TRANSFORM_DURATION_SECONDS, Math.max(0, Math.round(raw.transformRemainingSec)))
      : isTransformed
        ? TRANSFORM_DURATION_SECONDS
        : 0;
  const activeTransform = isTransformed && rawRemainingSec > 0;

  const characterNameLocked = typeof raw.characterNameLocked === 'boolean' ? raw.characterNameLocked : false;
  const rawDisplayName = typeof raw.displayName === 'string' ? raw.displayName : '';
  const resolvedDisplayName =
    characterNameLocked && rawDisplayName.length >= 1 && rawDisplayName.length <= 48
      ? rawDisplayName
      : sanitizeSafeCharacterName(
          rawDisplayName || undefined,
          fallbackName || 'อัศวินแห่งเอเธอร์',
          48,
          { allowGm },
        );

  return {
    userId,
    ...(slotId ? { slotId } : {}),
    characterClass,
    displayName: resolvedDisplayName,
    level,
    exp: Math.min(10000000, Math.max(0, Math.round(Number(raw.exp) || 0))),
    monstersSlain: Math.min(10000000, Math.max(0, Math.round(Number(raw.monstersSlain) || 0))),
    bossesSlain: Math.min(10000000, Math.max(0, Math.round(Number(raw.bossesSlain) || 0))),
    manaHits: Math.min(10000000, Math.max(0, Math.round(Number(raw.manaHits) || 0))),
    highestDamage: Math.min(10000000, Math.max(0, Math.round(Number(raw.highestDamage) || 0))),
    gold: Math.min(10000000, Math.max(0, Math.round(typeof raw.gold === 'number' ? raw.gold : DEFAULT_INVENTORY.gold))),
    hpPotions: Math.min(999, Math.max(0, Math.round(typeof raw.hpPotions === 'number' ? raw.hpPotions : DEFAULT_INVENTORY.hpPotions))),
    expPotions: Math.min(999, Math.max(0, Math.round(typeof raw.expPotions === 'number' ? raw.expPotions : 0))),
    divineElixirs: Math.min(999, Math.max(0, Math.round(typeof raw.divineElixirs === 'number' ? raw.divineElixirs : DEFAULT_INVENTORY.divineElixirs))),
    warpScrolls: Math.min(999, Math.max(0, Math.round(typeof raw.warpScrolls === 'number' ? raw.warpScrolls : DEFAULT_INVENTORY.warpScrolls))),
    transformScrolls: Math.min(
      9999,
      Math.max(0, Math.round(typeof raw.transformScrolls === 'number' ? raw.transformScrolls : DEFAULT_INVENTORY.transformScrolls)),
    ),
    manaShards: Math.min(9999, Math.max(0, Math.round(typeof raw.manaShards === 'number' ? raw.manaShards : 0))),
    ancientKeys: Math.min(9999, Math.max(0, Math.round(typeof raw.ancientKeys === 'number' ? raw.ancientKeys : 0))),
    magicScrolls: Math.min(9999, Math.max(0, Math.round(typeof raw.magicScrolls === 'number' ? raw.magicScrolls : 0))),
    beastTrophies: Math.min(9999, Math.max(0, Math.round(typeof raw.beastTrophies === 'number' ? raw.beastTrophies : 0))),
    bossCores: Math.min(999, Math.max(0, Math.round(typeof raw.bossCores === 'number' ? raw.bossCores : 0))),
    crystalSeals: Math.min(9999999, Math.max(0, Math.round(typeof raw.crystalSeals === 'number' ? raw.crystalSeals : 0))),
    upgradeStonesNormal: Math.min(99999, Math.max(0, Math.round(typeof raw.upgradeStonesNormal === 'number' ? raw.upgradeStonesNormal : 0))),
    upgradeStonesHigh: Math.min(99999, Math.max(0, Math.round(typeof raw.upgradeStonesHigh === 'number' ? raw.upgradeStonesHigh : 0))),
    upgradeStonesSuper: Math.min(99999, Math.max(0, Math.round(typeof raw.upgradeStonesSuper === 'number' ? raw.upgradeStonesSuper : 0))),
    miningGloves: Math.min(999, Math.max(0, Math.round(typeof raw.miningGloves === 'number' ? raw.miningGloves : 0))),
    miningGloveDurability: Math.min(100, Math.max(0, Math.round(typeof raw.miningGloveDurability === 'number' ? raw.miningGloveDurability : 0))),
    setCounts,
    starterSets: setCounts.lv1,
    kings1Sets: setCounts.lv20,
    kings2Sets: setCounts.lv30,
    pieceCounts,
    gearUpgradeLevels,
    equippedSet,
    equippedGear,
    armorEquipped: typeof raw.armorEquipped === 'boolean' ? raw.armorEquipped : true,
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
    isTransformed: activeTransform,
    transformRemainingSec: activeTransform ? rawRemainingSec : 0,
    characterNameLocked,
    claimedLevelRewards: sanitizeClaimedLevelRewards(raw.claimedLevelRewards),
    learnedSkills,
    preferences: sanitizePlayerPreferences(raw.preferences, userId),
    lastMapId: fallbackMap.mapId,
    lastPosX: clampCoord(raw.lastPosX, fallbackMap.playerSpawn.x, -maxCoord, maxCoord),
    lastPosY: clampCoord(raw.lastPosY, 0, -120, 120),
    lastPosZ: clampCoord(raw.lastPosZ, fallbackMap.playerSpawn.z, -maxCoord, maxCoord),
    lastYaw: Number.isFinite(Number(raw.lastYaw))
      ? normalizeYaw(Number(raw.lastYaw))
      : round2(fallbackMap.playerSpawn.yaw),
    playerHp: parsedHp,
  };
}

export function computePlayerSaveDigest(snap: PlayerSaveData): string {
  const gearDigest = JSON.stringify(snap.equippedGear ?? {});
  const setsDigest = JSON.stringify(snap.setCounts ?? {});
  const piecesDigest = JSON.stringify(snap.pieceCounts ?? {});
  const upgradesDigest = JSON.stringify(snap.gearUpgradeLevels ?? {});
  const prefsDigest = JSON.stringify(snap.preferences ?? {});
  const rewardsDigest = JSON.stringify(snap.claimedLevelRewards ?? []);
  const skillsDigest = JSON.stringify(snap.learnedSkills ?? []);
  return `${snap.slotId ?? ''}|${snap.characterClass}|${snap.displayName}|${snap.characterNameLocked ? 1 : 0}|${snap.level}|${snap.exp}|${snap.monstersSlain}|${snap.bossesSlain}|${snap.manaHits}|${snap.highestDamage}|${snap.gold}|${snap.hpPotions}|${snap.expPotions}|${snap.divineElixirs}|${snap.warpScrolls}|${snap.transformScrolls ?? 0}|${snap.transformRemainingSec ?? 0}|${rewardsDigest}|${skillsDigest}|${snap.manaShards}|${snap.ancientKeys}|${snap.magicScrolls}|${snap.beastTrophies}|${snap.bossCores}|${snap.crystalSeals}|${snap.upgradeStonesNormal}|${snap.upgradeStonesHigh}|${snap.upgradeStonesSuper}|${snap.miningGloves}|${snap.miningGloveDurability}|${setsDigest}|${snap.equippedSet}|${snap.armorEquipped}|${snap.weaponMode}|${snap.isTransformed ? 1 : 0}|${prefsDigest}|${gearDigest}|${piecesDigest}|${upgradesDigest}|${snap.lastMapId}|${snap.lastPosX}|${snap.lastPosY ?? 0}|${snap.lastPosZ}|${snap.lastYaw}|${snap.playerHp}`;
}

const LOCAL_SAVE_PREFIX = 'aetherknight_player_save_v1_';
const GUEST_UID_KEY = 'aetherknight_guest_uid_v1';
const GUEST_NAME_KEY = 'aetherknight_guest_name_v1';

export function getOrCreateGuestProfile(): { uid: string; displayName: string } {
  let uid = 'knight_local';
  let displayName = 'อัศวินแห่งเอเธอร์';
  try {
    const existingUid = window.localStorage.getItem(GUEST_UID_KEY);
    if (existingUid && MAP_ID_PATTERN.test(existingUid)) {
      uid = existingUid;
    } else {
      uid = `knight_${Math.random().toString(36).slice(2, 8)}`;
      window.localStorage.setItem(GUEST_UID_KEY, uid);
    }
    const existingName = window.localStorage.getItem(GUEST_NAME_KEY);
    if (existingName && existingName.trim()) {
      displayName = existingName.trim().slice(0, 48);
    } else {
      displayName = `Knight-${uid.slice(-4).toUpperCase()}`;
      window.localStorage.setItem(GUEST_NAME_KEY, displayName);
    }
  } catch {
    // Fallback for restricted storage environments
  }
  return { uid, displayName };
}

export function buildInitialGuestSave(
  uid: string,
  preferredDisplayName?: string,
  characterClass: CharacterClass = 'knight',
  slotId?: CharacterSlotId,
): PlayerSaveData {
  const fallbackName = (preferredDisplayName?.trim() || 'Knight').slice(0, 48);
  const starterMap = getFallbackWorldMap(ACTIVE_MAP_ID);
  return {
    userId: uid,
    ...(slotId ? { slotId } : {}),
    characterClass,
    displayName: fallbackName,
    level: 1,
    exp: 0,
    monstersSlain: 0,
    bossesSlain: 0,
    manaHits: 0,
    highestDamage: 0,
    gold: DEFAULT_INVENTORY.gold,
    hpPotions: DEFAULT_INVENTORY.hpPotions,
    expPotions: 0,
    divineElixirs: DEFAULT_INVENTORY.divineElixirs,
    warpScrolls: DEFAULT_INVENTORY.warpScrolls,
    transformScrolls: DEFAULT_INVENTORY.transformScrolls,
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
    setCounts: { ...DEFAULT_INVENTORY.setCounts },
    starterSets: DEFAULT_INVENTORY.setCounts.lv1,
    kings1Sets: 0,
    kings2Sets: 0,
    pieceCounts: createInitialPieceCounts(1),
    gearUpgradeLevels: createInitialUpgradeLevels(),
    equippedSet: 'lv1',
    equippedGear: { ...DEFAULT_EQUIPPED_GEAR },
    armorEquipped: true,
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
    isTransformed: false,
    transformRemainingSec: 0,
    characterNameLocked: false,
    claimedLevelRewards: [],
    learnedSkills: getDefaultLearnedSkillsForClass(characterClass),
    preferences: sanitizePlayerPreferences(null, uid),
    lastMapId: starterMap.mapId,
    lastPosX: starterMap.playerSpawn.x,
    lastPosY: 0,
    lastPosZ: starterMap.playerSpawn.z,
    lastYaw: normalizeYaw(starterMap.playerSpawn.yaw),
    playerHp: 120,
  };
}

export function getLocalPlayerSaveById(
  uid: string,
  preferredDisplayName?: string,
  allowGm = false,
): PlayerSaveData {
  const fallbackName = (preferredDisplayName?.trim() || 'Knight').slice(0, 48);
  try {
    const raw = window.localStorage.getItem(`${LOCAL_SAVE_PREFIX}${uid}`);
    if (raw) {
      return parsePlayerSaveDoc(uid, JSON.parse(raw) as Record<string, unknown>, fallbackName, allowGm);
    }
  } catch {
    // Ignore malformed local save
  }
  return buildInitialGuestSave(uid, fallbackName);
}

export function saveLocalPlayerProgress(save: PlayerSaveData): PlayerSaveData {
  const allowGm = isSuperGmEmail(auth.currentUser?.email);
  const normalized = parsePlayerSaveDoc(
    save.userId,
    save as unknown as Record<string, unknown>,
    save.displayName || 'Knight',
    allowGm,
  );
  writeLocalPlayerSave(normalized);
  return normalized;
}

export function buildInitialPlayerSave(user: User, preferredDisplayName?: string): PlayerSaveData {
  const uid = user.uid;
  const allowGm = isSuperGmEmail(user.email);
  const fallbackName = sanitizeDisplayName(preferredDisplayName?.trim() || user.displayName, user.email, allowGm);
  return buildInitialGuestSave(uid, fallbackName);
}

export function writeLocalPlayerSave(save: PlayerSaveData): void {
  try {
    window.localStorage.setItem(`${LOCAL_SAVE_PREFIX}${save.userId}`, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalOrInitialPlayerSave(user: User, preferredDisplayName?: string): PlayerSaveData {
  const uid = user.uid;
  const allowGm = isSuperGmEmail(user.email);
  const fallbackName = sanitizeDisplayName(preferredDisplayName?.trim() || user.displayName, user.email, allowGm);
  return getLocalPlayerSaveById(uid, fallbackName, allowGm);
}

const inFlightInitialSaves = new Map<string, Promise<PlayerSaveData>>();

export async function ensureInitialPlayerSave(user: User, preferredDisplayName?: string): Promise<PlayerSaveData> {
  const uid = user.uid;
  if (!MAP_ID_PATTERN.test(uid)) {
    throw new Error('รหัสผู้ใช้ไม่ถูกต้อง');
  }
  const existingPromise = inFlightInitialSaves.get(uid);
  if (existingPromise && !preferredDisplayName) {
    return existingPromise;
  }

  const run = (async (): Promise<PlayerSaveData> => {
    const savePath = `playerSaves/${uid}`;
    const allowGm = isSuperGmEmail(user.email);
    const pendingName = preferredDisplayName?.trim() || getPendingRegistrationName(false, user.email);
    const fallbackName = sanitizeDisplayName(pendingName || user.displayName, user.email, allowGm);
    const starterMap = getFallbackWorldMap(ACTIVE_MAP_ID);

    const useRtdb = USE_REALTIME_DATABASE && Boolean(rtdb);
    let existingExists = false;
    let rawData: Record<string, unknown> | null = null;

    try {
      if (useRtdb) {
        const snap = await rtdbGet(rtdbRef(rtdb!, savePath));
        existingExists = snap.exists();
        rawData = existingExists ? (snap.val() as Record<string, unknown>) : null;
      } else {
        const snap = await getDocFromServer(doc(db, 'playerSaves', uid));
        existingExists = snap.exists();
        rawData = existingExists ? (snap.data() as Record<string, unknown>) : null;
      }
    } catch {
      const localFallback = getLocalPlayerSaveById(uid, fallbackName, allowGm);
      writeLocalPlayerSave(localFallback);
      clearPendingRegistrationName(user.email);
      return localFallback;
    }

    if (existingExists && rawData) {
      const parsed = parsePlayerSaveDoc(uid, rawData, fallbackName, allowGm);
      // Upgrade legacy documents missing exact position/HP/inventory/equipment fields or new registration name
      const missingFields =
        typeof rawData.lastPosX !== 'number' ||
        typeof rawData.lastPosY !== 'number' ||
        typeof rawData.lastPosZ !== 'number' ||
        typeof rawData.playerHp !== 'number' ||
        typeof rawData.gold !== 'number' ||
        typeof rawData.hpPotions !== 'number' ||
        typeof rawData.expPotions !== 'number' ||
        typeof rawData.warpScrolls !== 'number' ||
        typeof rawData.transformScrolls !== 'number' ||
        typeof rawData.ancientKeys !== 'number' ||
        typeof rawData.magicScrolls !== 'number' ||
        typeof rawData.bossCores !== 'number' ||
        typeof rawData.crystalSeals !== 'number' ||
        typeof rawData.upgradeStonesNormal !== 'number' ||
        typeof rawData.upgradeStonesHigh !== 'number' ||
        typeof rawData.upgradeStonesSuper !== 'number' ||
        typeof rawData.miningGloves !== 'number' ||
        typeof rawData.miningGloveDurability !== 'number' ||
        typeof rawData.setCounts !== 'object' ||
        rawData.setCounts === null ||
        typeof rawData.pieceCounts !== 'object' ||
        rawData.pieceCounts === null ||
        typeof rawData.gearUpgradeLevels !== 'object' ||
        rawData.gearUpgradeLevels === null ||
        typeof rawData.equippedSet !== 'string' ||
        typeof rawData.equippedGear !== 'object' ||
        rawData.equippedGear === null ||
        typeof rawData.armorEquipped !== 'boolean' ||
        typeof rawData.weaponMode !== 'string' ||
        typeof rawData.isTransformed !== 'boolean' ||
        typeof rawData.transformRemainingSec !== 'number' ||
        typeof rawData.characterNameLocked !== 'boolean' ||
        !Array.isArray(rawData.claimedLevelRewards) ||
        typeof rawData.preferences !== 'object' ||
        rawData.preferences === null;
      if (missingFields || (pendingName && !parsed.characterNameLocked && parsed.displayName !== fallbackName)) {
        const upgraded: PlayerSaveData = {
          ...parsed,
          displayName: pendingName && !parsed.characterNameLocked ? fallbackName : parsed.displayName,
          isTransformed: Boolean(parsed.isTransformed),
          transformRemainingSec: parsed.transformRemainingSec ?? 0,
          characterNameLocked: Boolean(parsed.characterNameLocked || pendingName),
          claimedLevelRewards: parsed.claimedLevelRewards ?? [],
          preferences: sanitizePlayerPreferences(parsed.preferences, uid),
        };
        try {
          if (useRtdb) {
            await rtdbSet(rtdbRef(rtdb!, savePath), {
              ...upgraded,
              updatedAt: rtdbServerTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'playerSaves', uid), {
              ...upgraded,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Ignore cloud sync failure
        }
        writeLocalPlayerSave(upgraded);
        clearPendingRegistrationName(user.email);
        return upgraded;
      }
      writeLocalPlayerSave(parsed);
      clearPendingRegistrationName(user.email);
      return parsed;
    }

    const initial: PlayerSaveData = {
      userId: uid,
      characterClass: 'knight',
      displayName: fallbackName,
      level: 1,
      exp: 0,
      monstersSlain: 0,
      bossesSlain: 0,
      manaHits: 0,
      highestDamage: 0,
      gold: DEFAULT_INVENTORY.gold,
      hpPotions: DEFAULT_INVENTORY.hpPotions,
      expPotions: 0,
      divineElixirs: DEFAULT_INVENTORY.divineElixirs,
      warpScrolls: DEFAULT_INVENTORY.warpScrolls,
      transformScrolls: DEFAULT_INVENTORY.transformScrolls,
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
      setCounts: { ...DEFAULT_INVENTORY.setCounts },
      starterSets: DEFAULT_INVENTORY.setCounts.lv1,
      kings1Sets: 0,
      kings2Sets: 0,
      pieceCounts: createInitialPieceCounts(1),
      gearUpgradeLevels: createInitialUpgradeLevels(),
      equippedSet: 'lv1',
      equippedGear: { ...DEFAULT_EQUIPPED_GEAR },
      armorEquipped: true,
      weaponMode: 'sword',
      isTransformed: false,
      transformRemainingSec: 0,
      characterNameLocked: Boolean(pendingName),
      claimedLevelRewards: [],
      learnedSkills: getDefaultLearnedSkillsForClass('knight'),
      preferences: sanitizePlayerPreferences(null, uid),
      lastMapId: starterMap.mapId,
      lastPosX: starterMap.playerSpawn.x,
      lastPosY: 0,
      lastPosZ: starterMap.playerSpawn.z,
      lastYaw: normalizeYaw(starterMap.playerSpawn.yaw),
      playerHp: 120,
    };
    try {
      if (useRtdb) {
        await rtdbSet(rtdbRef(rtdb!, savePath), {
          ...initial,
          updatedAt: rtdbServerTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'playerSaves', uid), {
          ...initial,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore cloud sync failure
    }
    writeLocalPlayerSave(initial);
    clearPendingRegistrationName(user.email);
    return initial;
  })();

  inFlightInitialSaves.set(uid, run);
  try {
    return await run;
  } finally {
    if (inFlightInitialSaves.get(uid) === run) {
      inFlightInitialSaves.delete(uid);
    }
  }
}

export function subscribeToRtdbConnection(
  onStatusChange: (connected: boolean) => void,
): Unsubscribe {
  if (!USE_REALTIME_DATABASE || !rtdb) {
    onStatusChange(false);
    return () => {};
  }
  return rtdbOnValue(
    rtdbRef(rtdb, '.info/connected'),
    (snap) => {
      onStatusChange(Boolean(snap.val()));
    },
    () => {
      onStatusChange(false);
    },
  );
}

export function subscribeToPlayerSave(
  user: User,
  onSaveUpdate: (save: PlayerSaveData) => void,
): Unsubscribe {
  const uid = user.uid;
  const savePath = `playerSaves/${uid}`;
  const allowGm = isSuperGmEmail(user.email);
  const fallbackName = sanitizeDisplayName(user.displayName, user.email, allowGm);

  if (USE_REALTIME_DATABASE && rtdb) {
    return rtdbOnValue(
      rtdbRef(rtdb, savePath),
      (snap) => {
        if (snap.exists()) {
          const latestName = sanitizeDisplayName(auth.currentUser?.displayName || fallbackName, user.email, allowGm);
          const parsed = parsePlayerSaveDoc(uid, snap.val() as Record<string, unknown>, latestName, allowGm);
          writeLocalPlayerSave(parsed);
          onSaveUpdate(parsed);
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('permission')) return;
        handleFirestoreError(error, OperationType.GET, savePath);
      },
    );
  }

  return onSnapshot(
    doc(db, 'playerSaves', uid),
    (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
        return;
      }
      if (snap.exists()) {
        const latestName = sanitizeDisplayName(auth.currentUser?.displayName || fallbackName, user.email, allowGm);
        const parsed = parsePlayerSaveDoc(uid, snap.data() as Record<string, unknown>, latestName, allowGm);
        onSaveUpdate(parsed);
      }
    },
    (error) => {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('permission')) return;
      handleFirestoreError(error, OperationType.GET, savePath);
    },
  );
}

export async function loadPlayerSave(userId: string): Promise<PlayerSaveData | null> {
  const user = auth.currentUser;
  if (!user || user.uid !== userId || !MAP_ID_PATTERN.test(userId)) {
    return null;
  }

  const savePath = `playerSaves/${userId}`;
  const allowGm = isSuperGmEmail(user.email);
  const fallbackName = sanitizeDisplayName(user.displayName, user.email, allowGm);
  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      const snap = await rtdbGet(rtdbRef(rtdb, savePath));
      if (!snap.exists()) return null;
      return parsePlayerSaveDoc(userId, snap.val() as Record<string, unknown>, fallbackName, allowGm);
    }
    const snap = await getDocFromServer(doc(db, 'playerSaves', userId));
    if (!snap.exists()) return null;
    return parsePlayerSaveDoc(userId, snap.data() as Record<string, unknown>, fallbackName, allowGm);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, savePath);
  }
}

export async function savePlayerProgress(save: PlayerSaveData): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== save.userId || !MAP_ID_PATTERN.test(save.userId)) {
    return;
  }

  const savePath = `playerSaves/${save.userId}`;
  const cleanLastMapId = MAP_ID_PATTERN.test(save.lastMapId)
    ? save.lastMapId.slice(0, MAP_LIMITS.maxIdLength)
    : ACTIVE_MAP_ID;
  const targetMap = getFallbackWorldMap(cleanLastMapId);
  const maxCoord = Math.max(20, targetMap.playableRadius - 2);
  const allowGm = isSuperGmEmail(user.email);
  const characterNameLocked = Boolean(save.characterNameLocked);
  const cleanName =
    characterNameLocked &&
    typeof save.displayName === 'string' &&
    save.displayName.length >= 1 &&
    save.displayName.length <= 48
      ? save.displayName
      : sanitizeDisplayName(save.displayName || user.displayName, user.email, allowGm);

  const level = clampInt(save.level, 1, 1, MAX_PLAYER_LEVEL);
  const setCounts = sanitizeSetCounts(save as unknown as Record<string, unknown>);
  const pieceCounts = sanitizePieceCounts(save.pieceCounts, setCounts);
  const gearUpgradeLevels = sanitizeUpgradeLevels(save.gearUpgradeLevels);
  const candidateSet = normalizeArmorSetTier(save.equippedSet, 'lv1');
  const legacySet =
    (setCounts[candidateSet] ?? 0) > 0 && level >= ARMOR_SET_DEFS[candidateSet].requiredLevel
      ? candidateSet
      : 'lv1';
  const equippedGear = sanitizeEquippedGear(save.equippedGear, pieceCounts, level, legacySet);
  const equippedSet = getDominantArmorTier(equippedGear);
  const preferences = sanitizePlayerPreferences(save.preferences, user.uid);
  const warpScrolls = clampInt(save.warpScrolls, DEFAULT_INVENTORY.warpScrolls, 0, 999);
  const transformScrolls = clampInt(save.transformScrolls, DEFAULT_INVENTORY.transformScrolls, 0, 9999);
  const transformRemainingSec = save.isTransformed
    ? clampInt(save.transformRemainingSec, 0, 0, TRANSFORM_DURATION_SECONDS)
    : 0;
  const activeTransform = Boolean(save.isTransformed && transformRemainingSec > 0);
  const claimedLevelRewards = sanitizeClaimedLevelRewards(save.claimedLevelRewards);
  const characterClass = sanitizeCharacterClass(save.characterClass);
  const learnedSkills = sanitizeLearnedSkills(save.learnedSkills, characterClass);

  const payload = {
    userId: user.uid,
    ...(save.slotId ? { slotId: save.slotId } : {}),
    characterClass,
    displayName: cleanName,
    level,
    exp: clampInt(save.exp, 0, 0, 10000000),
    monstersSlain: clampInt(save.monstersSlain, 0, 0, 10000000),
    bossesSlain: clampInt(save.bossesSlain, 0, 0, 10000000),
    manaHits: clampInt(save.manaHits, 0, 0, 10000000),
    highestDamage: clampInt(save.highestDamage, 0, 0, 10000000),
    gold: clampInt(save.gold, 0, 0, 10000000),
    hpPotions: clampInt(save.hpPotions, 0, 0, 999),
    expPotions: clampInt(save.expPotions, 0, 0, 999),
    divineElixirs: clampInt(save.divineElixirs, 0, 0, 999),
    warpScrolls,
    transformScrolls,
    manaShards: clampInt(save.manaShards, 0, 0, 9999),
    ancientKeys: clampInt(save.ancientKeys, 0, 0, 9999),
    magicScrolls: clampInt(save.magicScrolls, 0, 0, 9999),
    beastTrophies: clampInt(save.beastTrophies, 0, 0, 9999),
    bossCores: clampInt(save.bossCores, 0, 0, 999),
    crystalSeals: clampInt(save.crystalSeals, 0, 0, 9999999),
    upgradeStonesNormal: clampInt(save.upgradeStonesNormal, 0, 0, 99999),
    upgradeStonesHigh: clampInt(save.upgradeStonesHigh, 0, 0, 99999),
    upgradeStonesSuper: clampInt(save.upgradeStonesSuper, 0, 0, 99999),
    miningGloves: clampInt(save.miningGloves, 0, 0, 999),
    miningGloveDurability: clampInt(save.miningGloveDurability, 0, 0, 100),
    setCounts,
    starterSets: setCounts.lv1,
    kings1Sets: setCounts.lv20,
    kings2Sets: setCounts.lv30,
    pieceCounts,
    gearUpgradeLevels,
    equippedSet,
    equippedGear,
    armorEquipped: Boolean(save.armorEquipped ?? true),
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
    isTransformed: activeTransform,
    transformRemainingSec,
    characterNameLocked,
    claimedLevelRewards,
    learnedSkills,
    preferences,
    lastMapId: targetMap.mapId,
    lastPosX: clampCoord(save.lastPosX, targetMap.playerSpawn.x, -maxCoord, maxCoord),
    lastPosY: clampCoord(save.lastPosY, 0, -120, 120),
    lastPosZ: clampCoord(save.lastPosZ, targetMap.playerSpawn.z, -maxCoord, maxCoord),
    lastYaw: normalizeYaw(save.lastYaw),
    playerHp: clampInt(save.playerHp, 120, 0, 500000),
    updatedAt: USE_REALTIME_DATABASE ? rtdbServerTimestamp() : serverTimestamp(),
  };

  writeLocalPlayerSave({
    ...save,
    userId: user.uid,
    characterClass,
    displayName: cleanName,
    level,
    warpScrolls,
    transformScrolls,
    setCounts,
    starterSets: setCounts.lv1,
    kings1Sets: setCounts.lv20,
    kings2Sets: setCounts.lv30,
    pieceCounts,
    gearUpgradeLevels,
    equippedGear,
    equippedSet,
    isTransformed: payload.isTransformed,
    transformRemainingSec,
    characterNameLocked,
    claimedLevelRewards,
    learnedSkills,
    preferences,
    lastMapId: targetMap.mapId,
    lastPosX: payload.lastPosX,
    lastPosY: payload.lastPosY,
    lastPosZ: payload.lastPosZ,
    lastYaw: payload.lastYaw,
    playerHp: payload.playerHp,
  });

  if (save.slotId && (CHARACTER_SLOT_IDS as readonly string[]).includes(save.slotId)) {
    await saveCharacterSlot(user, save.slotId, save);
    return;
  }

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      await rtdbSet(rtdbRef(rtdb, savePath), payload);
    } else {
      await setDoc(doc(db, 'playerSaves', user.uid), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, savePath);
  }
}

export type CharacterSlotsMap = Partial<Record<CharacterSlotId, PlayerSaveData>>;

function getSlotLocalStorageKey(uid: string, slotId: CharacterSlotId): string {
  return `${LOCAL_SAVE_PREFIX}${uid}_slot_${slotId}`;
}

export function writeLocalCharacterSlot(uid: string, slotId: CharacterSlotId, save: PlayerSaveData): void {
  try {
    window.localStorage.setItem(
      getSlotLocalStorageKey(uid, slotId),
      JSON.stringify({ ...save, userId: uid, slotId }),
    );
  } catch {
    // Ignore quota errors
  }
}

export function readLocalCharacterSlots(uid: string, allowGm = false): CharacterSlotsMap {
  const out: CharacterSlotsMap = {};
  for (const slotId of CHARACTER_SLOT_IDS) {
    try {
      const raw = window.localStorage.getItem(getSlotLocalStorageKey(uid, slotId));
      if (!raw) continue;
      const parsed = parsePlayerSaveDoc(uid, JSON.parse(raw) as Record<string, unknown>, 'Knight', allowGm);
      out[slotId] = { ...parsed, slotId };
    } catch {
      // Ignore malformed entry
    }
  }
  return out;
}

function removeLocalCharacterSlot(uid: string, slotId: CharacterSlotId): void {
  try {
    window.localStorage.removeItem(getSlotLocalStorageKey(uid, slotId));
  } catch {
    // Ignore storage error
  }
}

function withFirestoreTimeout<T>(promise: Promise<T>, ms = 2800): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error('unavailable: firestore operation timed out'));
    }, ms);
    promise.then(
      (val) => {
        globalThis.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function ensureUserAccountDoc(
  user: User,
  activeSlotId?: CharacterSlotId,
  throwOnError = false,
): Promise<void> {
  const uid = user.uid;
  if (!MAP_ID_PATTERN.test(uid)) return;
  const userPath = `users/${uid}`;
  const cleanName = sanitizeDisplayName(user.displayName, user.email, isSuperGmEmail(user.email));
  const email = (user.email ?? '').slice(0, 320);

  if (USE_REALTIME_DATABASE && rtdb) {
    try {
      const snap = await withFirestoreTimeout(rtdbGet(rtdbRef(rtdb, userPath)), 6000);
      if (!snap.exists()) {
        await withFirestoreTimeout(
          rtdbSet(rtdbRef(rtdb, userPath), {
            uid,
            email,
            displayName: cleanName,
            ...(activeSlotId ? { activeSlotId } : {}),
            createdAt: rtdbServerTimestamp(),
            updatedAt: rtdbServerTimestamp(),
          }),
          6000,
        );
      } else if (activeSlotId) {
        const cur = snap.val() as Record<string, unknown>;
        await withFirestoreTimeout(
          rtdbSet(rtdbRef(rtdb, userPath), {
            ...cur,
            uid,
            email,
            displayName: cleanName,
            activeSlotId,
            updatedAt: rtdbServerTimestamp(),
          }),
          6000,
        );
      }
    } catch (err) {
      if (isFirebasePermissionError(err)) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }
      if (throwOnError) throw err;
    }
    return;
  }

  try {
    const userDocRef = doc(db, 'users', uid);
    const snap = await withFirestoreTimeout(getDocFromServer(userDocRef), 6000);
    if (!snap.exists()) {
      await withFirestoreTimeout(
        setDoc(userDocRef, {
          uid,
          email,
          displayName: cleanName,
          ...(activeSlotId ? { activeSlotId } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        6000,
      );
    } else if (activeSlotId || !snap.data()?.uid || !snap.data()?.createdAt) {
      const existingData = snap.data() as Record<string, unknown>;
      await withFirestoreTimeout(
        updateDoc(userDocRef, {
          ...(!existingData.uid ? { uid } : {}),
          ...(!existingData.createdAt ? { createdAt: serverTimestamp() } : {}),
          email,
          displayName: cleanName,
          ...(activeSlotId ? { activeSlotId } : {}),
          updatedAt: serverTimestamp(),
        }),
        6000,
      );
    }
  } catch (err) {
    if (isFirebasePermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
    if (throwOnError) throw err;
  }
}

function buildMutableCharacterFields(user: User, save: PlayerSaveData): Record<string, unknown> {
  const cleanLastMapId = MAP_ID_PATTERN.test(save.lastMapId)
    ? save.lastMapId.slice(0, MAP_LIMITS.maxIdLength)
    : ACTIVE_MAP_ID;
  const targetMap = getFallbackWorldMap(cleanLastMapId);
  const maxCoord = Math.max(20, targetMap.playableRadius - 2);
  const allowGm = isSuperGmEmail(user.email);
  const characterNameLocked = Boolean(save.characterNameLocked);
  const cleanName =
    characterNameLocked &&
    typeof save.displayName === 'string' &&
    save.displayName.length >= 1 &&
    save.displayName.length <= 48
      ? save.displayName
      : sanitizeDisplayName(save.displayName || user.displayName, user.email, allowGm);
  const characterClass = sanitizeCharacterClass(save.characterClass);
  const level = clampInt(save.level, 1, 1, MAX_PLAYER_LEVEL);
  const setCounts = sanitizeSetCounts(save as unknown as Record<string, unknown>);
  const pieceCounts = sanitizePieceCounts(save.pieceCounts, setCounts);
  const gearUpgradeLevels = sanitizeUpgradeLevels(save.gearUpgradeLevels);
  const candidateSet = normalizeArmorSetTier(save.equippedSet, 'lv1');
  const legacySet =
    (setCounts[candidateSet] ?? 0) > 0 && level >= ARMOR_SET_DEFS[candidateSet].requiredLevel
      ? candidateSet
      : 'lv1';
  const equippedGear = sanitizeEquippedGear(save.equippedGear, pieceCounts, level, legacySet);
  const equippedSet = getDominantArmorTier(equippedGear);
  const preferences = sanitizePlayerPreferences(save.preferences, user.uid);
  const warpScrolls = clampInt(save.warpScrolls, DEFAULT_INVENTORY.warpScrolls, 0, 999);
  const transformScrolls = clampInt(save.transformScrolls, DEFAULT_INVENTORY.transformScrolls, 0, 9999);
  const transformRemainingSec = save.isTransformed
    ? clampInt(save.transformRemainingSec, 0, 0, TRANSFORM_DURATION_SECONDS)
    : 0;
  const activeTransform = Boolean(save.isTransformed && transformRemainingSec > 0);
  const claimedLevelRewards = sanitizeClaimedLevelRewards(save.claimedLevelRewards);
  const learnedSkills = sanitizeLearnedSkills(save.learnedSkills, characterClass);

  return {
    displayName: cleanName,
    level,
    exp: clampInt(save.exp, 0, 0, 10000000),
    monstersSlain: clampInt(save.monstersSlain, 0, 0, 10000000),
    bossesSlain: clampInt(save.bossesSlain, 0, 0, 10000000),
    manaHits: clampInt(save.manaHits, 0, 0, 10000000),
    highestDamage: clampInt(save.highestDamage, 0, 0, 10000000),
    gold: clampInt(save.gold, 0, 0, 10000000),
    hpPotions: clampInt(save.hpPotions, 0, 0, 999),
    expPotions: clampInt(save.expPotions, 0, 0, 999),
    divineElixirs: clampInt(save.divineElixirs, 0, 0, 999),
    warpScrolls,
    transformScrolls,
    manaShards: clampInt(save.manaShards, 0, 0, 9999),
    ancientKeys: clampInt(save.ancientKeys, 0, 0, 9999),
    magicScrolls: clampInt(save.magicScrolls, 0, 0, 9999),
    beastTrophies: clampInt(save.beastTrophies, 0, 0, 9999),
    bossCores: clampInt(save.bossCores, 0, 0, 999),
    crystalSeals: clampInt(save.crystalSeals, 0, 0, 9999999),
    upgradeStonesNormal: clampInt(save.upgradeStonesNormal, 0, 0, 99999),
    upgradeStonesHigh: clampInt(save.upgradeStonesHigh, 0, 0, 99999),
    upgradeStonesSuper: clampInt(save.upgradeStonesSuper, 0, 0, 99999),
    miningGloves: clampInt(save.miningGloves, 0, 0, 999),
    miningGloveDurability: clampInt(save.miningGloveDurability, 0, 0, 100),
    setCounts,
    starterSets: setCounts.lv1,
    kings1Sets: setCounts.lv20,
    kings2Sets: setCounts.lv30,
    pieceCounts,
    gearUpgradeLevels,
    equippedSet,
    equippedGear,
    armorEquipped: Boolean(save.armorEquipped ?? true),
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
    isTransformed: activeTransform,
    transformRemainingSec,
    characterNameLocked,
    claimedLevelRewards,
    learnedSkills,
    preferences,
    lastMapId: targetMap.mapId,
    lastPosX: clampCoord(save.lastPosX, targetMap.playerSpawn.x, -maxCoord, maxCoord),
    lastPosY: clampCoord(save.lastPosY, 0, -120, 120),
    lastPosZ: clampCoord(save.lastPosZ, targetMap.playerSpawn.z, -maxCoord, maxCoord),
    lastYaw: normalizeYaw(save.lastYaw),
    playerHp: clampInt(save.playerHp, 120, 0, 500000),
    updatedAt: USE_REALTIME_DATABASE ? rtdbServerTimestamp() : serverTimestamp(),
  };
}

export async function loadCharacterSlots(user: User): Promise<CharacterSlotsMap> {
  const uid = user.uid;
  if (!MAP_ID_PATTERN.test(uid)) {
    throw new Error('รหัสผู้ใช้ไม่ถูกต้อง');
  }
  const allowGm = isSuperGmEmail(user.email);
  const fallbackName = sanitizeDisplayName(user.displayName, user.email, allowGm);
  const slots: CharacterSlotsMap = {};

  try {
    await ensureUserAccountDoc(user);
    const slotsQuery = query(
      collection(db, 'users', uid, 'characters'),
      where('userId', '==', uid),
      limit(4),
    );
    const snap = await withFirestoreTimeout(
      getDocsFromServer(slotsQuery),
      8000,
    );
    snap.forEach((docSnap) => {
      const slotId = sanitizeSlotId(docSnap.id);
      if (!slotId) return;
      const parsed = parsePlayerSaveDoc(
        uid,
        { ...(docSnap.data() as Record<string, unknown>), slotId },
        fallbackName,
        allowGm,
      );
      slots[slotId] = parsed;
      writeLocalCharacterSlot(uid, slotId, parsed);
    });

    if (Object.keys(slots).length === 0) {
      try {
        const legacySnap = await withFirestoreTimeout(
          getDocFromServer(doc(db, 'playerSaves', uid)),
          6000,
        );
        if (legacySnap.exists()) {
          const parsedLegacy = parsePlayerSaveDoc(
            uid,
            { ...(legacySnap.data() as Record<string, unknown>), slotId: 'slot_1', characterClass: 'knight' },
            fallbackName,
            allowGm,
          );
          const mutable = buildMutableCharacterFields(user, parsedLegacy);
          await ensureUserAccountDoc(user, 'slot_1');
          await withFirestoreTimeout(
            setDoc(doc(db, 'users', uid, 'characters', 'slot_1'), {
              userId: uid,
              slotId: 'slot_1',
              characterClass: 'knight',
              ...mutable,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            6000,
          );
          slots.slot_1 = parsedLegacy;
          writeLocalCharacterSlot(uid, 'slot_1', parsedLegacy);
        }
      } catch (legacyErr) {
        if (isFirebasePermissionError(legacyErr)) {
          console.warn('Legacy migration permission notice:', legacyErr);
        }
      }
    }
  } catch (err) {
    if (isFirebasePermissionError(err)) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/characters`);
    }
    console.warn('loadCharacterSlots offline/timeout fallback:', err);
    const localSlots = readLocalCharacterSlots(uid, allowGm);
    if (Object.keys(localSlots).length > 0) {
      return localSlots;
    }
  }

  if (Object.keys(slots).length === 0) {
    const localFallback = readLocalCharacterSlots(uid, allowGm);
    if (Object.keys(localFallback).length > 0) {
      return localFallback;
    }
  }

  return slots;
}

function normalizeCharacterNameForKey(rawName: string): string {
  return rawName.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function encodeCharacterNameKey(rawName: string): string {
  const normalized = normalizeCharacterNameForKey(rawName);
  const bytes = new TextEncoder().encode(normalized);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `n_${hex}`;
}

export async function isCharacterNameAvailable(
  rawDisplayName: string,
  allowGm = false,
): Promise<{ available: boolean; reason?: string }> {
  const check = validateCharacterName(rawDisplayName, { minLength: 2, maxLength: 24, allowGm });
  if (!check.ok) {
    return { available: false, reason: check.reason };
  }
  const nameKey = encodeCharacterNameKey(check.cleanName);
  const namePath = `characterNames/${nameKey}`;
  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      const snap = await withFirestoreTimeout(rtdbGet(rtdbRef(rtdb, namePath)), 6000);
      if (snap.exists()) {
        return { available: false, reason: `ชื่อตัวละคร "${check.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น` };
      }
      return { available: true };
    }
    const snap = await withFirestoreTimeout(getDocFromServer(doc(db, 'characterNames', nameKey)), 8000);
    if (snap.exists()) {
      return { available: false, reason: `ชื่อตัวละคร "${check.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น` };
    }
    return { available: true };
  } catch (err) {
    if (isFirebasePermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, namePath);
    }
    throw err;
  }
}

export async function createCharacterSlot(
  user: User,
  slotId: CharacterSlotId,
  rawDisplayName: string,
  characterClass: CharacterClass,
): Promise<PlayerSaveData> {
  const activeUser = auth.currentUser && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const uid = activeUser.uid;
  if (!MAP_ID_PATTERN.test(uid)) {
    throw new Error('รหัสผู้ใช้ไม่ถูกต้อง');
  }
  if (!(CHARACTER_SLOT_IDS as readonly string[]).includes(slotId)) {
    throw new Error('สล็อตตัวละครไม่ถูกต้อง (รองรับสูงสุด 4 สล็อต)');
  }
  const allowGm = isSuperGmEmail(activeUser.email);
  const nameCheck = validateCharacterName(rawDisplayName, { minLength: 2, maxLength: 24, allowGm });
  if (!nameCheck.ok) {
    throw new Error(nameCheck.reason);
  }

  const normalizedName = normalizeCharacterNameForKey(nameCheck.cleanName);
  const nameKey = encodeCharacterNameKey(nameCheck.cleanName);

  const starter = buildInitialGuestSave(uid, nameCheck.cleanName, characterClass, slotId);
  starter.characterNameLocked = true;
  starter.weaponMode = characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword';

  const mutable = buildMutableCharacterFields(activeUser, starter);
  const slotPath = `users/${uid}/characters/${slotId}`;

  const accountDisplayName = sanitizeDisplayName(activeUser.displayName, activeUser.email, allowGm);
  const accountEmail = (activeUser.email ?? '').slice(0, 320);

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      await ensureUserAccountDoc(activeUser, slotId, true);
      const nameSnap = await withFirestoreTimeout(
        rtdbGet(rtdbRef(rtdb, `characterNames/${nameKey}`)),
        6000,
      );
      if (nameSnap.exists()) {
        const ownerData = nameSnap.val() as { ownerUid?: string; slotId?: string };
        if (ownerData.ownerUid !== uid || ownerData.slotId !== slotId) {
          throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
        }
      }
      await withFirestoreTimeout(
        rtdbSet(rtdbRef(rtdb, `characterNames/${nameKey}`), {
          ownerUid: uid,
          slotId,
          displayName: nameCheck.cleanName,
          normalizedName,
          createdAt: rtdbServerTimestamp(),
        }),
        6000,
      );
      await withFirestoreTimeout(
        rtdbSet(rtdbRef(rtdb, slotPath), {
          userId: uid,
          slotId,
          characterClass,
          ...mutable,
          createdAt: rtdbServerTimestamp(),
          updatedAt: rtdbServerTimestamp(),
        }),
        6000,
      );
    } else {
      const namePath = `characterNames/${nameKey}`;
      const userRef = doc(db, 'users', uid);
      const nameRef = doc(db, 'characterNames', nameKey);
      const slotRef = doc(db, 'users', uid, 'characters', slotId);

      let lastOp: OperationType = OperationType.WRITE;
      let lastPath: string = slotPath;

      const attemptCreateTx = async (): Promise<'created' | 'orphan_cleaned'> =>
        withFirestoreTimeout(
          runTransaction(db, async (tx) => {
            lastOp = OperationType.GET;
            lastPath = `${namePath} & ${slotPath}`;
            const [userSnap, nameSnap, slotSnap] = await Promise.all([
              tx.get(userRef),
              tx.get(nameRef),
              tx.get(slotRef),
            ]);
            if (slotSnap.exists()) {
              throw new Error('สล็อตตัวละครนี้ถูกใช้งานแล้ว');
            }

            let nameHandled = false;
            if (nameSnap.exists()) {
              const ownerData = nameSnap.data() as {
                ownerUid?: string;
                slotId?: string;
                createdAt?: unknown;
              };
              if (ownerData.ownerUid !== uid) {
                throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
              }
              if (ownerData.slotId === slotId) {
                if (ownerData.createdAt !== undefined) {
                  lastOp = OperationType.UPDATE;
                  lastPath = namePath;
                  tx.update(nameRef, {
                    slotId,
                    displayName: nameCheck.cleanName,
                    normalizedName,
                    updatedAt: serverTimestamp(),
                  });
                  nameHandled = true;
                } else {
                  lastOp = OperationType.DELETE;
                  lastPath = namePath;
                  tx.delete(nameRef);
                  return 'orphan_cleaned';
                }
              } else {
                const ownerSlotId = sanitizeSlotId(ownerData.slotId);
                if (ownerSlotId) {
                  lastOp = OperationType.GET;
                  lastPath = `users/${uid}/characters/${ownerSlotId}`;
                  const otherSlotSnap = await tx.get(doc(db, 'users', uid, 'characters', ownerSlotId));
                  if (otherSlotSnap.exists()) {
                    throw new Error(
                      `ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานในสล็อตอื่นของคุณแล้ว กรุณาตั้งชื่ออื่น`,
                    );
                  }
                }
                if (ownerData.createdAt !== undefined) {
                  lastOp = OperationType.UPDATE;
                  lastPath = namePath;
                  tx.update(nameRef, {
                    slotId,
                    displayName: nameCheck.cleanName,
                    normalizedName,
                    updatedAt: serverTimestamp(),
                  });
                  nameHandled = true;
                } else {
                  lastOp = OperationType.DELETE;
                  lastPath = namePath;
                  tx.delete(nameRef);
                  return 'orphan_cleaned';
                }
              }
            }

            if (!userSnap.exists()) {
              lastOp = OperationType.CREATE;
              lastPath = `users/${uid}`;
              tx.set(userRef, {
                uid,
                email: accountEmail,
                displayName: accountDisplayName,
                activeSlotId: slotId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              const existingUserData = userSnap.data() as Record<string, unknown>;
              lastOp = OperationType.UPDATE;
              lastPath = `users/${uid}`;
              tx.update(userRef, {
                ...(!existingUserData.uid ? { uid } : {}),
                ...(!existingUserData.createdAt ? { createdAt: serverTimestamp() } : {}),
                email: accountEmail,
                displayName: accountDisplayName,
                activeSlotId: slotId,
                updatedAt: serverTimestamp(),
              });
            }

            if (!nameHandled) {
              lastOp = OperationType.CREATE;
              lastPath = namePath;
              tx.set(nameRef, {
                ownerUid: uid,
                slotId,
                displayName: nameCheck.cleanName,
                normalizedName,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            lastOp = OperationType.CREATE;
            lastPath = `${slotPath} (tx:${nameHandled ? 'slot_only' : 'name_and_slot'})`;
            tx.set(slotRef, {
              userId: uid,
              slotId,
              characterClass,
              ...mutable,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            return 'created';
          }),
          15000,
        );

      const attemptCreateSequential = async (): Promise<void> => {
        await ensureUserAccountDoc(activeUser, slotId, true);

        lastOp = OperationType.GET;
        lastPath = slotPath;
        let slotSnap;
        try {
          slotSnap = await withFirestoreTimeout(getDocFromServer(slotRef), 8000);
        } catch (err) {
          if (isFirebasePermissionError(err)) {
            handleFirestoreError(err, OperationType.GET, slotPath);
          }
          throw err;
        }
        if (slotSnap.exists()) {
          throw new Error('สล็อตตัวละครนี้ถูกใช้งานแล้ว');
        }

        lastOp = OperationType.GET;
        lastPath = namePath;
        let nameSnap;
        try {
          nameSnap = await withFirestoreTimeout(getDocFromServer(nameRef), 8000);
        } catch (err) {
          if (isFirebasePermissionError(err)) {
            handleFirestoreError(err, OperationType.GET, namePath);
          }
          throw err;
        }

        const batch = writeBatch(db);
        if (nameSnap.exists()) {
          const ownerData = nameSnap.data() as {
            ownerUid?: string;
            slotId?: string;
            createdAt?: unknown;
          };
          if (ownerData.ownerUid !== uid) {
            throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
          }
          if (ownerData.slotId === slotId) {
            if (ownerData.createdAt !== undefined) {
              batch.update(nameRef, {
                slotId,
                displayName: nameCheck.cleanName,
                normalizedName,
                updatedAt: serverTimestamp(),
              });
            } else {
              await withFirestoreTimeout(deleteDoc(nameRef), 8000);
              batch.set(nameRef, {
                ownerUid: uid,
                slotId,
                displayName: nameCheck.cleanName,
                normalizedName,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } else {
            const ownerSlotId = sanitizeSlotId(ownerData.slotId);
            if (ownerSlotId) {
              const otherSlotPath = `users/${uid}/characters/${ownerSlotId}`;
              lastOp = OperationType.GET;
              lastPath = otherSlotPath;
              const otherSlotSnap = await withFirestoreTimeout(
                getDocFromServer(doc(db, 'users', uid, 'characters', ownerSlotId)),
                8000,
              );
              if (otherSlotSnap.exists()) {
                throw new Error(
                  `ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานในสล็อตอื่นของคุณแล้ว กรุณาตั้งชื่ออื่น`,
                );
              }
            }
            if (ownerData.createdAt !== undefined) {
              batch.update(nameRef, {
                slotId,
                displayName: nameCheck.cleanName,
                normalizedName,
                updatedAt: serverTimestamp(),
              });
            } else {
              await withFirestoreTimeout(deleteDoc(nameRef), 8000);
              batch.set(nameRef, {
                ownerUid: uid,
                slotId,
                displayName: nameCheck.cleanName,
                normalizedName,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
        } else {
          batch.set(nameRef, {
            ownerUid: uid,
            slotId,
            displayName: nameCheck.cleanName,
            normalizedName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(slotRef, {
          userId: uid,
          slotId,
          characterClass,
          ...mutable,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        lastOp = OperationType.CREATE;
        lastPath = slotPath;
        try {
          await withFirestoreTimeout(batch.commit(), 10000);
        } catch (err) {
          if (isFirebasePermissionError(err)) {
            handleFirestoreError(err, OperationType.CREATE, slotPath);
          }
          throw err;
        }
      };

      const runCreateWithTokenRetry = async (): Promise<void> => {
        await activeUser.getIdToken().catch(() => undefined);
        try {
          const txOutcome = await attemptCreateTx();
          if (txOutcome === 'orphan_cleaned') {
            await attemptCreateTx();
          }
        } catch (firstErr) {
          if (isFirebasePermissionError(firstErr)) {
            await activeUser.getIdToken(true).catch(() => undefined);
            await attemptCreateSequential();
            return;
          }
          throw firstErr;
        }
      };

      await runCreateWithTokenRetry();
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('ถูกใช้งานแล้ว') ||
        err.message.includes('ถูกใช้งานในสล็อตอื่น') ||
        err.message.includes('สล็อตตัวละครนี้'))
    ) {
      throw err;
    }
    if (isFirebasePermissionError(err)) {
      console.error('Character create permission error:', slotPath, { uid, slotId, characterClass }, err);
      throw new Error(
        formatFirestoreSaveError(
          err,
          'ไม่มีสิทธิ์สร้างตัวละครบน Firebase (กรุณาตรวจสอบการเข้าสู่ระบบและกฎ Firestore Rules)',
        ),
      );
    }
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code).toLowerCase()
        : '';
    if (code.includes('already-exists')) {
      throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
    }
    console.error('Character create failed:', err);
    throw new Error('ไม่สามารถสร้างตัวละครบนฐานข้อมูลได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่');
  }

  clearPendingRegistrationName(activeUser.email);
  writeLocalCharacterSlot(uid, slotId, starter);

  return starter;
}

export async function lockCharacterSlotName(
  user: User,
  slotId: CharacterSlotId,
  rawDisplayName: string,
): Promise<PlayerSaveData> {
  const activeUser = auth.currentUser && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const uid = activeUser.uid;
  if (!MAP_ID_PATTERN.test(uid)) {
    throw new Error('รหัสผู้ใช้ไม่ถูกต้อง');
  }
  if (!(CHARACTER_SLOT_IDS as readonly string[]).includes(slotId)) {
    throw new Error('สล็อตตัวละครไม่ถูกต้อง');
  }
  const allowGm = isSuperGmEmail(activeUser.email);
  const nameCheck = validateCharacterName(rawDisplayName, { minLength: 2, maxLength: 24, allowGm });
  if (!nameCheck.ok) {
    throw new Error(nameCheck.reason);
  }
  const normalizedName = normalizeCharacterNameForKey(nameCheck.cleanName);
  const nameKey = encodeCharacterNameKey(nameCheck.cleanName);
  const fallbackName = sanitizeDisplayName(activeUser.displayName, activeUser.email, allowGm);
  const slotPath = `users/${uid}/characters/${slotId}`;

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      const slotSnap = await withFirestoreTimeout(rtdbGet(rtdbRef(rtdb, slotPath)), 6000);
      if (!slotSnap.exists()) {
        throw new Error('ไม่พบข้อมูลตัวละครในสล็อตนี้');
      }
      const curSave = parsePlayerSaveDoc(uid, { ...(slotSnap.val() as Record<string, unknown>), slotId }, fallbackName, allowGm);
      const oldNameKey = curSave.displayName ? encodeCharacterNameKey(curSave.displayName) : '';
      const nameSnap = await withFirestoreTimeout(rtdbGet(rtdbRef(rtdb, `characterNames/${nameKey}`)), 6000);
      if (nameSnap.exists()) {
        const ownerData = nameSnap.val() as { ownerUid?: string; slotId?: string };
        if (ownerData.ownerUid !== uid || ownerData.slotId !== slotId) {
          throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
        }
      }
      if (oldNameKey && oldNameKey !== nameKey) {
        const oldNameSnap = await withFirestoreTimeout(rtdbGet(rtdbRef(rtdb, `characterNames/${oldNameKey}`)), 6000);
        if (oldNameSnap.exists()) {
          const oldOwner = oldNameSnap.val() as { ownerUid?: string; slotId?: string };
          if (oldOwner.ownerUid === uid && (!oldOwner.slotId || oldOwner.slotId === slotId)) {
            await withFirestoreTimeout(rtdbRemove(rtdbRef(rtdb, `characterNames/${oldNameKey}`)), 6000).catch(() => undefined);
          }
        }
      }
      await withFirestoreTimeout(
        rtdbSet(rtdbRef(rtdb, `characterNames/${nameKey}`), {
          ownerUid: uid,
          slotId,
          displayName: nameCheck.cleanName,
          normalizedName,
          createdAt: rtdbServerTimestamp(),
        }),
        6000,
      );
      const updatedSave: PlayerSaveData = { ...curSave, displayName: nameCheck.cleanName, characterNameLocked: true };
      await saveCharacterSlot(activeUser, slotId, updatedSave);
      return updatedSave;
    }

    await ensureUserAccountDoc(activeUser, slotId, false);
    const slotRef = doc(db, 'users', uid, 'characters', slotId);
    const nameRef = doc(db, 'characterNames', nameKey);

    let updatedResult: PlayerSaveData | null = null;
    await withFirestoreTimeout(
      runTransaction(db, async (tx) => {
        const [slotSnap, nameSnap] = await Promise.all([tx.get(slotRef), tx.get(nameRef)]);
        if (!slotSnap.exists()) {
          throw new Error('ไม่พบข้อมูลตัวละครในสล็อตนี้');
        }
        const rawSlot = slotSnap.data() as Record<string, unknown>;
        const curSave = parsePlayerSaveDoc(uid, { ...rawSlot, slotId }, fallbackName, allowGm);
        const oldNameKey = curSave.displayName ? encodeCharacterNameKey(curSave.displayName) : '';
        const oldNameRef = oldNameKey && oldNameKey !== nameKey ? doc(db, 'characterNames', oldNameKey) : null;
        const oldNameSnap = oldNameRef ? await tx.get(oldNameRef) : null;

        let nameHandled = false;
        if (nameSnap.exists()) {
          const ownerData = nameSnap.data() as {
            ownerUid?: string;
            slotId?: string;
            createdAt?: unknown;
          };
          if (ownerData.ownerUid !== uid) {
            throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานแล้ว กรุณาตั้งชื่ออื่น`);
          }
          if (ownerData.slotId !== slotId) {
            const ownerSlotId = sanitizeSlotId(ownerData.slotId);
            if (ownerSlotId) {
              const otherSlotSnap = await tx.get(doc(db, 'users', uid, 'characters', ownerSlotId));
              if (otherSlotSnap.exists()) {
                throw new Error(`ชื่อตัวละคร "${nameCheck.cleanName}" ถูกใช้งานในสล็อตอื่นของคุณแล้ว กรุณาตั้งชื่ออื่น`);
              }
            }
          }
          if (ownerData.createdAt !== undefined) {
            tx.update(nameRef, {
              ownerUid: uid,
              slotId,
              displayName: nameCheck.cleanName,
              normalizedName,
              updatedAt: serverTimestamp(),
            });
            nameHandled = true;
          } else {
            tx.delete(nameRef);
          }
        }

        if (oldNameRef && oldNameSnap && oldNameSnap.exists()) {
          const oldOwner = oldNameSnap.data() as { ownerUid?: string; slotId?: string };
          if (oldOwner.ownerUid === uid && (!oldOwner.slotId || oldOwner.slotId === slotId)) {
            tx.delete(oldNameRef);
          }
        }

        if (!nameHandled) {
          tx.set(nameRef, {
            ownerUid: uid,
            slotId,
            displayName: nameCheck.cleanName,
            normalizedName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(slotRef, {
          displayName: nameCheck.cleanName,
          characterNameLocked: true,
          updatedAt: serverTimestamp(),
        });

        updatedResult = {
          ...curSave,
          displayName: nameCheck.cleanName,
          characterNameLocked: true,
        };
      }),
      12000,
    );

    if (!updatedResult) {
      throw new Error('ไม่สามารถตั้งชื่อตัวละครได้');
    }
    writeLocalCharacterSlot(uid, slotId, updatedResult);
    return updatedResult;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('ถูกใช้งานแล้ว') ||
        err.message.includes('ถูกใช้งานในสล็อตอื่น') ||
        err.message.includes('ล็อกชื่อถาวรแล้ว') ||
        err.message.includes('ไม่พบข้อมูลตัวละคร'))
    ) {
      throw err;
    }
    if (isFirebasePermissionError(err)) {
      throw new Error(
        formatFirestoreSaveError(err, 'ไม่มีสิทธิ์บันทึกชื่อตัวละครบน Firebase (กรุณาตรวจสอบการเข้าสู่ระบบและกฎ Firestore Rules)'),
      );
    }
    throw new Error(formatFirestoreSaveError(err, 'ไม่สามารถบันทึกชื่อตัวละครได้ กรุณาลองใหม่อีกครั้ง'));
  }
}

export async function saveCharacterSlot(
  user: User,
  slotId: CharacterSlotId,
  save: PlayerSaveData,
): Promise<void> {
  const activeUser = auth.currentUser && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const uid = activeUser.uid;
  if (!MAP_ID_PATTERN.test(uid) || !(CHARACTER_SLOT_IDS as readonly string[]).includes(slotId)) {
    return;
  }
  const slotPath = `users/${uid}/characters/${slotId}`;
  const characterClass = sanitizeCharacterClass(save.characterClass);
  const mutable = buildMutableCharacterFields(activeUser, {
    ...save,
    userId: uid,
    slotId,
    characterClass,
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
  });

  writeLocalCharacterSlot(uid, slotId, {
    ...save,
    userId: uid,
    slotId,
    characterClass,
    weaponMode: characterClass === 'elf' ? 'bow' : characterClass === 'mage' ? 'orb' : 'sword',
  });

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      await withFirestoreTimeout(
        rtdbSet(rtdbRef(rtdb, slotPath), {
          userId: uid,
          slotId,
          characterClass,
          ...mutable,
          createdAt: rtdbServerTimestamp(),
        }),
        8000,
      );
      return;
    }

    const slotRef = doc(db, 'users', uid, 'characters', slotId);
    const writeSlot = async (): Promise<void> => {
      try {
        await withFirestoreTimeout(updateDoc(slotRef, mutable), 8000);
      } catch (updateErr) {
        const code =
          typeof updateErr === 'object' && updateErr !== null && 'code' in updateErr
            ? String((updateErr as { code: unknown }).code)
            : '';
        if (code.includes('not-found')) {
          await ensureUserAccountDoc(activeUser, slotId);
          await withFirestoreTimeout(
            setDoc(slotRef, {
              userId: uid,
              slotId,
              characterClass,
              ...mutable,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            8000,
          );
        } else {
          throw updateErr;
        }
      }
    };

    try {
      await writeSlot();
    } catch (firstErr) {
      if (isFirebasePermissionError(firstErr)) {
        await activeUser.getIdToken(true).catch(() => undefined);
        await writeSlot();
      } else {
        throw firstErr;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, slotPath);
  }
}

export async function deleteCharacterSlot(user: User, slotId: CharacterSlotId): Promise<void> {
  const uid = user.uid;
  if (!MAP_ID_PATTERN.test(uid) || !(CHARACTER_SLOT_IDS as readonly string[]).includes(slotId)) {
    throw new Error('สล็อตตัวละครไม่ถูกต้อง');
  }
  const slotPath = `users/${uid}/characters/${slotId}`;
  const localSlots = readLocalCharacterSlots(uid, isSuperGmEmail(user.email));
  const localName = localSlots[slotId]?.displayName;

  try {
    if (USE_REALTIME_DATABASE && rtdb) {
      if (localName) {
        await withFirestoreTimeout(rtdbRemove(rtdbRef(rtdb, `characterNames/${encodeCharacterNameKey(localName)}`)), 6000);
      }
      await withFirestoreTimeout(rtdbRemove(rtdbRef(rtdb, slotPath)), 6000);
      removeLocalCharacterSlot(uid, slotId);
      return;
    }

    const slotRef = doc(db, 'users', uid, 'characters', slotId);
    await withFirestoreTimeout(
      runTransaction(db, async (tx) => {
        const slotSnap = await tx.get(slotRef);
        const cloudName =
          slotSnap.exists() && typeof slotSnap.data()?.displayName === 'string'
            ? (slotSnap.data()?.displayName as string)
            : localName;

        let nameSnap = null;
        let nameRef = null;
        if (cloudName) {
          nameRef = doc(db, 'characterNames', encodeCharacterNameKey(cloudName));
          nameSnap = await tx.get(nameRef);
        }

        if (slotSnap.exists()) {
          tx.delete(slotRef);
        }
        if (nameRef && nameSnap && nameSnap.exists()) {
          const ownerUid = (nameSnap.data() as { ownerUid?: string }).ownerUid;
          if (ownerUid === uid) {
            tx.delete(nameRef);
          }
        }
      }),
      8000,
    );
    removeLocalCharacterSlot(uid, slotId);
  } catch (error) {
    if (isFirebasePermissionError(error)) {
      try {
        handleFirestoreError(error, OperationType.DELETE, slotPath);
      } catch (wrapped) {
        throw new Error(formatFirestoreSaveError(wrapped, 'ไม่มีสิทธิ์ลบตัวละครบน Firebase'));
      }
    }
    throw new Error(formatFirestoreSaveError(error, 'ไม่สามารถลบตัวละครบนฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง'));
  }
}

export async function preloadUiAndMediaAssets(
  onProgress?: (pct: number, label: string, done?: number, total?: number) => void,
  forceReload = false,
): Promise<void> {
  let done = 0;
  let cursor = 0;
  const total = ALL_PRELOAD_IMAGE_PATHS.length;
  const concurrency = 6;
  onProgress?.(46, `กำลังโหลดกราฟิก UI และไอคอนจาก GitHub (${done}/${total})...`, done, total);

  const worker = async () => {
    while (cursor < total) {
      const path = ALL_PRELOAD_IMAGE_PATHS[cursor++];
      await preloadImageWithFallback(path, {
        forceReload,
        crossOrigin: path.startsWith('http://') || path.startsWith('https://'),
      });
      done++;
      const pct = 46 + Math.round((done / total) * 26);
      onProgress?.(pct, `กำลังโหลดกราฟิก UI และไอคอนจาก GitHub (${done}/${total})...`, done, total);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
}
