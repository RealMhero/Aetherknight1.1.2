import type { MonsterKind } from './progression';
import { getPharaohOutgoingStairSide, PHARAOH_FLOOR_SPACING } from './world/pharaohTemple';

export interface PharaohFloorSpawnConfig {
  floorIdx: 0 | 1 | 2 | 3;
  floorLabel: string;
  baseY: number;
  kind: MonsterKind;
  targetCount: number;
  minSpacing: number;
  respawnSec: number;
  minDistFromBoss?: number;
}

export interface PharaohSpawnSpot {
  floorIdx: 0 | 1 | 2 | 3;
  kind: MonsterKind;
  x: number;
  y: number;
  z: number;
  respawnSec: number;
}

/**
 * Centralized Pharaoh Temple spawn & boss skill tuning.
 * All counts, spacing minimums, respawn timers, and Lv.60 boss skills live here.
 */
export const PHARAOH_FLOOR_SPAWN_CONFIGS: readonly PharaohFloorSpawnConfig[] = [
  {
    floorIdx: 0,
    floorLabel: 'ชั้น 1',
    baseY: 0,
    kind: 'lv51_pharaoh_guard',
    targetCount: 10,
    minSpacing: 4.6,
    respawnSec: 12,
  },
  {
    floorIdx: 1,
    floorLabel: 'ชั้น 2',
    baseY: -PHARAOH_FLOOR_SPACING,
    kind: 'lv54_pharaoh_warden',
    targetCount: 12,
    minSpacing: 4.5,
    respawnSec: 13,
  },
  {
    floorIdx: 2,
    floorLabel: 'ชั้น 3',
    baseY: -PHARAOH_FLOOR_SPACING * 2,
    kind: 'lv57_pharaoh_champion',
    targetCount: 16,
    minSpacing: 4.0,
    respawnSec: 14,
  },
  {
    floorIdx: 3,
    floorLabel: 'ชั้น 4',
    baseY: -PHARAOH_FLOOR_SPACING * 3,
    kind: 'lv57_pharaoh_champion',
    targetCount: 6,
    minSpacing: 4.8,
    respawnSec: 14,
    minDistFromBoss: 19.5,
  },
];

/**
 * Floor 4 Pharaoh Statue sits at (0, -35.32, -36.6) facing +Z (yaw = 0),
 * altar at (0, -35.32, -31.5), and dais steps end at z = -26.8.
 * Spawning Boss Lv.60 at (0, -36, -24.0) facing +Z places it cleanly in front
 * of the statue/dais with zero collision or overlap.
 */
export const PHARAOH_BOSS_CONFIG = {
  kind: 'lv60_pharaoh_boss' as MonsterKind,
  name: 'มหาเทพฟาโรผู้พิทักษ์',
  level: 60,
  floorIdx: 3 as const,
  x: 0,
  y: -PHARAOH_FLOOR_SPACING * 3,
  z: -24.0,
  yaw: 0,
  respawnSec: 300,
  skills: {
    aoeSlam: {
      cooldownSec: 7.5,
      windupSec: 1.05,
      attackSec: 0.72,
      radius: 6.8,
      damageMult: 1.75,
      colorHex: 0xf59e0b,
    },
    energyWave: {
      cooldownSec: 10.5,
      windupSec: 0.92,
      attackSec: 0.64,
      range: 19.5,
      width: 2.3,
      speed: 25.0,
      damageMult: 1.55,
      colorHex: 0xff5a1f,
    },
  },
} as const;

const COLONNADE_XS = [-14.0, -7.2, 7.2, 14.0] as const;
const COLONNADE_ZS = [-20, -10, 0, 10, 20, 30] as const;
const PIER_ZS = [-30, -20, -10, 0, 10, 20, 30] as const;
const BENCH_ZS = [-18.0, -14.2, -10.4, -6.6, 8.0, 11.8, 15.6, 19.4] as const;
const CANDELABRA_ZS = [-19.5, -7.8, 6.2, 18.2] as const;
const INNER_BRAZIER_ZS = [-22, -12, -2, 8, 18, 28] as const;
const OUTER_BRAZIER_ZS = [-16, 4, 24] as const;

function isSafePharaohMonsterPoint(
  floorIdx: 0 | 1 | 2 | 3,
  x: number,
  z: number,
  minDistFromBoss?: number,
): boolean {
  // Stay strictly inside main hall walkable bounds [-24.5, +24.5] x [-34.5, +39.0]
  if (Math.abs(x) > 24.0 || z < -34.0 || z > 38.5) return false;

  // Keep clear of North Sanctuary dais, steps, altar & Pharaoh statue
  if (z <= -25.0 && Math.abs(x) <= 9.2) return false;

  // Keep clear of Floor 1 South warp portal safe zone (0, 36.8) or basement South centerpiece brazier (0, 37.2)
  if (floorIdx === 0) {
    if (Math.hypot(x, z - 36.8) < 13.8) return false;
  } else {
    if (Math.hypot(x, z - 37.2) < 3.6) return false;
  }

  // Keep clear of side wall archways leading into East/West stairwells
  const outgoingSide = getPharaohOutgoingStairSide(floorIdx);
  const incomingSide = floorIdx > 0 ? getPharaohOutgoingStairSide(floorIdx - 1) : null;
  for (const side of [outgoingSide, incomingSide]) {
    if (side === null) continue;
    if (Math.abs(x - side * 26.5) < 4.5 && z > -14.5 && z < 20.5) {
      return false;
    }
  }

  // Keep away from Boss spawn on Floor 4 if requested
  if (minDistFromBoss && Math.hypot(x - PHARAOH_BOSS_CONFIG.x, z - PHARAOH_BOSS_CONFIG.z) < minDistFromBoss) {
    return false;
  }

  // Pillars (radius 1.02 + monster margin = 2.45)
  for (const px of COLONNADE_XS) {
    for (const pz of COLONNADE_ZS) {
      if (Math.hypot(x - px, z - pz) < 2.45) return false;
    }
  }

  // Cloister gallery piers (x = ±20.8)
  for (const side of [-1, 1] as const) {
    for (const pz of PIER_ZS) {
      if (Math.hypot(x - side * 20.8, z - pz) < 2.55) return false;
    }
  }

  // Nave benches (x = ±4.55) and candelabra (x = ±3.15)
  for (const side of [-1, 1] as const) {
    for (const bz of BENCH_ZS) {
      if (Math.abs(x - side * 4.55) < 2.15 && Math.abs(z - bz) < 1.75) return false;
    }
    for (const cz of CANDELABRA_ZS) {
      if (Math.hypot(x - side * 3.15, z - cz) < 1.85) return false;
    }
    // Scribe tables
    if (Math.hypot(x - side * 4.65, z + 21.8) < 2.3) return false;
    if (Math.hypot(x - side * 4.65, z - 4.0) < 2.3) return false;

    // Braziers & amphora / chests
    for (const bz of INNER_BRAZIER_ZS) {
      if (Math.hypot(x - side * 10.6, z - bz) < 2.0) return false;
    }
    for (const bz of OUTER_BRAZIER_ZS) {
      if (Math.hypot(x - side * 17.6, z - bz) < 2.0) return false;
    }
    if (Math.hypot(x - side * 15.6, z + 20.5) < 2.0) return false;
    if (Math.hypot(x - side * 15.6, z - 10.5) < 2.0) return false;
    if (Math.hypot(x - side * 18.2, z + 8.5) < 2.1) return false;
    if (Math.hypot(x - side * 18.2, z - 16.5) < 2.1) return false;
    if (Math.hypot(x - side * 4.4, z - 36.2) < 2.2) return false;
    if (Math.hypot(x - side * 15.8, z - 36.6) < 2.2) return false;
    if (Math.hypot(x - side * 8.4, z + 35.2) < 2.2) return false;
    if (Math.hypot(x - side * 14.4, z + 35.2) < 2.2) return false;
  }

  return true;
}

const FLOOR_CANDIDATES: Record<0 | 1 | 2 | 3, ReadonlyArray<readonly [number, number]>> = {
  // Floor 1 (Lv.51): 10 guards spread across nave, corridors, and north flanking wings (>= 4.6m apart, far from South portal)
  0: [
    [-10.6, -26.5],
    [10.6, -26.5],
    [-17.2, -26.8],
    [17.2, -26.8],
    [0.0, -21.5],
    [-10.6, -7.0],
    [10.6, -7.0],
    [0.0, -3.5],
    [-17.0, 9.8],
    [17.0, 9.8],
    [-10.6, 13.0],
    [10.6, 13.0],
  ],
  // Floor 2 (Lv.54): 12 wardens balanced across full hall with kiting corridors (>= 4.5m apart)
  1: [
    [-10.6, -26.8],
    [10.6, -26.8],
    [-17.2, -26.5],
    [17.2, -26.5],
    [0.0, -18.5],
    [-10.6, -7.2],
    [10.6, -7.2],
    [0.0, 1.5],
    [-17.0, 10.2],
    [17.0, 10.2],
    [-10.6, 22.8],
    [10.6, 22.8],
    [0.0, 22.5],
    [-16.8, 30.2],
  ],
  // Floor 3 (Lv.57): 16 champions (densest regular floor while preserving clear dodge lanes, >= 4.0m apart)
  2: [
    [-10.6, -27.2],
    [10.6, -27.2],
    [-17.2, -27.0],
    [17.2, -27.0],
    [0.0, -22.0],
    [-10.6, -16.8],
    [10.6, -16.8],
    [0.0, -10.5],
    [-17.0, -1.8],
    [17.0, -1.8],
    [-10.6, 3.0],
    [10.6, 3.0],
    [0.0, 10.5],
    [-17.0, 10.4],
    [-10.6, 23.0],
    [10.6, 23.0],
    [0.0, 26.5],
    [16.8, 30.2],
  ],
  // Floor 4 (Lv.57 escorts): 6 champions stationed in the South hall & side flanks (>= 19.5m away from Boss Lv.60!)
  3: [
    [-10.6, 3.0],
    [10.6, 3.0],
    [-17.0, 10.2],
    [17.0, 10.2],
    [-10.6, 23.2],
    [10.6, 23.2],
    [0.0, 26.8],
    [-16.8, 30.2],
  ],
};

let cachedPharaohPlan: PharaohSpawnSpot[] | null = null;

export function getPharaohMonsterSpawnPlan(): PharaohSpawnSpot[] {
  if (cachedPharaohPlan) return cachedPharaohPlan;

  const plan: PharaohSpawnSpot[] = [];
  const floorCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };

  for (const cfg of PHARAOH_FLOOR_SPAWN_CONFIGS) {
    const candidates = FLOOR_CANDIDATES[cfg.floorIdx];
    const placedOnFloor: PharaohSpawnSpot[] = [];

    for (const [cx, cz] of candidates) {
      if (placedOnFloor.length >= cfg.targetCount) break;
      if (!isSafePharaohMonsterPoint(cfg.floorIdx, cx, cz, cfg.minDistFromBoss)) {
        continue;
      }
      const overlaps = placedOnFloor.some(
        (p) => Math.hypot(p.x - cx, p.z - cz) < cfg.minSpacing,
      );
      if (overlaps) continue;

      placedOnFloor.push({
        floorIdx: cfg.floorIdx,
        kind: cfg.kind,
        x: cx,
        y: cfg.baseY,
        z: cz,
        respawnSec: cfg.respawnSec,
      });
    }

    floorCounts[cfg.floorIdx] = placedOnFloor.length;
    plan.push(...placedOnFloor);
  }

  console.info(
    `[PharaohSpawn] Initialized 4-floor spawn plan | Floor 1 (Lv.51): ${floorCounts[0]}, Floor 2 (Lv.54): ${floorCounts[1]}, Floor 3 (Lv.57): ${floorCounts[2]}, Floor 4 (Lv.57 + Boss Lv.60): ${floorCounts[3]} + 1 Boss @ (${PHARAOH_BOSS_CONFIG.x}, ${PHARAOH_BOSS_CONFIG.y}, ${PHARAOH_BOSS_CONFIG.z})`,
  );

  cachedPharaohPlan = plan;
  return plan;
}
