import * as THREE from 'three';
import { DEFAULT_WORLD_MAP, type MapBiome, type WorldMapData } from '../mapData';
import type { QualityLevel } from '../settings';
import { groundHeightAt } from '../terrain';
import type { ProceduralTexturePack } from '../textures';
import { buildFoliageAndRocks, type FoliageAndRocksController } from './foliageAndRocks';
import { preloadPharaohWorldModels } from './pharaohModels';
import { buildPharaohTemple, type PharaohTempleController } from './pharaohTemple';
import { buildPortalsAndLandmarks, type PortalsAndLandmarksController } from './portalsAndLandmarks';
import { buildShrineAndCastle, type ShrineAndCastleController } from './shrineAndCastle';
import { buildSkyAndClouds, type SkyAndCloudsController } from './skyAndClouds';
import { preloadTreeGlbModel } from './treeModel';
import {
  type FantasyWorld,
  type InteractiveCrystal,
  type MiningOreRuntime,
  seededRand,
  type WalkablePlatform,
  type WorldCollider,
} from './types';
import { buildWorldVfx, type WorldVfxController } from './vfxParticles';

export type {
  FantasyWorld,
  InteractiveCrystal,
  MiningOreRuntime,
  PortalRuntime,
  SparkParticle,
  WalkablePlatform,
  WorldCollider,
} from './types';

function assembleFantasyWorld(
  scene: THREE.Scene,
  biome: MapBiome,
  colliders: WorldCollider[],
  platforms: WalkablePlatform[],
  crystals: InteractiveCrystal[],
  sky: SkyAndCloudsController,
  foliage: FoliageAndRocksController,
  shrineAndCastle: ShrineAndCastleController,
  pharaohTemple: PharaohTempleController,
  portalsAndLandmarks: PortalsAndLandmarksController,
  vfx: WorldVfxController,
  addedObjects: THREE.Object3D[],
  disposables: Array<{ dispose: () => void }>,
  isSoftwareGl: boolean,
  isMobile: boolean,
): FantasyWorld {
  const surfaceHeightAt = (x: number, z: number, currentFootY = 999): number => {
    let h = biome === 'pharaoh_temple' ? -46 : groundHeightAt(x, z, biome);
    const maxStepUp = 0.74;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (p.kind === 'cylinder') {
        if (p.topY > currentFootY + maxStepUp) continue;
        const dx = x - p.x;
        const dz = z - p.z;
        const r = p.radius ?? 0;
        if (dx * dx + dz * dz <= r * r && p.topY > h) {
          h = p.topY;
        }
      } else {
        const dx = x - p.x;
        const dz = z - p.z;
        const cosY = p.cosYaw ?? 1;
        const sinY = p.sinYaw ?? 0;
        const localX = dx * cosY - dz * sinY;
        const localZ = dx * sinY + dz * cosY;
        if (Math.abs(localX) > (p.halfW ?? 0) || Math.abs(localZ) > (p.halfD ?? 0)) continue;
        let resolvedY = p.topY;
        let allowedStepUp = maxStepUp;
        if (p.slopeZ) {
          const span = p.slopeZ.zStart - p.slopeZ.zEnd;
          const t =
            Math.abs(span) > 0.0001
              ? Math.max(0, Math.min(1, (p.slopeZ.zStart - z) / span))
              : 0;
          resolvedY = p.slopeZ.yStart + (p.slopeZ.yEnd - p.slopeZ.yStart) * t;
          allowedStepUp = 1.25;
        }
        if (resolvedY <= currentFootY + allowedStepUp && resolvedY > h) {
          h = resolvedY;
        }
      }
    }
    return h;
  };

  let sceneryClock = 0;

  return {
    colliders,
    crystals,
    portals: portalsAndLandmarks.portals,
    miningOres: portalsAndLandmarks.miningOres,
    skyMaterial: sky.skyMaterial,
    surfaceHeightAt,
    spawnPunchSparks: vfx.spawnPunchSparks,
    spawnSlamShockwave: vfx.spawnSlamShockwave,
    setAtmosphere: (mode: 'day' | 'twilight') => {
      sky.setAtmosphere(mode);
      vfx.setAtmosphere(mode);
    },
    setQuality: (quality: QualityLevel) => {
      const shadowsEnabled = !isSoftwareGl;
      foliage.setQuality(quality, shadowsEnabled, isMobile);
      vfx.setQuality(quality, isMobile);
    },
    update: (dt: number, _elapsed: number, freezeScenery = false, playerPos?: THREE.Vector3) => {
      if (!freezeScenery) {
        sceneryClock += dt;
      }
      foliage.update(sceneryClock);
      sky.update(sceneryClock);
      shrineAndCastle.update(dt, sceneryClock, freezeScenery);
      pharaohTemple.update(dt, sceneryClock, freezeScenery, playerPos);
      portalsAndLandmarks.update(dt, sceneryClock, playerPos, freezeScenery);
      vfx.update(dt, sceneryClock, freezeScenery, isMobile);
    },
    dispose: () => {
      for (let i = 0; i < addedObjects.length; i++) {
        scene.remove(addedObjects[i]);
      }
      addedObjects.length = 0;
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function createFantasyWorld(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
  isMobile = false,
  mapData: WorldMapData = DEFAULT_WORLD_MAP,
): FantasyWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const addedObjects: THREE.Object3D[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const captureAdded = <T>(fn: () => T): T => {
    const before = new Set(scene.children);
    const res = fn();
    for (let i = 0; i < scene.children.length; i++) {
      if (!before.has(scene.children[i])) {
        addedObjects.push(scene.children[i]);
      }
    }
    return res;
  };

  const colliders: WorldCollider[] = [];
  const platforms: WalkablePlatform[] = [];
  const crystals: InteractiveCrystal[] = [];
  const rand = seededRand(202607);

  const sky = captureAdded(() => buildSkyAndClouds(scene, isSoftwareGl, track, mapData.biome));
  const foliage = captureAdded(() => buildFoliageAndRocks(scene, textures, mapData, colliders, rand, track));
  const shrineAndCastle = captureAdded(() =>
    buildShrineAndCastle(scene, textures, mapData, colliders, platforms, crystals, track),
  );
  const pharaohTemple = captureAdded(() =>
    buildPharaohTemple(scene, textures, mapData, colliders, platforms, track),
  );
  const portalsAndLandmarks = captureAdded(() =>
    buildPortalsAndLandmarks(scene, textures, mapData, colliders, platforms, track),
  );
  const vfx = captureAdded(() => buildWorldVfx(scene, textures, rand, track, mapData.biome));

  return assembleFantasyWorld(
    scene,
    mapData.biome,
    colliders,
    platforms,
    crystals,
    sky,
    foliage,
    shrineAndCastle,
    pharaohTemple,
    portalsAndLandmarks,
    vfx,
    addedObjects,
    disposables,
    isSoftwareGl,
    isMobile,
  );
}

export async function createFantasyWorldAsync(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
  isMobile: boolean,
  mapData: WorldMapData,
  yieldFrame: () => Promise<void>,
  onStep?: (label: string) => void,
): Promise<FantasyWorld> {
  const disposables: Array<{ dispose: () => void }> = [];
  const addedObjects: THREE.Object3D[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const captureAdded = <T>(fn: () => T): T => {
    const before = new Set(scene.children);
    const res = fn();
    for (let i = 0; i < scene.children.length; i++) {
      if (!before.has(scene.children[i])) {
        addedObjects.push(scene.children[i]);
      }
    }
    return res;
  };

  const colliders: WorldCollider[] = [];
  const platforms: WalkablePlatform[] = [];
  const crystals: InteractiveCrystal[] = [];
  const rand = seededRand(202607);

  onStep?.(`กำลังสร้างบรรยากาศและท้องฟ้าของ "${mapData.name}"...`);
  const sky = captureAdded(() => buildSkyAndClouds(scene, isSoftwareGl, track, mapData.biome));
  await yieldFrame();

  onStep?.('กำลังจัดวางป่าไม้และก้อนหินตามพิกัดแผนที่...');
  if (mapData.biome === 'heaven_forest' || mapData.biome === 'village' || mapData.biome === 'ghost_wasteland') {
    await preloadTreeGlbModel();
  }
  if (mapData.biome === 'ghost_wasteland' || mapData.biome === 'pharaoh_temple') {
    await preloadPharaohWorldModels();
  }
  const foliage = captureAdded(() => buildFoliageAndRocks(scene, textures, mapData, colliders, rand, track));
  await yieldFrame();

  onStep?.('กำลังสร้างเทวสถานและสิ่งก่อสร้าง...');
  const shrineAndCastle = captureAdded(() =>
    buildShrineAndCastle(scene, textures, mapData, colliders, platforms, crystals, track),
  );
  const pharaohTemple = captureAdded(() =>
    buildPharaohTemple(scene, textures, mapData, colliders, platforms, track),
  );
  await yieldFrame();

  onStep?.('กำลังเปิดประตูวาปและแลนด์มาร์ก...');
  const portalsAndLandmarks = captureAdded(() =>
    buildPortalsAndLandmarks(scene, textures, mapData, colliders, platforms, track),
  );
  await yieldFrame();

  onStep?.('กำลังเตรียมเอฟเฟกต์แสงวิญญาณและแรงกระแทก...');
  const vfx = captureAdded(() => buildWorldVfx(scene, textures, rand, track, mapData.biome));

  return assembleFantasyWorld(
    scene,
    mapData.biome,
    colliders,
    platforms,
    crystals,
    sky,
    foliage,
    shrineAndCastle,
    pharaohTemple,
    portalsAndLandmarks,
    vfx,
    addedObjects,
    disposables,
    isSoftwareGl,
    isMobile,
  );
}
