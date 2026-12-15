import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ACTIVE_MAP_ID,
  type MapBiome,
  WORLD_MAPS_REGISTRY,
  type WorldMapData,
} from './src/game/mapData.ts';
import { PHARAOH_BOSS_CONFIG } from './src/game/pharaohSpawnConfig.ts';
import {
  ARMOR_SET_DEFS,
  DEFAULT_EQUIPPED_GEAR,
  MONSTER_TIER_STATS,
  normalizeArmorSetTier,
  normalizeGearSlotTier,
  rollGearPieceDropForMonsterLevel,
  rollUpgradeStoneDrops,
  type ArmorSetTier,
  type EquippedGearMap,
  type MonsterKind,
  type MonsterTierStats,
} from './src/game/progression.ts';
import { groundHeightAt } from './src/game/terrain.ts';
import {
  VALID_CHAT_CHANNELS,
  type ChatChannel,
  type ChatMessage,
  type ClientToServerMessage,
  type NetworkMonsterAIState,
  type NetworkMonsterState,
  type NetworkPlayerState,
  type NetworkWorldDrop,
  type ServerToClientMessage,
} from './src/shared/multiplayer.ts';
import { censorChatMessage, sanitizeSafeCharacterName } from './src/shared/moderation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SIM_DT_MS = 50; // 20Hz authoritative simulation & world sync
const BOSS_RESPAWN_SEC = 300;
const DROP_TTL_MS = 90000;
const MAX_CHAT_HISTORY = 80;

interface ServerMonster {
  id: string;
  kind: MonsterKind;
  stats: MonsterTierStats;
  biome: MapBiome;
  playableRadius: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  respawnSec: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: NetworkMonsterAIState;
  targetPlayerId: string | null;
  bossSlamMode: boolean;
  stateTimer: number;
  attackCooldown: number;
  attackCount: number;
  attackHitFired: boolean;
  patrolAngle: number;
  patrolTimer: number;
  patrolTargetX: number;
  patrolTargetZ: number;
  patrolPauseTimer: number;
  patrolWalkTimer: number;
  patrolBlockedTime: number;
  holdingRange: boolean;
  knockX: number;
  knockZ: number;
}

interface ServerMapInstance {
  mapData: WorldMapData;
  monsters: ServerMonster[];
  bossMonster: ServerMonster | null;
  bossRespawnTimer: number;
  drops: Map<string, NetworkWorldDrop>;
}

interface ClientConn {
  id: string;
  ws: WebSocket;
  player: NetworkPlayerState | null;
  lastChatAt: number;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

function clampFinite(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeGearMap(raw: unknown): EquippedGearMap {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    helm: normalizeGearSlotTier(src.helm, DEFAULT_EQUIPPED_GEAR.helm),
    armor: normalizeGearSlotTier(src.armor, DEFAULT_EQUIPPED_GEAR.armor),
    arms: normalizeGearSlotTier(src.arms, DEFAULT_EQUIPPED_GEAR.arms),
    boots: normalizeGearSlotTier(src.boots, DEFAULT_EQUIPPED_GEAR.boots),
    ring: normalizeGearSlotTier(src.ring, DEFAULT_EQUIPPED_GEAR.ring),
    neck: normalizeGearSlotTier(src.neck, DEFAULT_EQUIPPED_GEAR.neck),
    sword: normalizeGearSlotTier(src.sword, DEFAULT_EQUIPPED_GEAR.sword),
    bow: normalizeGearSlotTier(src.bow, DEFAULT_EQUIPPED_GEAR.bow),
    orb: normalizeGearSlotTier(src.orb, DEFAULT_EQUIPPED_GEAR.orb),
  };
}

function sanitizePlayerState(id: string, raw: Partial<NetworkPlayerState>, prevMapId?: string): NetworkPlayerState {
  const mapId = typeof raw.mapId === 'string' && WORLD_MAPS_REGISTRY[raw.mapId] ? raw.mapId : prevMapId ?? ACTIVE_MAP_ID;
  const maxHp = Math.max(100, Math.min(500000, Math.round(clampFinite(raw.maxHp, 160, 100, 500000))));
  const hp = Math.max(0, Math.min(maxHp, Math.round(clampFinite(raw.hp, maxHp, 0, maxHp))));
  const equippedSet: ArmorSetTier = normalizeArmorSetTier(raw.equippedSet, 'lv1');
  const isGm = Boolean(raw.isGm);
  return {
    id,
    name: sanitizeSafeCharacterName(
      typeof raw.name === 'string' ? raw.name : undefined,
      `Knight-${id.slice(-4)}`,
      48,
      { allowGm: isGm },
    ),
    level: Math.max(1, Math.min(50, Math.round(clampFinite(raw.level, 1, 1, 50)))),
    ...(isGm ? { isGm: true } : {}),
    mapId,
    x: clampFinite(raw.x, 0, -400, 400),
    y: clampFinite(raw.y, 0, -40, 200),
    z: clampFinite(raw.z, 12, -400, 400),
    yaw: clampFinite(raw.yaw, Math.PI, -Math.PI * 4, Math.PI * 4),
    vx: clampFinite(raw.vx, 0, -40, 40),
    vy: clampFinite(raw.vy, 0, -45, 45),
    vz: clampFinite(raw.vz, 0, -40, 40),
    hp,
    maxHp,
    characterClass: raw.characterClass === 'elf' ? 'elf' : raw.characterClass === 'mage' ? 'mage' : 'knight',
    weaponMode: raw.weaponMode === 'bow' ? 'bow' : raw.weaponMode === 'orb' ? 'orb' : 'sword',
    armorEquipped: typeof raw.armorEquipped === 'boolean' ? raw.armorEquipped : true,
    equippedSet,
    equippedGear: sanitizeGearMap(raw.equippedGear),
    weaponUpgradeTier:
      raw.weaponUpgradeTier === 6 ||
      raw.weaponUpgradeTier === 8 ||
      raw.weaponUpgradeTier === 13 ||
      raw.weaponUpgradeTier === 15
        ? raw.weaponUpgradeTier
        : 0,
    armorButterflyTier:
      raw.armorButterflyTier === 6 ||
      raw.armorButterflyTier === 8 ||
      raw.armorButterflyTier === 13 ||
      raw.armorButterflyTier === 15
        ? raw.armorButterflyTier
        : 0,
    isTransformed: Boolean(raw.isTransformed),
    isSliding: Boolean(raw.isSliding),
    isDead: Boolean(raw.isDead),
    actionName: typeof raw.actionName === 'string' ? raw.actionName.slice(0, 24) : undefined,
    actionSeq: typeof raw.actionSeq === 'number' && Number.isFinite(raw.actionSeq) ? raw.actionSeq : undefined,
  };
}

function getBossKindForMap(mapData: WorldMapData): MonsterKind | null {
  if (mapData.bossSpawn.level <= 0) return null;
  if (mapData.biome === 'pharaoh_temple' || mapData.bossSpawn.level === 60) return 'lv60_pharaoh_boss';
  if (mapData.biome === 'demon_cave' || mapData.bossSpawn.level === 31) return 'lv31_worm_boss';
  if (mapData.biome === 'ghost_wasteland' || mapData.bossSpawn.level === 50) return 'lv50_red_giant_boss';
  return 'lv18_panther_boss';
}

function createServerMonster(
  id: string,
  kind: MonsterKind,
  x: number,
  z: number,
  mapData: WorldMapData,
  spawnY?: number,
  respawnSec = 12.0,
): ServerMonster {
  const stats = MONSTER_TIER_STATS[kind];
  const gy = spawnY ?? groundHeightAt(x, z, mapData.biome);
  return {
    id,
    kind,
    stats,
    biome: mapData.biome,
    playableRadius: mapData.playableRadius,
    homeX: x,
    homeY: gy,
    homeZ: z,
    respawnSec,
    x,
    y: gy,
    z,
    yaw: stats.isBoss ? 0 : Math.random() * Math.PI * 2,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    state: 'patrol',
    targetPlayerId: null,
    bossSlamMode: false,
    stateTimer: 0,
    attackCooldown: 0.4,
    attackCount: 0,
    attackHitFired: false,
    patrolAngle: Math.random() * Math.PI * 2,
    patrolTimer: 2.2 + Math.random() * 2.5,
    patrolTargetX: x,
    patrolTargetZ: z,
    patrolPauseTimer: 0.8 + Math.random() * 1.6,
    patrolWalkTimer: 0,
    patrolBlockedTime: 0,
    holdingRange: false,
    knockX: 0,
    knockZ: 0,
  };
}

function toNetworkMonster(m: ServerMonster): NetworkMonsterState {
  return {
    id: m.id,
    kind: m.kind,
    name: m.stats.name,
    level: m.stats.level,
    isBoss: m.stats.isBoss,
    x: Math.round(m.x * 1000) / 1000,
    y: Math.round(m.y * 1000) / 1000,
    z: Math.round(m.z * 1000) / 1000,
    yaw: Math.round(m.yaw * 10000) / 10000,
    hp: Math.max(0, Math.round(m.hp)),
    maxHp: m.maxHp,
    state: m.state,
    targetPlayerId: m.targetPlayerId,
    bossSlamMode: m.bossSlamMode,
  };
}

const mapInstances = new Map<string, ServerMapInstance>();
const PORTAL_SAFE_ZONE_RADIUS = 11.0;
const MONSTER_PORTAL_KEEP_OUT_RADIUS = 12.0;
const CLUSTER_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2.6, 1.8],
  [2.6, 1.8],
  [0, -2.6],
  [2.8, -2.2],
];

function isPlayerInsidePortalZone(
  x: number,
  z: number,
  portals: ReadonlyArray<{ x: number; z: number }>,
): boolean {
  const rSq = PORTAL_SAFE_ZONE_RADIUS * PORTAL_SAFE_ZONE_RADIUS;
  for (let i = 0; i < portals.length; i++) {
    const dx = x - portals[i].x;
    const dz = z - portals[i].z;
    if (dx * dx + dz * dz <= rSq) return true;
  }
  return false;
}

interface ServerObstacleCollider {
  x: number;
  z: number;
  radius: number;
}

const PHARAOH_SHARED_COLLIDERS: ServerObstacleCollider[] = (() => {
  const list: ServerObstacleCollider[] = [];
  for (const px of [-14.0, -7.2, 7.2, 14.0]) {
    for (const pz of [-20, -10, 0, 10, 20, 30]) {
      list.push({ x: px, z: pz, radius: 1.02 });
    }
  }
  for (const side of [-1, 1] as const) {
    for (const pz of [-30, -20, -10, 0, 10, 20, 30]) {
      list.push({ x: side * 20.8, z: pz, radius: 1.1 });
    }
    for (const bz of [-18.0, -14.2, -10.4, -6.6, 8.0, 11.8, 15.6, 19.4]) {
      list.push({ x: side * 4.55 - 0.55, z: bz, radius: 0.55 });
      list.push({ x: side * 4.55 + 0.55, z: bz, radius: 0.55 });
    }
    list.push({ x: side * 4.65, z: -21.8, radius: 0.95 });
    list.push({ x: side * 4.65, z: 4.0, radius: 0.95 });
    for (const bz of [-22, -12, -2, 8, 18, 28]) {
      list.push({ x: side * 10.6, z: bz, radius: 0.65 });
    }
    for (const bz of [-16, 4, 24]) {
      list.push({ x: side * 17.6, z: bz, radius: 0.65 });
    }
    list.push({ x: side * 5.6, z: -29.2, radius: 0.72 });
    list.push({ x: side * 5.6, z: -34.2, radius: 0.72 });
    // Dais side curbs (x = ±7.2, z = -29 .. -38.4)
    for (let z = -29.0; z >= -38.4; z -= 1.4) {
      list.push({ x: side * 7.2, z, radius: 0.7 });
    }
  }
  // Dais altar & Pharaoh statue plinth
  list.push({ x: -0.9, z: -31.5, radius: 1.0 });
  list.push({ x: 0.9, z: -31.5, radius: 1.0 });
  list.push({ x: 0, z: -36.5, radius: 2.35 });
  return list;
})();

function buildServerMapColliders(mapData: WorldMapData): ServerObstacleCollider[] {
  if (mapData.biome === 'pharaoh_temple') {
    return PHARAOH_SHARED_COLLIDERS;
  }
  const list: ServerObstacleCollider[] = [];
  for (const t of mapData.treeCoords) {
    list.push({ x: t.x, z: t.z, radius: 0.45 * t.scale + 0.28 });
  }
  for (const r of mapData.rockCoords) {
    list.push({ x: r.x, z: r.z, radius: Math.max(r.sx, r.sz) * 0.78 });
  }
  for (const c of mapData.crystalCoords) {
    list.push({ x: c.x, z: c.z, radius: c.isGolden ? 1.4 : 1.05 });
  }
  for (const lm of mapData.landmarks) {
    if (lm.kind === 'village_fountain') {
      list.push({ x: lm.x, z: lm.z, radius: 5.55 });
    } else if (lm.kind === 'village_house') {
      const cos = Math.cos(lm.rotY);
      const sin = Math.sin(lm.rotY);
      for (const lx of [-2.25, 0, 2.25]) {
        for (const lz of [-1.75, 0, 1.75]) {
          list.push({
            x: lm.x + lx * cos + lz * sin,
            z: lm.z - lx * sin + lz * cos,
            radius: 1.45,
          });
        }
      }
      for (const [lx, lz, radius] of [
        [0, 3.35, 1.15],
        [0, 3.95, 0.85],
      ] as const) {
        list.push({
          x: lm.x + lx * cos + lz * sin,
          z: lm.z - lx * sin + lz * cos,
          radius,
        });
      }
    } else if (lm.kind === 'cave_pillar') {
      list.push({ x: lm.x, z: lm.z, radius: 1.35 });
    } else if (lm.kind === 'ghost_crypt') {
      list.push({ x: lm.x, z: lm.z, radius: 2.35 });
    } else if (lm.kind === 'corner_cave' || lm.kind === 'corner_graveyard') {
      list.push({ x: lm.x, z: lm.z, radius: 3.1 });
    } else if (lm.kind === 'village_crystal_mine') {
      list.push({ x: lm.x, z: lm.z, radius: 3.2 });
    }
  }
  return list;
}

const serverMapColliders = new Map<string, ServerObstacleCollider[]>();

function computeServerPharaohY(m: ServerMonster): number {
  const x = m.x;
  const z = m.z;
  let y = m.homeY;
  if (Math.abs(x) <= 4.3 && z >= -27.48 && z <= -26.12) {
    y = Math.max(y, m.homeY + 0.32);
  }
  if (Math.abs(x) <= 3.9 && z >= -28.68 && z <= -27.32) {
    y = Math.max(y, m.homeY + 0.56);
  }
  if (Math.abs(x) <= 7.55 && z >= -39.0 && z <= -28.4) {
    y = Math.max(y, m.homeY + 0.68);
  }
  return y;
}

function computeServerAvoidanceYaw(
  m: ServerMonster,
  desiredYaw: number,
  colliders: ReadonlyArray<ServerObstacleCollider>,
  lookAheadDist: number,
): number {
  const fwdX = Math.sin(desiredYaw);
  const fwdZ = Math.cos(desiredYaw);
  const mRadius = m.stats.bodyRadius;
  let steerYaw = desiredYaw;
  let closestBlock = Infinity;
  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    const toColX = col.x - m.x;
    const toColZ = col.z - m.z;
    const forwardProj = toColX * fwdX + toColZ * fwdZ;
    const clearance = col.radius + mRadius + 0.6;
    if (forwardProj <= -0.25 || forwardProj > lookAheadDist + clearance) continue;
    const perpSigned = toColX * fwdZ - toColZ * fwdX;
    if (Math.abs(perpSigned) < clearance && forwardProj < closestBlock) {
      closestBlock = forwardProj;
      const dodgeSign = perpSigned >= 0 ? -1 : 1;
      const urgency = 1 - Math.max(0, Math.min(1, forwardProj / (lookAheadDist + clearance)));
      steerYaw = desiredYaw + dodgeSign * (0.62 + urgency * 0.85);
    }
  }
  return steerYaw;
}

function resolveServerColliders(
  m: ServerMonster,
  colliders: ReadonlyArray<ServerObstacleCollider>,
  passes = 3,
): boolean {
  let hit = false;
  const mRadius = m.stats.bodyRadius;
  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      const dx = m.x - col.x;
      const dz = m.z - col.z;
      const dSq = dx * dx + dz * dz;
      const minD = col.radius + mRadius;
      if (dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        if (d > 0.0005) {
          const push = minD - d;
          m.x += (dx / d) * push;
          m.z += (dz / d) * push;
        } else {
          m.x += minD * 0.5;
          m.z += minD * 0.5;
        }
        moved = true;
        hit = true;
      }
    }
    if (!moved) break;
  }
  return hit;
}

function isServerPatrolPointValid(
  m: ServerMonster,
  cx: number,
  cz: number,
  portals: ReadonlyArray<{ x: number; z: number }>,
  colliders: ReadonlyArray<ServerObstacleCollider>,
): boolean {
  if (m.biome === 'pharaoh_temple') {
    const minZ = -35.8;
    if (cx < -22.6 || cx > 22.6 || cz < minZ || cz > 37.2) return false;
    if (cz < -26.5 && Math.abs(cx) < 8.4 && Math.abs(cx) > 6.2) return false;
  } else {
    const maxR = Math.max(16, m.playableRadius - 4.2);
    if (Math.hypot(cx, cz) > maxR) return false;
  }
  const minPortalDist = MONSTER_PORTAL_KEEP_OUT_RADIUS + m.stats.bodyRadius + 0.65;
  for (let i = 0; i < portals.length; i++) {
    const pr = portals[i];
    if (Math.hypot(cx - pr.x, cz - pr.z) < minPortalDist) return false;
  }
  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    if (Math.hypot(cx - col.x, cz - col.z) < col.radius + m.stats.bodyRadius + 0.65) return false;
  }
  return true;
}

function pickServerPatrolTarget(
  m: ServerMonster,
  portals: ReadonlyArray<{ x: number; z: number }>,
  colliders: ReadonlyArray<ServerObstacleCollider>,
  avoidYaw?: number,
): void {
  const minR = m.stats.isBoss ? (m.kind === 'lv60_pharaoh_boss' ? 1.5 : 2.4) : 1.7;
  const maxR = m.stats.isBoss ? (m.kind === 'lv60_pharaoh_boss' ? 4.8 : 7.4) : 4.6;
  const baseAng =
    avoidYaw !== undefined
      ? avoidYaw + Math.PI + (Math.random() - 0.5) * 1.4
      : Math.random() * Math.PI * 2;
  for (let attempt = 0; attempt < 12; attempt++) {
    const ang = baseAng + (attempt === 0 ? 0 : (attempt * 0.62 + Math.random() * 0.4) * (attempt % 2 === 0 ? 1 : -1));
    const r = minR + Math.random() * (maxR - minR);
    const cx = m.homeX + Math.sin(ang) * r;
    const cz = m.homeZ + Math.cos(ang) * r;
    if (isServerPatrolPointValid(m, cx, cz, portals, colliders)) {
      m.patrolTargetX = cx;
      m.patrolTargetZ = cz;
      m.patrolAngle = Math.atan2(cx - m.x, cz - m.z);
      m.patrolWalkTimer = 4.0 + Math.random() * 2.8;
      return;
    }
  }
  m.patrolTargetX = m.homeX;
  m.patrolTargetZ = m.homeZ;
  m.patrolAngle = Math.atan2(m.homeX - m.x, m.homeZ - m.z);
  m.patrolWalkTimer = 4.0;
}

for (const mapData of Object.values(WORLD_MAPS_REGISTRY)) {
  const monsters: ServerMonster[] = [];
  let monIdx = 0;
  for (const sp of mapData.monsterSpawns) {
    const count = Math.max(1, Math.min(4, sp.count ?? 3));
    for (let i = 0; i < count; i++) {
      const [ox, oz] = CLUSTER_OFFSETS[i % CLUSTER_OFFSETS.length];
      const mx = count === 1 ? sp.x : sp.x + ox;
      const mz = count === 1 ? sp.z : sp.z + oz;
      monsters.push(createServerMonster(`mon_${monIdx++}`, sp.kind, mx, mz, mapData, sp.y, sp.respawnSec ?? 12.0));
    }
  }

  let bossMonster: ServerMonster | null = null;
  const bossKind = getBossKindForMap(mapData);
  if (bossKind) {
    bossMonster = createServerMonster(
      'boss_main',
      bossKind,
      mapData.bossSpawn.x,
      mapData.bossSpawn.z,
      mapData,
      mapData.biome === 'pharaoh_temple' ? PHARAOH_BOSS_CONFIG.y : undefined,
      BOSS_RESPAWN_SEC,
    );
    monsters.push(bossMonster);
  }

  serverMapColliders.set(mapData.mapId, buildServerMapColliders(mapData));
  mapInstances.set(mapData.mapId, {
    mapData,
    monsters,
    bossMonster,
    bossRespawnTimer: BOSS_RESPAWN_SEC,
    drops: new Map(),
  });
}

const clients = new Map<string, ClientConn>();
const chatHistory: ChatMessage[] = [];
let nextPlayerSeq = 1;
let nextDropSeq = 1;
let nextChatSeq = 1;

function sendToClient(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastToMap(mapId: string, msg: ServerToClientMessage, exceptId?: string): void {
  const payload = JSON.stringify(msg);
  for (const c of clients.values()) {
    if (c.player && c.player.mapId === mapId && c.id !== exceptId && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function broadcastToAll(msg: ServerToClientMessage): void {
  const payload = JSON.stringify(msg);
  for (const c of clients.values()) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function pushChatMessage(msg: ChatMessage, scopedMapId?: string): void {
  chatHistory.push(msg);
  if (chatHistory.length > MAX_CHAT_HISTORY) {
    chatHistory.shift();
  }
  if ((msg.channel === 'party' || msg.channel === 'guild') && scopedMapId) {
    // Party & Guild broadcast to all online players in world/all view as well as team members
    broadcastToAll({ type: 'chat_message', message: msg });
    return;
  }
  broadcastToAll({ type: 'chat_message', message: msg });
}

function emitSystemChat(text: string, mapId?: string): void {
  pushChatMessage({
    id: `chat_${Date.now()}_${nextChatSeq++}`,
    channel: 'system',
    senderId: 'system',
    senderName: 'ระบบ',
    senderLevel: 0,
    mapId,
    text,
    createdAt: Date.now(),
  });
}

function spawnDropOnMap(
  inst: ServerMapInstance,
  kind: NetworkWorldDrop['kind'],
  amount: number,
  x: number,
  z: number,
  opts?: {
    gearTier?: ArmorSetTier;
    gearPiece?: NetworkWorldDrop['gearPiece'];
    upgradePlus?: number;
    ownerHintId?: string;
  },
): void {
  const angle = Math.random() * Math.PI * 2;
  const jitter = kind === 'gold' ? 0.55 : 0.95;
  const dx = x + Math.cos(angle) * jitter;
  const dz = z + Math.sin(angle) * jitter;
  const drop: NetworkWorldDrop = {
    id: `drop_${Date.now()}_${nextDropSeq++}`,
    mapId: inst.mapData.mapId,
    kind,
    amount,
    gearTier: opts?.gearTier,
    gearPiece: opts?.gearPiece,
    upgradePlus: opts?.upgradePlus,
    x: Math.round(dx * 100) / 100,
    y: Math.round((groundHeightAt(dx, dz, inst.mapData.biome) + 0.15) * 100) / 100,
    z: Math.round(dz * 100) / 100,
    createdAt: Date.now(),
    ownerHintId: opts?.ownerHintId,
  };
  inst.drops.set(drop.id, drop);
  broadcastToMap(inst.mapData.mapId, {
    type: 'drop_spawn',
    mapId: inst.mapData.mapId,
    drop,
  });
}

function sendWorldInit(conn: ClientConn, mapId: string): void {
  const inst = mapInstances.get(mapId) ?? mapInstances.get(ACTIVE_MAP_ID)!;
  const playersInMap: NetworkPlayerState[] = [];
  let onlineTotal = 0;
  for (const c of clients.values()) {
    if (!c.player) continue;
    onlineTotal++;
    if (c.player.mapId === inst.mapData.mapId && c.id !== conn.id) {
      playersInMap.push(c.player);
    }
  }
  sendToClient(conn.ws, {
    type: 'world_init',
    selfId: conn.id,
    mapId: inst.mapData.mapId,
    serverTime: Date.now(),
    onlineTotal: Math.max(1, onlineTotal),
    players: playersInMap,
    monsters: inst.monsters.map(toNetworkMonster),
    drops: Array.from(inst.drops.values()),
    bossNextSpawnSec: Math.max(0, Math.ceil(inst.bossRespawnTimer)),
    chatHistory: chatHistory.slice(-40),
  });
}

function stepServerWorld(): void {
  const dt = SIM_DT_MS / 1000;
  const now = Date.now();
  const onlineTotal = Array.from(clients.values()).filter((c) => Boolean(c.player)).length;

  for (const inst of mapInstances.values()) {
    const mapColliders = serverMapColliders.get(inst.mapData.mapId) ?? [];
    const playersInMap: NetworkPlayerState[] = [];
    for (const c of clients.values()) {
      if (c.player && c.player.mapId === inst.mapData.mapId) {
        playersInMap.push(c.player);
      }
    }

    // Expire old world drops
    for (const [dropId, drop] of inst.drops.entries()) {
      if (now - drop.createdAt > DROP_TTL_MS) {
        inst.drops.delete(dropId);
        if (playersInMap.length > 0) {
          broadcastToMap(inst.mapData.mapId, {
            type: 'drop_removed',
            mapId: inst.mapData.mapId,
            dropId,
          });
        }
      }
    }

    // Boss respawn timer
    if (inst.bossMonster && inst.bossMonster.state === 'dead') {
      inst.bossRespawnTimer -= dt;
      if (inst.bossRespawnTimer <= 0) {
        inst.bossRespawnTimer = BOSS_RESPAWN_SEC;
        const b = inst.bossMonster;
        b.x = b.homeX;
        b.z = b.homeZ;
        b.y = b.biome === 'pharaoh_temple' ? b.homeY : groundHeightAt(b.x, b.z, b.biome);
        b.hp = b.maxHp;
        b.state = 'patrol';
        b.stateTimer = 0;
        b.targetPlayerId = null;
        b.attackCooldown = 0.6;
        b.knockX = 0;
        b.knockZ = 0;
        b.patrolTargetX = b.homeX;
        b.patrolTargetZ = b.homeZ;
        b.patrolPauseTimer = 0.9 + Math.random() * 1.2;
        b.patrolWalkTimer = 0;
        b.patrolBlockedTime = 0;
        if (playersInMap.length > 0) {
          broadcastToMap(inst.mapData.mapId, {
            type: 'monster_respawn',
            mapId: inst.mapData.mapId,
            monster: toNetworkMonster(b),
          });
        }
        emitSystemChat(`บอส ${b.stats.name} (Lv.${b.stats.level}) ปรากฏตัวใน "${inst.mapData.name}" แล้ว!`, inst.mapData.mapId);
      }
    } else if (inst.bossMonster) {
      inst.bossRespawnTimer = BOSS_RESPAWN_SEC;
    }

    // Only run active monster AI if at least one player is in this map (still track dead respawn timers)
    for (const m of inst.monsters) {
      if (m.attackCooldown > 0) {
        m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      }

      if (Math.abs(m.knockX) > 0.05 || Math.abs(m.knockZ) > 0.05) {
        m.x += m.knockX * dt;
        m.z += m.knockZ * dt;
        const damp = Math.max(0, 1 - dt * 9);
        m.knockX *= damp;
        m.knockZ *= damp;
      }

      if (m.state === 'dead') {
        m.stateTimer += dt;
        if (!m.stats.isBoss && m.stateTimer >= m.respawnSec) {
          m.x = m.homeX;
          m.z = m.homeZ;
          m.y = m.biome === 'pharaoh_temple' ? m.homeY : groundHeightAt(m.x, m.z, m.biome);
          m.hp = m.maxHp;
          m.state = 'patrol';
          m.stateTimer = 0;
          m.targetPlayerId = null;
          m.attackCooldown = 0.5;
          m.knockX = 0;
          m.knockZ = 0;
          m.patrolTargetX = m.homeX;
          m.patrolTargetZ = m.homeZ;
          m.patrolPauseTimer = 0.8 + Math.random() * 1.3;
          m.patrolWalkTimer = 0;
          m.patrolBlockedTime = 0;
          if (playersInMap.length > 0) {
            broadcastToMap(inst.mapData.mapId, {
              type: 'monster_respawn',
              mapId: inst.mapData.mapId,
              monster: toNetworkMonster(m),
            });
          }
        }
        continue;
      }

      if (playersInMap.length === 0) continue;

      // Locate nearest living player in map outside warp portal safe zones (and on same floor for Pharaoh Temple)
      let nearestPlayer: NetworkPlayerState | null = null;
      let nearestDist = Infinity;
      for (const p of playersInMap) {
        if (p.isDead) continue;
        if (m.biome === 'pharaoh_temple' && Math.abs(p.y - m.y) > 5.8) continue;
        if (
          !(m.biome === 'pharaoh_temple' && p.y < -4.5) &&
          isPlayerInsidePortalZone(p.x, p.z, inst.mapData.portals)
        ) {
          continue;
        }
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestPlayer = p;
        }
      }

      const distFromHome = Math.hypot(m.x - m.homeX, m.z - m.homeZ);
      const windupDur = m.stats.isBoss ? (m.bossSlamMode ? 0.72 : 0.55) : 0.45;
      const attackDur = m.stats.isBoss ? 0.62 : 0.5;

      if (!nearestPlayer && (m.state === 'chase' || m.state === 'windup' || m.state === 'attack')) {
        m.state = 'patrol';
        m.stateTimer = 0;
        m.targetPlayerId = null;
        m.attackHitFired = true;
      }

      let moveSpeed = 0;
      let desiredYaw = m.yaw;

      if (m.state === 'hitstun') {
        m.stateTimer -= dt;
        if (m.stateTimer <= 0) {
          m.state =
            nearestPlayer && nearestDist < m.stats.aggroRange + 2 && distFromHome < m.stats.leashRange
              ? 'chase'
              : 'patrol';
        }
      } else if (m.state === 'windup') {
        m.stateTimer += dt;
        if (nearestPlayer) {
          desiredYaw = Math.atan2(nearestPlayer.x - m.x, nearestPlayer.z - m.z);
          m.targetPlayerId = nearestPlayer.id;
        }
        if (m.stateTimer >= windupDur) {
          m.state = 'attack';
          m.stateTimer = 0;
          m.attackHitFired = false;
          m.attackCount++;
        }
      } else if (m.state === 'attack') {
        m.stateTimer += dt;
        const isRanged = m.stats.combatStyle === 'ranged';
        if (nearestPlayer) {
          desiredYaw = Math.atan2(nearestPlayer.x - m.x, nearestPlayer.z - m.z);
          m.targetPlayerId = nearestPlayer.id;
          if (!isRanged && m.stateTimer < 0.24 && nearestDist > m.stats.bodyRadius + 0.85) {
            moveSpeed = m.stats.isBoss ? 4.4 : 3.0;
          }
          if (m.stateTimer >= 0.2 && !m.attackHitFired) {
            m.attackHitFired = true;
            const reach = m.bossSlamMode ? m.stats.hitReach + 1.3 : m.stats.hitReach;
            if (nearestDist <= reach) {
              broadcastToMap(inst.mapData.mapId, {
                type: 'monster_attack',
                mapId: inst.mapData.mapId,
                monsterId: m.id,
                targetPlayerId: nearestPlayer.id,
                x: m.x,
                y: m.y,
                z: m.z,
                atk: m.stats.atk,
                level: m.stats.level,
                attackMult: m.bossSlamMode ? 1.45 : 1.0,
                isBossSlam: m.bossSlamMode,
                isRanged,
                vfxColorHex: m.stats.attackLightHex,
              });
            }
          }
        }
        if (m.stateTimer >= attackDur) {
          m.state = nearestPlayer && distFromHome < m.stats.leashRange ? 'chase' : 'patrol';
          m.stateTimer = 0;
          m.attackCooldown = m.stats.isBoss ? 1.25 : 1.05;
        }
      } else if (nearestPlayer && nearestDist < m.stats.aggroRange && distFromHome < m.stats.leashRange) {
        m.state = 'chase';
        m.targetPlayerId = nearestPlayer.id;
        let chaseDx = nearestPlayer.x - m.x;
        let chaseDz = nearestPlayer.z - m.z;
        if (m.biome === 'pharaoh_temple') {
          const playerOnDais = nearestPlayer.z < -28.0 && Math.abs(nearestPlayer.x) < 7.6;
          const monsterOnDais = m.z < -28.0 && Math.abs(m.x) < 7.6;
          const monsterAtDaisStairsX = Math.abs(m.x) <= 3.55;
          if (playerOnDais && !monsterOnDais && !monsterAtDaisStairsX) {
            const stairEntryX = Math.max(-2.7, Math.min(2.7, nearestPlayer.x));
            chaseDx = stairEntryX - m.x;
            chaseDz = -26.8 - m.z;
          } else if (!playerOnDais && monsterOnDais && !monsterAtDaisStairsX && nearestPlayer.z > -26.8) {
            const stairExitX = Math.max(-2.7, Math.min(2.7, nearestPlayer.x));
            chaseDx = stairExitX - m.x;
            chaseDz = -27.2 - m.z;
          }
        }
        desiredYaw = computeServerAvoidanceYaw(
          m,
          Math.atan2(chaseDx, chaseDz),
          mapColliders,
          m.stats.bodyRadius + 1.65,
        );
        const isRanged = m.stats.combatStyle === 'ranged';
        const stopChaseDist = isRanged
          ? m.stats.attackRange * 0.85
          : m.stats.isBoss
            ? 3.1
            : 1.75;
        if (m.holdingRange && nearestDist > stopChaseDist + 0.45) {
          m.holdingRange = false;
        } else if (!m.holdingRange && nearestDist <= stopChaseDist) {
          m.holdingRange = true;
        }
        if (nearestDist <= m.stats.attackRange && m.attackCooldown <= 0) {
          m.state = 'windup';
          m.stateTimer = 0;
          m.holdingRange = true;
          m.bossSlamMode = m.stats.isBoss && m.attackCount % 3 === 2;
        } else if (!m.holdingRange) {
          moveSpeed = m.stats.moveSpeed;
        }
      } else {
        m.state = 'patrol';
        m.holdingRange = false;
        m.targetPlayerId = null;
        if (m.patrolPauseTimer > 0) {
          m.patrolPauseTimer = Math.max(0, m.patrolPauseTimer - dt);
          desiredYaw = m.patrolAngle;
          moveSpeed = 0;
        } else {
          if (m.patrolWalkTimer <= 0) {
            pickServerPatrolTarget(m, inst.mapData.portals, mapColliders);
          }
          m.patrolWalkTimer -= dt;
          const wx = m.patrolTargetX - m.x;
          const wz = m.patrolTargetZ - m.z;
          const wpDist = Math.hypot(wx, wz);
          if (wpDist < 0.58 || m.patrolWalkTimer <= 0) {
            m.patrolPauseTimer = 1.6 + Math.random() * 2.2;
            m.patrolWalkTimer = 0;
            m.patrolAngle = m.yaw + (Math.random() - 0.5) * 0.55;
            desiredYaw = m.patrolAngle;
            moveSpeed = 0;
          } else {
            desiredYaw = computeServerAvoidanceYaw(
              m,
              Math.atan2(wx, wz),
              mapColliders,
              m.stats.bodyRadius + 1.45,
            );
            const yawErr = Math.abs(shortestAngleDiff(m.yaw, desiredYaw));
            const alignScale = Math.min(1, Math.max(0.18, Math.cos(yawErr * 0.85)));
            moveSpeed = (m.stats.isBoss ? 1.55 : 1.32) * alignScale;
          }
        }
      }

      const prevX = m.x;
      const prevZ = m.z;
      const yawRate = m.state === 'patrol' ? 4.2 : 8.5;
      m.yaw += shortestAngleDiff(m.yaw, desiredYaw) * Math.min(1, dt * yawRate);
      if (moveSpeed > 0.05) {
        m.x += Math.sin(m.yaw) * moveSpeed * dt;
        m.z += Math.cos(m.yaw) * moveSpeed * dt;
      }

      let patrolDeflected = resolveServerColliders(m, mapColliders, 3);

      // Soft separation with living players (kept inside stopChaseDist to prevent back-and-forth bouncing)
      for (const p of playersInMap) {
        if (p.isDead) continue;
        if (m.biome === 'pharaoh_temple' && Math.abs(p.y - m.y) > 4.5) continue;
        const pdx = m.x - p.x;
        const pdz = m.z - p.z;
        const pDist = Math.hypot(pdx, pdz);
        const minDist = m.stats.bodyRadius + 0.52;
        if (pDist < minDist && pDist > 0.001) {
          const push = minDist - pDist;
          m.x += (pdx / pDist) * push * 0.3;
          m.z += (pdz / pDist) * push * 0.3;
        }
      }

      // Gentle separation between patrolling monsters on the same floor so they don't overlap
      if (m.state === 'patrol') {
        for (const other of inst.monsters) {
          if (other === m || other.state === 'dead') continue;
          if (m.biome === 'pharaoh_temple' && Math.abs(other.y - m.y) > 4.5) continue;
          const odx = m.x - other.x;
          const odz = m.z - other.z;
          const oDist = Math.hypot(odx, odz);
          const minSep = (m.stats.bodyRadius + other.stats.bodyRadius) * 1.1;
          if (oDist < minSep && oDist > 0.001) {
            const push = (minSep - oDist) * 0.35;
            m.x += (odx / oDist) * push;
            m.z += (odz / oDist) * push;
          }
        }
      }

      // Keep monsters safely outside every warp portal perimeter
      for (const portal of inst.mapData.portals) {
        const kx = m.x - portal.x;
        const kz = m.z - portal.z;
        const kDist = Math.hypot(kx, kz);
        const minPortalDist = MONSTER_PORTAL_KEEP_OUT_RADIUS + m.stats.bodyRadius;
        if (kDist < minPortalDist) {
          if (kDist > 0.001) {
            m.x = portal.x + (kx / kDist) * minPortalDist;
            m.z = portal.z + (kz / kDist) * minPortalDist;
          } else {
            m.x = m.homeX;
            m.z = m.homeZ;
          }
          patrolDeflected = true;
        }
      }

      if (m.biome === 'pharaoh_temple') {
        if (m.x < -23.8) {
          m.x = -23.8;
          patrolDeflected = true;
        } else if (m.x > 23.8) {
          m.x = 23.8;
          patrolDeflected = true;
        }
        const minZ = -37.2;
        if (m.z < minZ) {
          m.z = minZ;
          patrolDeflected = true;
        } else if (m.z > 38.4) {
          m.z = 38.4;
          patrolDeflected = true;
        }
        if (m.y < m.homeY + 0.24 && m.z <= -28.05 && m.z >= -29.8 && Math.abs(m.x) > 3.75 && Math.abs(m.x) < 7.75) {
          m.z = -28.0;
          patrolDeflected = true;
        }
        if (resolveServerColliders(m, mapColliders, 2)) {
          patrolDeflected = true;
        }
        m.y = computeServerPharaohY(m);
      } else {
        const rDist = Math.hypot(m.x, m.z);
        const maxR = Math.max(18, m.playableRadius - 3.5);
        if (rDist > maxR) {
          const s = maxR / rDist;
          m.x *= s;
          m.z *= s;
          patrolDeflected = true;
        }
        if (resolveServerColliders(m, mapColliders, 2)) {
          patrolDeflected = true;
        }
        m.y = groundHeightAt(m.x, m.z, m.biome);
      }

      if (m.state === 'patrol') {
        const moved = Math.hypot(m.x - prevX, m.z - prevZ);
        if (moveSpeed > 0.35 && moved < moveSpeed * dt * 0.25) {
          m.patrolBlockedTime += dt;
        } else {
          m.patrolBlockedTime = Math.max(0, m.patrolBlockedTime - dt * 2.5);
        }
        if (patrolDeflected || m.patrolBlockedTime > 0.4) {
          m.patrolBlockedTime = 0;
          m.patrolPauseTimer = 0.75 + Math.random() * 0.65;
          pickServerPatrolTarget(m, inst.mapData.portals, mapColliders, m.yaw);
        }
      } else {
        m.patrolBlockedTime = 0;
      }
    }

    if (playersInMap.length > 0) {
      broadcastToMap(inst.mapData.mapId, {
        type: 'world_tick',
        mapId: inst.mapData.mapId,
        serverTime: now,
        onlineTotal,
        players: playersInMap,
        monsters: inst.monsters.map(toNetworkMonster),
        bossNextSpawnSec: Math.max(0, Math.ceil(inst.bossRespawnTimer)),
      });
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const onlinePlayers = Array.from(clients.values()).filter((c) => Boolean(c.player)).length;
    res.json({ ok: true, onlinePlayers, maps: mapInstances.size });
  });

  app.use('/models', (req, res, next) => {
    if (req.path.endsWith('.glb')) {
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    next();
  });

  const publicDir = path.resolve(__dirname, 'public');
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        setHeaders(res, filePath) {
          if (filePath.endsWith('.glb') || filePath.endsWith('.webp') || filePath.endsWith('.jpg')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    if (fs.existsSync(publicDir)) {
      app.use(
        express.static(publicDir, {
          maxAge: '7d',
          fallthrough: true,
          setHeaders(res, filePath) {
            if (filePath.endsWith('.glb')) {
              res.setHeader('Content-Type', 'model/gltf-binary');
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.webp') || filePath.endsWith('.jpg')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  // Keep HTTP sockets open past upstream Cloud Run/GCP LB idle timeouts to avoid mid-stream resets
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 300_000;
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const connId = `p_${Date.now().toString(36)}_${nextPlayerSeq++}`;
    const conn: ClientConn = {
      id: connId,
      ws,
      player: null,
      lastChatAt: 0,
    };
    clients.set(connId, conn);

    ws.on('message', (rawBuf) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(rawBuf.toString()) as ClientToServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        sendToClient(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
        return;
      }

      if (msg.type === 'join_world') {
        const cleanPlayer = sanitizePlayerState(connId, msg.player ?? {});
        const firstJoin = !conn.player;
        conn.player = cleanPlayer;
        sendWorldInit(conn, cleanPlayer.mapId);
        if (firstJoin) {
          emitSystemChat(
            `อัศวิน ${cleanPlayer.name} (Lv.${cleanPlayer.level}) เข้าสู่โลกแห่งเอเธอร์แล้ว`,
            cleanPlayer.mapId,
          );
        }
        return;
      }

      if (!conn.player) return;

      if (msg.type === 'switch_map') {
        const prevMapId = conn.player.mapId;
        const nextMapId = WORLD_MAPS_REGISTRY[msg.mapId] ? msg.mapId : ACTIVE_MAP_ID;
        if (prevMapId !== nextMapId) {
          broadcastToMap(prevMapId, { type: 'player_left', playerId: conn.id }, conn.id);
        }
        conn.player.mapId = nextMapId;
        conn.player.x = clampFinite(msg.x, 0, -400, 400);
        conn.player.y = clampFinite(msg.y, 0, -40, 200);
        conn.player.z = clampFinite(msg.z, 12, -400, 400);
        conn.player.yaw = clampFinite(msg.yaw, Math.PI, -Math.PI * 4, Math.PI * 4);
        sendWorldInit(conn, nextMapId);
        return;
      }

      if (msg.type === 'player_state') {
        conn.player = sanitizePlayerState(conn.id, msg.player ?? {}, conn.player.mapId);
        return;
      }

      if (msg.type === 'player_action') {
        const action = typeof msg.action === 'string' ? msg.action.slice(0, 24) : '';
        if (!action) return;
        broadcastToMap(
          conn.player.mapId,
          {
            type: 'player_event',
            playerId: conn.id,
            action,
            comboStep: typeof msg.comboStep === 'number' && Number.isFinite(msg.comboStep) ? msg.comboStep : undefined,
            skillSlot: typeof msg.skillSlot === 'number' && Number.isFinite(msg.skillSlot) ? msg.skillSlot : undefined,
            skillId: typeof msg.skillId === 'string' ? msg.skillId.slice(0, 32) : undefined,
            aimYaw:
              typeof msg.aimYaw === 'number' && Number.isFinite(msg.aimYaw)
                ? clampFinite(msg.aimYaw, conn.player.yaw, -Math.PI * 4, Math.PI * 4)
                : undefined,
            targetX:
              typeof msg.targetX === 'number' && Number.isFinite(msg.targetX)
                ? clampFinite(msg.targetX, conn.player.x, -400, 400)
                : undefined,
            targetY:
              typeof msg.targetY === 'number' && Number.isFinite(msg.targetY)
                ? clampFinite(msg.targetY, conn.player.y, -40, 200)
                : undefined,
            targetZ:
              typeof msg.targetZ === 'number' && Number.isFinite(msg.targetZ)
                ? clampFinite(msg.targetZ, conn.player.z, -400, 400)
                : undefined,
            isSlideCombo: typeof msg.isSlideCombo === 'boolean' ? msg.isSlideCombo : undefined,
            toSeraphic: typeof msg.toSeraphic === 'boolean' ? msg.toSeraphic : undefined,
          },
          conn.id,
        );
        return;
      }

      if (msg.type === 'crystal_hit') {
        const inst = mapInstances.get(msg.mapId || conn.player.mapId);
        if (!inst) return;
        const idx = typeof msg.crystalIdx === 'number' ? Math.floor(msg.crystalIdx) : -1;
        if (idx < 0 || idx >= Math.max(24, inst.mapData.crystalCoords.length)) return;
        const dirX = clampFinite(msg.dirX, 0, -1, 1);
        const dirZ = clampFinite(msg.dirZ, 1, -1, 1);
        const tintHex =
          typeof msg.tintHex === 'number' && Number.isFinite(msg.tintHex)
            ? Math.max(0, Math.min(0xffffff, Math.floor(msg.tintHex)))
            : 0x7ef9ff;
        broadcastToMap(
          inst.mapData.mapId,
          {
            type: 'crystal_hit',
            mapId: inst.mapData.mapId,
            playerId: conn.id,
            crystalIdx: idx,
            dirX,
            dirZ,
            tintHex,
          },
          conn.id,
        );
        return;
      }

      if (msg.type === 'monster_hit') {
        const inst = mapInstances.get(msg.mapId || conn.player.mapId);
        if (!inst) return;
        const m = inst.monsters.find((mob) => mob.id === msg.monsterId);
        if (!m || m.state === 'dead') return;

        const dmg = Math.max(1, Math.min(250000, Math.round(clampFinite(msg.damage, 1, 1, 250000))));
        m.hp = Math.max(0, m.hp - dmg);
        m.knockX = 0;
        m.knockZ = 0;
        m.targetPlayerId = conn.id;

        const killed = m.hp <= 0;
        if (killed) {
          m.state = 'dead';
          m.stateTimer = 0;
          m.targetPlayerId = null;

          // Spawn authoritative shared world drops on kill!
          const goldAmount = m.stats.isBoss ? 110 + m.stats.level * 5 : 14 + m.stats.level * 2;
          spawnDropOnMap(inst, 'gold', goldAmount, m.x, m.z, { ownerHintId: conn.id });

          if (m.stats.isBoss) {
            spawnDropOnMap(inst, 'boss_core', 1, m.x, m.z, { ownerHintId: conn.id });
            spawnDropOnMap(inst, 'exp_potion', 1, m.x, m.z, { ownerHintId: conn.id });
            const bossQuestRoll = Math.random();
            const questKind =
              bossQuestRoll < 0.38 ? 'ancient_key' : bossQuestRoll < 0.72 ? 'magic_scroll' : 'mana_shard';
            spawnDropOnMap(inst, questKind, 1, m.x, m.z, { ownerHintId: conn.id });
          } else {
            spawnDropOnMap(inst, 'beast_trophy', 1, m.x, m.z, { ownerHintId: conn.id });
            if (Math.random() < 0.36) {
              spawnDropOnMap(inst, 'hp_potion', 1, m.x, m.z, { ownerHintId: conn.id });
            }
            if (Math.random() < 0.24) {
              spawnDropOnMap(inst, 'exp_potion', 1, m.x, m.z, { ownerHintId: conn.id });
            }
            const questRoll = Math.random();
            if (questRoll < 0.36) {
              const questKind =
                questRoll < 0.12 ? 'ancient_key' : questRoll < 0.24 ? 'magic_scroll' : 'mana_shard';
              spawnDropOnMap(inst, questKind, 1, m.x, m.z, { ownerHintId: conn.id });
            }
          }

          const stoneDrops = rollUpgradeStoneDrops(m.stats.isBoss);
          for (const stoneKind of stoneDrops) {
            spawnDropOnMap(inst, stoneKind, 1, m.x, m.z, { ownerHintId: conn.id });
            if (stoneKind === 'upgrade_stone_super') {
              emitSystemChat(
                `[ดรอปตำนาน!] ${conn.player.name} พิชิต ${m.stats.name} Lv.${m.stats.level} ดรอป หินซุปเปอร์!`,
                inst.mapData.mapId,
              );
            } else if (stoneKind === 'upgrade_stone_high') {
              emitSystemChat(
                `[แรร์ดรอป] ${conn.player.name} พิชิต ${m.stats.name} Lv.${m.stats.level} ดรอป หินสกัดระดับสูง!`,
                inst.mapData.mapId,
              );
            }
          }

          const pieceDrop = rollGearPieceDropForMonsterLevel(m.stats.level, m.stats.isBoss);
          if (pieceDrop) {
            spawnDropOnMap(inst, 'gear_piece', 1, m.x, m.z, {
              gearTier: pieceDrop.tier,
              gearPiece: pieceDrop.piece,
              upgradePlus: pieceDrop.upgradePlus,
              ownerHintId: conn.id,
            });
            const def = ARMOR_SET_DEFS[pieceDrop.tier];
            emitSystemChat(
              `[แรร์ดรอป] ${conn.player.name} พิชิต ${m.stats.name} Lv.${m.stats.level} ดรอปชิ้นส่วน ${def.shortName} +${pieceDrop.upgradePlus} (Lv.${def.requiredLevel}+) ลงบนพื้น!`,
              inst.mapData.mapId,
            );
          } else if (m.stats.isBoss) {
            emitSystemChat(
              `[ปราบบอส] ${conn.player.name} และสหายพิชิตบอส ${m.stats.name} Lv.${m.stats.level} สำเร็จ!`,
              inst.mapData.mapId,
            );
          }
        } else if (m.state !== 'attack' && (!m.stats.isBoss || Math.random() < 0.32)) {
          m.state = 'hitstun';
          m.stateTimer = m.stats.isBoss ? 0.14 : 0.24;
        }

        broadcastToMap(inst.mapData.mapId, {
          type: 'monster_hit_ack',
          mapId: inst.mapData.mapId,
          monsterId: m.id,
          attackerId: conn.id,
          damage: dmg,
          isCrit: Boolean(msg.isCrit),
          hp: m.hp,
          maxHp: m.maxHp,
          killed,
          xpReward: killed ? m.stats.xpReward : undefined,
        });
        return;
      }

      if (msg.type === 'pickup_drop') {
        const inst = mapInstances.get(msg.mapId || conn.player.mapId);
        if (!inst) return;
        const drop = inst.drops.get(msg.dropId);
        if (!drop) return;
        const dist = Math.hypot(drop.x - conn.player.x, drop.z - conn.player.z);
        if (dist > 6.5) return;
        inst.drops.delete(msg.dropId);
        broadcastToMap(inst.mapData.mapId, {
          type: 'drop_removed',
          mapId: inst.mapData.mapId,
          dropId: drop.id,
          claimedById: conn.id,
        });
        return;
      }

      if (msg.type === 'chat_send') {
        const now = Date.now();
        if (now - conn.lastChatAt < 350) return;
        const rawText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 160) : '';
        const text = censorChatMessage(rawText);
        if (!text) return;
        const channel: ChatChannel =
          VALID_CHAT_CHANNELS.has(msg.channel) && msg.channel !== 'system'
            ? msg.channel
            : 'world';
        const isGm = Boolean(conn.player.isGm || msg.isGm);
        conn.lastChatAt = now;
        pushChatMessage(
          {
            id: `chat_${now}_${nextChatSeq++}`,
            channel,
            senderId: conn.id,
            senderName: conn.player.name,
            senderLevel: conn.player.level,
            ...(isGm ? { isGm: true } : {}),
            mapId: conn.player.mapId,
            text,
            createdAt: now,
          },
          conn.player.mapId,
        );
      }
    });

    ws.on('close', () => {
      const prevPlayer = conn.player;
      clients.delete(connId);
      if (prevPlayer) {
        broadcastToMap(prevPlayer.mapId, { type: 'player_left', playerId: connId });
      }
    });
  });

  setInterval(stepServerWorld, SIM_DT_MS);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Aetherknight Server] Running on http://0.0.0.0:${PORT} (ws path /ws)`);
  });
}

startServer().catch((err) => {
  console.error('[Aetherknight Server] Fatal startup error:', err);
  process.exit(1);
});
