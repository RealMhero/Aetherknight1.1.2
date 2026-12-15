import * as THREE from 'three';
import type { WorldMapData } from '../mapData';
import type { ProceduralTexturePack } from '../textures';
import {
  getCachedMapaccGlbAsset,
  instantiateGlbProp,
  onMapaccGlbReady,
  preloadMapaccGlbModel,
} from './pharaohModels';
import { createTorchClusterController } from './torchEffect';
import type { TrackDisposableFn, WalkablePlatform, WorldCollider } from './types';

export interface PharaohTempleController {
  update: (dt: number, sceneryClock: number, freezeScenery: boolean, playerPos?: THREE.Vector3) => void;
}

export const PHARAOH_FLOOR_SPACING = 12.0;
export const PHARAOH_FLOOR_COUNT = 4;

/** Stairwell side per floor (+1 = East wing, -1 = West wing, null = bottom floor) */
export function getPharaohOutgoingStairSide(floorIdx: number): 1 | -1 | null {
  if (floorIdx === 0) return 1;
  if (floorIdx === 1) return -1;
  if (floorIdx === 2) return 1;
  return null;
}

export function getPharaohFloorIndexAtY(y: number): 0 | 1 | 2 | 3 {
  const idx = Math.min(
    PHARAOH_FLOOR_COUNT - 1,
    Math.max(0, Math.round(-y / PHARAOH_FLOOR_SPACING)),
  );
  return idx as 0 | 1 | 2 | 3;
}

function createTempleMosaicFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a89678';
  ctx.fillRect(0, 0, 512, 512);

  // Outer sandstone border bands
  ctx.fillStyle = '#8b795e';
  ctx.fillRect(0, 0, 48, 512);
  ctx.fillRect(464, 0, 48, 512);

  ctx.strokeStyle = '#4e4131';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 0, 416, 512);

  // Checkered diamond/square mosaic center runner
  const cols = 8;
  const rows = 8;
  const innerX = 56;
  const innerW = 400;
  const cellW = innerW / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = innerX + c * cellW;
      const y = r * cellH;
      const isDark = (r + c) % 2 === 0;
      ctx.fillStyle = isDark ? '#786851' : '#c6b494';
      ctx.fillRect(x + 1.5, y + 1.5, cellW - 3, cellH - 3);
      ctx.strokeStyle = 'rgba(42, 34, 24, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1.5, y + 1.5, cellW - 3, cellH - 3);
    }
  }

  // Central ornamental sandstone medallions
  for (const cy of [128, 384]) {
    ctx.save();
    ctx.translate(256, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#9b8361';
    ctx.fillRect(-38, -38, 76, 76);
    ctx.strokeStyle = '#3f3324';
    ctx.lineWidth = 4;
    ctx.strokeRect(-38, -38, 76, 76);
    ctx.fillStyle = '#d6c3a1';
    ctx.fillRect(-20, -20, 40, 40);
    ctx.restore();
  }

  // Subtle stone grain speckle
  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1800; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,220,0.08)' : 'rgba(35,28,20,0.1)';
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 9);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createTapestryTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6f553b';
  ctx.fillRect(0, 0, 256, 512);

  // Gold side trim
  ctx.fillStyle = '#b48a46';
  ctx.fillRect(14, 14, 228, 484);
  ctx.fillStyle = '#5c4630';
  ctx.fillRect(28, 28, 200, 456);

  // Inner geometric lotus/sun motif
  ctx.strokeStyle = '#d6b26a';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 46, 172, 412);

  ctx.fillStyle = '#d6b26a';
  ctx.beginPath();
  ctx.arc(128, 170, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5c4630';
  ctx.beginPath();
  ctx.arc(128, 170, 28, 0, Math.PI * 2);
  ctx.fill();

  for (let y = 255; y <= 415; y += 38) {
    ctx.fillStyle = '#b99352';
    ctx.fillRect(64, y, 128, 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildPharaohTemple(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  mapData: WorldMapData,
  colliders: WorldCollider[],
  platforms: WalkablePlatform[],
  track: TrackDisposableFn,
): PharaohTempleController {
  if (mapData.biome !== 'pharaoh_temple') {
    return {
      update: () => {},
    };
  }

  const root = new THREE.Group();
  root.name = 'PharaohTempleHall';
  scene.add(root);

  const registerWallColliders = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    radius = 1.1,
    step = 1.75,
    minY?: number,
    maxY?: number,
  ) => {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const count = Math.max(1, Math.ceil(dist / step));
    for (let i = 0; i <= count; i++) {
      const f = i / count;
      colliders.push({
        x: x1 + (x2 - x1) * f,
        z: z1 + (z2 - z1) * f,
        radius,
        minY,
        maxY,
      });
    }
  };

  // --- Shared PBR Sandstone, Wood, Brass & Flame Materials ---
  const floorTex = track(textures.castleStoneColor.clone());
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(14, 20);
  floorTex.needsUpdate = true;

  const floorBumpTex = track(textures.castleStoneBump.clone());
  floorBumpTex.wrapS = THREE.RepeatWrapping;
  floorBumpTex.wrapT = THREE.RepeatWrapping;
  floorBumpTex.repeat.set(14, 20);
  floorBumpTex.needsUpdate = true;

  const wallTex = track(textures.castleStoneColor.clone());
  wallTex.wrapS = THREE.RepeatWrapping;
  wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(4, 2);
  wallTex.needsUpdate = true;

  const floorStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      bumpMap: floorBumpTex,
      bumpScale: 0.22,
      color: 0xb7a688,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const mosaicRunnerTex = track(createTempleMosaicFloorTexture());
  const mosaicRunnerMat = track(
    new THREE.MeshStandardMaterial({
      map: mosaicRunnerTex,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.16,
      color: 0xd5c5a7,
      roughness: 0.82,
      metalness: 0.05,
    }),
  );

  const stairRunnerTex = track(mosaicRunnerTex.clone());
  stairRunnerTex.repeat.set(1, 1);
  stairRunnerTex.needsUpdate = true;
  const stairRunnerMat = track(
    new THREE.MeshStandardMaterial({
      map: stairRunnerTex,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.14,
      color: 0xe3cf9e,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const wallStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: wallTex,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.28,
      color: 0xc5b496,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );

  const trimStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.castleStoneColor,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.24,
      color: 0x9e8c6e,
      roughness: 0.82,
      metalness: 0.06,
    }),
  );

  const statueStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.stoneRockColor,
      bumpMap: textures.stoneRockBump,
      bumpScale: 0.26,
      color: 0xbda987,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const darkWoodMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.barkColor,
      bumpMap: textures.barkBump,
      bumpScale: 0.24,
      color: 0x6b4a30,
      roughness: 0.82,
      metalness: 0.05,
    }),
  );

  const terracottaMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9b5a3a,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );

  const bronzeIronMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b3026,
      roughness: 0.45,
      metalness: 0.76,
    }),
  );

  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdcb45a,
      emissive: 0x6b4810,
      emissiveIntensity: 0.28,
      roughness: 0.28,
      metalness: 0.84,
    }),
  );

  const parchmentMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6d6b5,
      roughness: 0.88,
    }),
  );

  const tapestryTex = track(createTapestryTexture());
  const tapestryMat = track(
    new THREE.MeshStandardMaterial({
      map: tapestryTex,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }),
  );

  const coalBedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff6a1a,
      emissive: 0xea580c,
      emissiveIntensity: 1.85,
      roughness: 0.45,
    }),
  );

  const flameInnerMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
    }),
  );

  const blindWindowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16120e,
      roughness: 0.95,
    }),
  );

  // --- Shared Geometries Reused Across All 4 Floors ---
  const mainFloorGeo = track(new THREE.BoxGeometry(54.0, 0.4, 85.0));
  const fullWingFloorGeo = track(new THREE.BoxGeometry(10.4, 0.4, 54.4));
  const stairSouthSlabGeo = track(new THREE.BoxGeometry(10.4, 0.4, 22.8));
  const stairNorthSlabGeo = track(new THREE.BoxGeometry(10.4, 0.4, 11.8));
  const stairEdgeTrimGeo = track(new THREE.BoxGeometry(1.8, 0.4, 23.0));
  const naveRunnerGeo = track(new THREE.PlaneGeometry(5.6, 63.0));
  const crossRunnerGeo = track(new THREE.PlaneGeometry(36.0, 3.6));
  const stairWayfinderGeo = track(new THREE.PlaneGeometry(10.5, 2.8));

  const winBackingGeo = track(new THREE.BoxGeometry(2.1, 2.5, 0.22));
  const winArchGeo = track(new THREE.CylinderGeometry(1.05, 1.05, 0.24, 12, 1, false, 0, Math.PI));
  const winFrameGeo = track(new THREE.BoxGeometry(2.45, 0.24, 0.35));

  const wingLintelGeo = track(new THREE.BoxGeometry(4.4, 2.2, 1.3));
  const archTopSpanGeo = track(new THREE.BoxGeometry(1.4, 2.3, 11.2));
  const ceilingSoffitRibGeo = track(new THREE.BoxGeometry(50.5, 0.65, 1.15));
  const wingSoffitRibGeo = track(new THREE.BoxGeometry(9.2, 0.6, 1.05));

  const archSpanGeo = track(new THREE.BoxGeometry(1.25, 1.15, 7.2));
  const balustradePostGeo = track(new THREE.BoxGeometry(0.24, 0.95, 0.24));
  const pierGeo = track(new THREE.BoxGeometry(1.5, 8.2, 2.1));
  const pierCapGeo = track(new THREE.BoxGeometry(1.8, 0.42, 2.4));
  const pierUpperExtGeo = track(new THREE.BoxGeometry(1.5, 3.3, 2.1));
  const mezzanineDeckGeo = track(new THREE.BoxGeometry(5.6, 0.45, 9.8));
  const railTopGeo = track(new THREE.BoxGeometry(0.32, 0.18, 7.9));

  const pillarBaseGeo = track(new THREE.BoxGeometry(1.75, 0.58, 1.75));
  const pillarShaftGeo = track(new THREE.BoxGeometry(1.22, 6.8, 1.22));
  const pillarFriezeGeo = track(new THREE.BoxGeometry(1.36, 0.64, 1.36));
  const pillarCapGeo = track(new THREE.BoxGeometry(1.85, 0.52, 1.85));
  const archCrossBeamGeo = track(new THREE.BoxGeometry(6.8, 0.88, 1.25));
  const archCornerBracketGeo = track(new THREE.BoxGeometry(1.4, 1.4, 1.15));
  const longBeamGeo = track(new THREE.BoxGeometry(1.12, 0.72, 51.4));

  const seatGeo = track(new THREE.BoxGeometry(2.65, 0.14, 0.62));
  const backGeo = track(new THREE.BoxGeometry(2.65, 0.54, 0.12));
  const legGeo = track(new THREE.BoxGeometry(0.16, 0.56, 0.56));

  const tableTopGeo = track(new THREE.BoxGeometry(2.2, 0.14, 1.1));
  const tableLegGeo = track(new THREE.BoxGeometry(0.14, 0.82, 0.14));
  const scrollGeo = track(new THREE.BoxGeometry(0.68, 0.04, 0.48));
  const candleBaseGeo = track(new THREE.CylinderGeometry(0.12, 0.16, 0.08, 8));
  const candleStickGeo = track(new THREE.CylinderGeometry(0.04, 0.05, 0.24, 6));
  const candleTipGeo = track(new THREE.OctahedronGeometry(0.06, 0));

  const stair1Geo = track(new THREE.BoxGeometry(8.6, 0.36, 1.25));
  const stair2Geo = track(new THREE.BoxGeometry(7.8, 0.62, 1.25));
  const daisFloorGeo = track(new THREE.BoxGeometry(15.2, 0.72, 10.6));
  const sideCurbGeo = track(new THREE.BoxGeometry(0.55, 0.65, 9.6));

  const altarBaseGeo = track(new THREE.BoxGeometry(3.2, 0.26, 1.65));
  const altarBodyGeo = track(new THREE.BoxGeometry(2.6, 0.85, 1.25));
  const altarTopGeo = track(new THREE.BoxGeometry(3.35, 0.22, 1.75));
  const altarClothGeo = track(new THREE.BoxGeometry(1.15, 0.92, 1.82));
  const chaliceGeo = track(new THREE.CylinderGeometry(0.18, 0.1, 0.34, 10));
  const altarScrollGeo = track(new THREE.BoxGeometry(0.6, 0.04, 0.42));
  const altarStickGeo = track(new THREE.CylinderGeometry(0.05, 0.08, 0.32, 6));
  const altarTipGeo = track(new THREE.OctahedronGeometry(0.07, 0));

  const bannerRodGeo = track(new THREE.CylinderGeometry(0.08, 0.08, 2.3, 8));
  const bannerGeo = track(new THREE.PlaneGeometry(1.85, 3.8));

  const statuePlinth1Geo = track(new THREE.BoxGeometry(3.8, 0.65, 2.9));
  const statuePlinth2Geo = track(new THREE.BoxGeometry(3.1, 0.72, 2.35));
  const throneSeatGeo = track(new THREE.BoxGeometry(2.35, 1.45, 1.85));
  const throneBackGeo = track(new THREE.BoxGeometry(2.45, 3.85, 0.55));
  const thighGeo = track(new THREE.BoxGeometry(0.68, 0.68, 1.35));
  const shinGeo = track(new THREE.BoxGeometry(0.58, 1.25, 0.58));
  const footGeo = track(new THREE.BoxGeometry(0.62, 0.3, 0.85));
  const armUpperGeo = track(new THREE.BoxGeometry(0.52, 1.18, 0.52));
  const forearmGeo = track(new THREE.BoxGeometry(0.46, 0.44, 1.05));
  const torsoGeo = track(new THREE.CylinderGeometry(0.95, 0.78, 1.85, 8));
  const collarGeo = track(new THREE.TorusGeometry(0.75, 0.16, 8, 16));
  const headGeo = track(new THREE.SphereGeometry(0.62, 14, 12));
  const nemesHoodGeo = track(new THREE.ConeGeometry(1.18, 1.48, 6));
  const crownBaseGeo = track(new THREE.CylinderGeometry(0.45, 0.55, 0.45, 10));
  const sunDiscGeo = track(new THREE.SphereGeometry(0.42, 12, 10));
  const beardGeo = track(new THREE.CylinderGeometry(0.1, 0.14, 0.55, 6));

  const brazierPedGeo = track(new THREE.CylinderGeometry(0.32, 0.5, 1.15, 8));
  const brazierBowlGeo = track(new THREE.CylinderGeometry(0.56, 0.24, 0.36, 10));
  const brazierCoalGeo = track(new THREE.CylinderGeometry(0.42, 0.34, 0.14, 10));

  const candBaseGeo = track(new THREE.CylinderGeometry(0.28, 0.42, 0.16, 6));
  const candStemGeo = track(new THREE.CylinderGeometry(0.05, 0.09, 1.85, 6));
  const candBarGeo = track(new THREE.BoxGeometry(0.76, 0.06, 0.08));
  const candCandleGeo = track(new THREE.CylinderGeometry(0.035, 0.04, 0.24, 6));
  const candFlameGeo = track(new THREE.OctahedronGeometry(0.055, 0));

  const torchBracketGeo = track(new THREE.BoxGeometry(0.12, 0.12, 0.45));
  const torchStickGeo = track(new THREE.CylinderGeometry(0.06, 0.04, 0.55, 6));
  const torchCupCoalGeo = track(new THREE.SphereGeometry(0.11, 8, 6));

  const amphoraProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.2, 0.02),
    new THREE.Vector2(0.36, 0.36),
    new THREE.Vector2(0.32, 0.68),
    new THREE.Vector2(0.15, 0.88),
    new THREE.Vector2(0.21, 1.02),
    new THREE.Vector2(0.16, 1.04),
  ];
  const amphoraGeo = track(new THREE.LatheGeometry(amphoraProfile, 12));

  const chestBodyGeo = track(new THREE.BoxGeometry(1.45, 0.68, 0.92));
  const chestLidGeo = track(new THREE.CylinderGeometry(0.46, 0.46, 1.45, 10, 1, false, 0, Math.PI));
  const chestBandGeo = track(new THREE.BoxGeometry(0.08, 0.72, 0.96));
  const chestClaspGeo = track(new THREE.BoxGeometry(0.18, 0.22, 0.08));

  const STAIR_STEPS = 24;
  const STAIR_Z_TOP = 10.0;
  const STAIR_Z_BOTTOM = -10.0;
  const STAIR_STEP_DEPTH = (STAIR_Z_TOP - STAIR_Z_BOTTOM) / STAIR_STEPS;
  const STAIR_STEP_DROP = PHARAOH_FLOOR_SPACING / STAIR_STEPS;
  const stairStepBlockGeo = track(new THREE.BoxGeometry(7.6, 1.2, STAIR_STEP_DEPTH + 0.14));
  const stairStepMosaicGeo = track(new THREE.BoxGeometry(4.8, 0.04, STAIR_STEP_DEPTH * 0.72));
  const stairPylonShaftGeo = track(new THREE.CylinderGeometry(0.36, 0.52, 3.6, 4));
  const stairPylonCapGeo = track(new THREE.ConeGeometry(0.38, 0.75, 4));
  const stairRailPostGeo = track(new THREE.BoxGeometry(0.24, 1.05, 0.24));
  const stairRailNorthGeo = track(new THREE.BoxGeometry(7.6, 0.22, 0.34));
  const stairRailSideGeo = track(new THREE.BoxGeometry(0.34, 0.22, 20.8));
  const stairBulkheadWallGeo = track(new THREE.BoxGeometry(8.8, 3.8, 1.0));
  const stairBulkheadBannerGeo = track(new THREE.PlaneGeometry(2.6, 2.8));
  const stairSouthBulkheadGeo = track(new THREE.BoxGeometry(8.8, 11.4, 1.0));
  const stairSouthBannerGeo = track(new THREE.PlaneGeometry(3.2, 4.2));

  const torchCluster = createTorchClusterController();
  const lightSites: Array<{ x: number; y: number; z: number; range: number; baseIntensity: number }> = [
    { x: 0, y: 4.8, z: -31.8, range: 26, baseIntensity: 18 },
  ];

  const allAccAnchors: Array<{ anchor: THREE.Group; scale: number; pedestalH: number }> = [];

  const buildFloor = (floorIdx: number) => {
    const baseY = -floorIdx * PHARAOH_FLOOR_SPACING;
    const isBasement = floorIdx > 0;
    const colMinY = baseY - 1.5;
    const colMaxY = baseY + 10.2;
    const outgoingSide = getPharaohOutgoingStairSide(floorIdx);
    const incomingSide = floorIdx > 0 ? getPharaohOutgoingStairSide(floorIdx - 1) : null;

    // --- 1. Temple Stone Floors & Central Mosaic Nave Runner ---
    const mainFloor = new THREE.Mesh(mainFloorGeo, floorStoneMat);
    mainFloor.position.set(0, baseY - 0.2, 1.5);
    mainFloor.receiveShadow = true;
    root.add(mainFloor);
    platforms.push({
      kind: 'box',
      x: 0,
      z: 1.5,
      halfW: 27.0,
      halfD: 42.5,
      cosYaw: 1,
      sinYaw: 0,
      topY: baseY,
    });

    for (const side of [-1, 1] as const) {
      if (side === outgoingSide) {
        // Wing with descending stairwell cutout strictly inside x = sx ± 3.6, z in [-10.0, +10.0]
        const southWingSlab = new THREE.Mesh(stairSouthSlabGeo, floorStoneMat);
        southWingSlab.position.set(side * 31.0, baseY - 0.2, 21.0);
        southWingSlab.receiveShadow = true;
        root.add(southWingSlab);
        platforms.push({
          kind: 'box',
          x: side * 31.0,
          z: 21.0,
          halfW: 5.2,
          halfD: 11.4,
          cosYaw: 1,
          sinYaw: 0,
          topY: baseY,
        });

        const northWingSlab = new THREE.Mesh(stairNorthSlabGeo, floorStoneMat);
        northWingSlab.position.set(side * 31.0, baseY - 0.2, -16.1);
        northWingSlab.receiveShadow = true;
        root.add(northWingSlab);
        platforms.push({
          kind: 'box',
          x: side * 31.0,
          z: -16.1,
          halfW: 5.2,
          halfD: 5.9,
          cosYaw: 1,
          sinYaw: 0,
          topY: baseY,
        });

        for (const edgeX of [side * 26.7, side * 35.3]) {
          const trimStrip = new THREE.Mesh(stairEdgeTrimGeo, floorStoneMat);
          trimStrip.position.set(edgeX, baseY - 0.2, -0.2);
          trimStrip.receiveShadow = true;
          root.add(trimStrip);
          platforms.push({
            kind: 'box',
            x: edgeX,
            z: -0.2,
            halfW: 1.15,
            halfD: 11.5,
            cosYaw: 1,
            sinYaw: 0,
            topY: baseY,
          });
        }
      } else {
        const wingFloor = new THREE.Mesh(fullWingFloorGeo, floorStoneMat);
        wingFloor.position.set(side * 31.0, baseY - 0.2, 5.0);
        wingFloor.receiveShadow = true;
        root.add(wingFloor);
        platforms.push({
          kind: 'box',
          x: side * 31.0,
          z: 5.0,
          halfW: 5.2,
          halfD: 27.2,
          cosYaw: 1,
          sinYaw: 0,
          topY: baseY,
        });
      }
    }

    const naveRunner = new THREE.Mesh(naveRunnerGeo, mosaicRunnerMat);
    naveRunner.rotation.x = -Math.PI / 2;
    naveRunner.position.set(0, baseY + 0.015, 5.5);
    naveRunner.receiveShadow = true;
    root.add(naveRunner);

    const crossRunner = new THREE.Mesh(crossRunnerGeo, mosaicRunnerMat);
    crossRunner.rotation.x = -Math.PI / 2;
    crossRunner.rotation.z = Math.PI / 2;
    crossRunner.position.set(0, baseY + 0.013, -24.0);
    crossRunner.receiveShadow = true;
    root.add(crossRunner);

    // Golden mosaic guide path leading toward the floor's descending stairwell
    if (outgoingSide !== null) {
      const stairGuide = new THREE.Mesh(stairWayfinderGeo, stairRunnerMat);
      stairGuide.rotation.x = -Math.PI / 2;
      stairGuide.position.set(outgoingSide * 25.4, baseY + 0.014, 16.0);
      stairGuide.receiveShadow = true;
      root.add(stairGuide);
    }

    // --- 2. Outer Perimeter Walls & North Sanctuary Niche ---
    const addWallSegment = (
      cx: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      addColliders = true,
    ) => {
      const resolvedH = isBasement ? 11.62 : h;
      const wall = new THREE.Mesh(track(new THREE.BoxGeometry(w, resolvedH, d)), wallStoneMat);
      wall.position.set(cx, baseY + resolvedH * 0.5, cz);
      wall.castShadow = !isBasement;
      wall.receiveShadow = true;
      root.add(wall);

      if (!isBasement) {
        const coping = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.35, 0.42, d + 0.35)), trimStoneMat);
        coping.position.set(cx, baseY + resolvedH + 0.21, cz);
        coping.castShadow = true;
        coping.receiveShadow = true;
        root.add(coping);
      }

      const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.24, 0.55, d + 0.24)), trimStoneMat);
      plinth.position.set(cx, baseY + 0.275, cz);
      plinth.receiveShadow = true;
      root.add(plinth);

      if (addColliders) {
        if (w >= d) {
          registerWallColliders(
            cx - w * 0.5 + 0.5,
            cz,
            cx + w * 0.5 - 0.5,
            cz,
            Math.max(0.95, d * 0.55),
            1.75,
            colMinY,
            colMaxY,
          );
        } else {
          registerWallColliders(
            cx,
            cz - d * 0.5 + 0.5,
            cx,
            cz + d * 0.5 - 0.5,
            Math.max(0.95, w * 0.55),
            1.75,
            colMinY,
            colMaxY,
          );
        }
      }
    };

    // North walls flanking central Sanctuary Niche
    addWallSegment(-17.0, -38.8, 19.0, 8.4, 1.5);
    addWallSegment(17.0, -38.8, 19.0, 8.4, 1.5);
    addWallSegment(0, -40.2, 16.5, 9.8, 1.5);
    addWallSegment(-7.8, -39.5, 1.4, 9.8, 2.2);
    addWallSegment(7.8, -39.5, 1.4, 9.8, 2.2);

    // Decorative arched blind windows along upper North wall
    for (const wx of [-19.5, -12.5, 12.5, 19.5]) {
      const winBacking = new THREE.Mesh(winBackingGeo, blindWindowMat);
      winBacking.position.set(wx, baseY + 5.4, -38.0);
      const winArch = new THREE.Mesh(winArchGeo, blindWindowMat);
      winArch.rotation.z = Math.PI / 2;
      winArch.rotation.y = Math.PI / 2;
      winArch.position.set(wx, baseY + 6.65, -38.0);
      const winFrame = new THREE.Mesh(winFrameGeo, trimStoneMat);
      winFrame.position.set(wx, baseY + 4.1, -37.98);
      root.add(winBacking, winArch, winFrame);
    }

    // South Rear Wall enclosing Return Portal Alcove
    addWallSegment(-15.5, 42.3, 22.0, 7.6, 1.5);
    addWallSegment(15.5, 42.3, 22.0, 7.6, 1.5);
    addWallSegment(0, 42.8, 10.4, 8.4, 1.5);

    // Outer North-Side & South-Side perimeter segments at x = ±26.5
    for (const side of [-1, 1] as const) {
      addWallSegment(side * 26.5, -30.5, 1.5, 8.2, 17.0);
      addWallSegment(side * 26.5, 37.3, 1.5, 7.8, 10.6);

      // Side Wing Outer Enclosures (x = ±35.7, z = -22..+32)
      addWallSegment(side * 35.7, 5.0, 1.4, 7.8, 54.0);
      addWallSegment(side * 31.0, -22.0, 9.8, 7.8, 1.5);
      addWallSegment(side * 31.0, 32.0, 9.8, 7.8, 1.5);

      const hasStairShaft = side === outgoingSide || side === incomingSide;
      if (!hasStairShaft) {
        // Arched dividing wall inside flat wings at z = 5.0
        addWallSegment(side * 27.8, 5.0, 2.4, 7.8, 1.3);
        addWallSegment(side * 34.2, 5.0, 2.4, 7.8, 1.3);
        const wingLintel = new THREE.Mesh(wingLintelGeo, wallStoneMat);
        wingLintel.position.set(side * 31.0, baseY + 6.7, 5.0);
        wingLintel.castShadow = !isBasement;
        root.add(wingLintel);
      }

      // Connecting arched entrance walls between main hall and wing rooms at x = ±26.5
      addWallSegment(side * 26.5, -18.5, 1.4, 8.0, 6.5);
      addWallSegment(side * 26.5, 2.0, 1.4, 8.0, 14.0);
      addWallSegment(side * 26.5, 27.5, 1.4, 8.0, 9.0);
      for (const archZ of [-10.0, 16.0]) {
        const topSpan = new THREE.Mesh(archTopSpanGeo, wallStoneMat);
        topSpan.position.set(side * 26.5, baseY + (isBasement ? 9.8 : 6.85), archZ);
        topSpan.castShadow = !isBasement;
        root.add(topSpan);
      }
    }

    // --- 2b. Basement Ceiling Soffit Ribs & Upper Clerestory Trim ---
    if (isBasement) {
      for (const rz of [-20, -10, 0, 10, 20, 30]) {
        const mainRib = new THREE.Mesh(ceilingSoffitRibGeo, trimStoneMat);
        mainRib.position.set(0, baseY + 11.35, rz);
        root.add(mainRib);

        for (const side of [-1, 1] as const) {
          // Leave ceiling open over the incoming stairwell coming down from above
          if (side === incomingSide && rz >= -10 && rz <= 10) continue;
          const wingRib = new THREE.Mesh(wingSoffitRibGeo, trimStoneMat);
          wingRib.position.set(side * 31.0, baseY + 11.35, rz);
          root.add(wingRib);
        }
      }
    }

    // --- 3. Two-Tier Cloister Gallery Arcades (West x = -20.8 & East x = +20.8) ---
    for (const side of [-1, 1] as const) {
      const gx = side * 20.8;
      const pierZs = [-30, -20, -10, 0, 10, 20, 30];
      for (let i = 0; i < pierZs.length; i++) {
        const pz = pierZs[i];
        const pier = new THREE.Mesh(pierGeo, wallStoneMat);
        pier.position.set(gx, baseY + 4.1, pz);
        pier.castShadow = !isBasement;
        pier.receiveShadow = true;
        root.add(pier);

        if (isBasement) {
          const upperExt = new THREE.Mesh(pierUpperExtGeo, wallStoneMat);
          upperExt.position.set(gx, baseY + 9.95, pz);
          root.add(upperExt);
        }

        const cap = new THREE.Mesh(pierCapGeo, trimStoneMat);
        cap.position.set(gx, baseY + 8.3, pz);
        root.add(cap);
        colliders.push({ x: gx, z: pz, radius: 1.1, minY: colMinY, maxY: colMaxY });

        if (i < pierZs.length - 1) {
          const midZ = (pz + pierZs[i + 1]) * 0.5;
          const mezzanineDeck = new THREE.Mesh(mezzanineDeckGeo, trimStoneMat);
          mezzanineDeck.position.set(side * 23.4, baseY + 4.35, midZ);
          mezzanineDeck.castShadow = !isBasement;
          mezzanineDeck.receiveShadow = true;
          root.add(mezzanineDeck);

          const topBeam = new THREE.Mesh(archSpanGeo, wallStoneMat);
          topBeam.position.set(gx, baseY + 7.7, midZ);
          topBeam.castShadow = !isBasement;
          root.add(topBeam);

          const railTop = new THREE.Mesh(railTopGeo, trimStoneMat);
          railTop.position.set(gx, baseY + 5.48, midZ);
          root.add(railTop);

          for (let b = -3; b <= 3; b++) {
            const bal = new THREE.Mesh(balustradePostGeo, trimStoneMat);
            bal.position.set(gx, baseY + 4.98, midZ + b * 1.05);
            root.add(bal);
          }
        }
      }
    }

    // --- 4. Double Colonnade of Tall Carved Sandstone Pillars & Overhead Stone Arches ---
    const colonnadeXs = [-14.0, -7.2, 7.2, 14.0];
    const colonnadeZs = [-20, -10, 0, 10, 20, 30];

    for (const px of colonnadeXs) {
      for (const pz of colonnadeZs) {
        const pBase = new THREE.Mesh(pillarBaseGeo, trimStoneMat);
        pBase.position.set(px, baseY + 0.29, pz);
        pBase.receiveShadow = true;
        pBase.castShadow = !isBasement;

        const pShaft = new THREE.Mesh(pillarShaftGeo, wallStoneMat);
        pShaft.position.set(px, baseY + 3.95, pz);
        pShaft.castShadow = !isBasement;
        pShaft.receiveShadow = true;

        const pFrieze = new THREE.Mesh(pillarFriezeGeo, trimStoneMat);
        pFrieze.position.set(px, baseY + 6.8, pz);

        const pCap = new THREE.Mesh(pillarCapGeo, trimStoneMat);
        pCap.position.set(px, baseY + 7.62, pz);
        pCap.castShadow = !isBasement;

        root.add(pBase, pShaft, pFrieze, pCap);
        colliders.push({ x: px, z: pz, radius: 1.02, minY: colMinY, maxY: colMaxY });
      }
    }

    for (const pz of colonnadeZs) {
      for (const side of [-1, 1] as const) {
        const midX = side * 10.6;
        const beam = new THREE.Mesh(archCrossBeamGeo, wallStoneMat);
        beam.position.set(midX, baseY + 8.18, pz);
        beam.castShadow = !isBasement;
        root.add(beam);

        for (const bSide of [-1, 1] as const) {
          const corbel = new THREE.Mesh(archCornerBracketGeo, trimStoneMat);
          corbel.position.set(midX + bSide * 2.55, baseY + 7.38, pz);
          corbel.rotation.z = bSide * 0.48;
          root.add(corbel);
        }
      }
    }

    for (const px of colonnadeXs) {
      const longBeam = new THREE.Mesh(longBeamGeo, trimStoneMat);
      longBeam.position.set(px, baseY + 8.24, 5.0);
      longBeam.castShadow = !isBasement;
      root.add(longBeam);
    }

    // --- 5. Nave Wooden Benches/Pews, Scribe Tables & Standing Candelabra ---
    const addBench = (bx: number, bz: number, rotY = 0) => {
      const bg = new THREE.Group();
      bg.position.set(bx, baseY, bz);
      bg.rotation.y = rotY;
      const seat = new THREE.Mesh(seatGeo, darkWoodMat);
      seat.position.set(0, 0.52, 0);
      seat.castShadow = !isBasement;
      seat.receiveShadow = true;
      const back = new THREE.Mesh(backGeo, darkWoodMat);
      back.position.set(0, 0.84, 0.24);
      back.castShadow = !isBasement;
      for (const sx of [-1.18, 1.18]) {
        const leg = new THREE.Mesh(legGeo, darkWoodMat);
        leg.position.set(sx, 0.28, 0);
        leg.castShadow = !isBasement;
        bg.add(leg);
      }
      bg.add(seat, back);
      root.add(bg);
      colliders.push({ x: bx - 0.55, z: bz, radius: 0.55, minY: colMinY, maxY: colMaxY });
      colliders.push({ x: bx + 0.55, z: bz, radius: 0.55, minY: colMinY, maxY: colMaxY });
    };

    for (const side of [-1, 1] as const) {
      for (const bz of [-18.0, -14.2, -10.4, -6.6, 8.0, 11.8, 15.6, 19.4]) {
        addBench(side * 4.55, bz, 0);
      }
    }

    const addScribeTable = (tx: number, tz: number, rotY = 0) => {
      const tg = new THREE.Group();
      tg.position.set(tx, baseY, tz);
      tg.rotation.y = rotY;
      const top = new THREE.Mesh(tableTopGeo, darkWoodMat);
      top.position.y = 0.86;
      top.castShadow = !isBasement;
      top.receiveShadow = true;
      tg.add(top);
      for (const lx of [-0.9, 0.9]) {
        for (const lz of [-0.4, 0.4]) {
          const leg = new THREE.Mesh(tableLegGeo, darkWoodMat);
          leg.position.set(lx, 0.41, lz);
          leg.castShadow = !isBasement;
          tg.add(leg);
        }
      }
      const scroll = new THREE.Mesh(scrollGeo, parchmentMat);
      scroll.position.set(-0.25, 0.95, 0.05);
      scroll.rotation.y = 0.18;
      const candleBase = new THREE.Mesh(candleBaseGeo, goldMat);
      candleBase.position.set(0.55, 0.97, -0.1);
      const candleStick = new THREE.Mesh(candleStickGeo, parchmentMat);
      candleStick.position.set(0.55, 1.12, -0.1);
      const candleTip = new THREE.Mesh(candleTipGeo, flameInnerMat);
      candleTip.position.set(0.55, 1.29, -0.1);
      tg.add(scroll, candleBase, candleStick, candleTip);
      root.add(tg);
      colliders.push({ x: tx, z: tz, radius: 0.95, minY: colMinY, maxY: colMaxY });
    };

    for (const side of [-1, 1] as const) {
      addScribeTable(side * 4.65, -21.8, 0);
      addScribeTable(side * 4.65, 4.0, 0);
      if (side !== outgoingSide && side !== incomingSide) {
        addScribeTable(side * 30.8, -14.0, side * Math.PI * 0.5);
        addScribeTable(side * 30.8, 12.5, side * Math.PI * 0.5);
      } else {
        // Place wing scribe tables cleanly near the North landing wall where stairs aren't running
        addScribeTable(side * 30.8, -18.5, side * Math.PI * 0.5);
      }
    }

    // --- 6. North Sanctuary Raised Dais, Stairs, Altar, Banners & Monumental Seated Pharaoh Statue ---
    const stair1 = new THREE.Mesh(stair1Geo, trimStoneMat);
    stair1.position.set(0, baseY + 0.14, -26.8);
    stair1.receiveShadow = true;
    root.add(stair1);
    platforms.push({
      kind: 'box',
      x: 0,
      z: -26.8,
      halfW: 4.3,
      halfD: 0.68,
      cosYaw: 1,
      sinYaw: 0,
      topY: baseY + 0.32,
    });

    const stair2 = new THREE.Mesh(stair2Geo, trimStoneMat);
    stair2.position.set(0, baseY + 0.25, -28.0);
    stair2.receiveShadow = true;
    root.add(stair2);
    platforms.push({
      kind: 'box',
      x: 0,
      z: -28.0,
      halfW: 3.9,
      halfD: 0.68,
      cosYaw: 1,
      sinYaw: 0,
      topY: baseY + 0.56,
    });

    const daisFloor = new THREE.Mesh(daisFloorGeo, wallStoneMat);
    daisFloor.position.set(0, baseY + 0.32, -33.7);
    daisFloor.receiveShadow = true;
    root.add(daisFloor);
    platforms.push({
      kind: 'box',
      x: 0,
      z: -33.7,
      halfW: 7.55,
      halfD: 5.3,
      cosYaw: 1,
      sinYaw: 0,
      topY: baseY + 0.68,
    });

    for (const side of [-1, 1] as const) {
      const sideCurb = new THREE.Mesh(sideCurbGeo, trimStoneMat);
      sideCurb.position.set(side * 7.2, baseY + 0.98, -33.6);
      root.add(sideCurb);
      registerWallColliders(side * 7.2, -29.0, side * 7.2, -38.4, 0.7, 1.5, colMinY, colMaxY);
    }

    const altarGroup = new THREE.Group();
    altarGroup.position.set(0, baseY + 0.68, -31.5);
    const altarBase = new THREE.Mesh(altarBaseGeo, trimStoneMat);
    altarBase.position.y = 0.13;
    const altarBody = new THREE.Mesh(altarBodyGeo, wallStoneMat);
    altarBody.position.y = 0.68;
    altarBody.castShadow = !isBasement;
    const altarTop = new THREE.Mesh(altarTopGeo, trimStoneMat);
    altarTop.position.y = 1.2;
    altarTop.castShadow = !isBasement;
    const altarCloth = new THREE.Mesh(altarClothGeo, tapestryMat);
    altarCloth.position.y = 0.82;
    const chalice = new THREE.Mesh(chaliceGeo, goldMat);
    chalice.position.set(0, 1.48, 0);
    const altarScroll = new THREE.Mesh(altarScrollGeo, parchmentMat);
    altarScroll.position.set(-0.75, 1.33, 0.1);
    for (const cx of [0.9, -1.1]) {
      const stick = new THREE.Mesh(altarStickGeo, goldMat);
      stick.position.set(cx, 1.47, -0.2);
      const tip = new THREE.Mesh(altarTipGeo, flameInnerMat);
      tip.position.set(cx, 1.68, -0.2);
      altarGroup.add(stick, tip);
    }
    altarGroup.add(altarBase, altarBody, altarTop, altarCloth, chalice, altarScroll);
    root.add(altarGroup);
    colliders.push({ x: -0.9, z: -31.5, radius: 1.0, minY: colMinY, maxY: colMaxY });
    colliders.push({ x: 0.9, z: -31.5, radius: 1.0, minY: colMinY, maxY: colMaxY });

    for (const side of [-1, 1] as const) {
      const bannerRod = new THREE.Mesh(bannerRodGeo, bronzeIronMat);
      bannerRod.rotation.z = Math.PI / 2;
      bannerRod.position.set(side * 5.1, baseY + 6.2, -38.9);
      const banner = new THREE.Mesh(bannerGeo, tapestryMat);
      banner.position.set(side * 5.1, baseY + 4.3, -38.9);
      root.add(bannerRod, banner);
    }

    const statueGroup = new THREE.Group();
    statueGroup.position.set(0, baseY + 0.68, -36.6);
    const statuePlinth1 = new THREE.Mesh(statuePlinth1Geo, trimStoneMat);
    statuePlinth1.position.y = 0.325;
    statuePlinth1.castShadow = !isBasement;
    statuePlinth1.receiveShadow = true;
    const statuePlinth2 = new THREE.Mesh(statuePlinth2Geo, statueStoneMat);
    statuePlinth2.position.y = 1.01;
    statuePlinth2.castShadow = !isBasement;
    const throneSeat = new THREE.Mesh(throneSeatGeo, trimStoneMat);
    throneSeat.position.set(0, 2.08, -0.15);
    throneSeat.castShadow = !isBasement;
    const throneBack = new THREE.Mesh(throneBackGeo, trimStoneMat);
    throneBack.position.set(0, 3.45, -0.9);
    throneBack.castShadow = !isBasement;

    for (const side of [-1, 1] as const) {
      const thigh = new THREE.Mesh(thighGeo, statueStoneMat);
      thigh.position.set(side * 0.5, 2.65, 0.38);
      thigh.castShadow = !isBasement;
      const shin = new THREE.Mesh(shinGeo, statueStoneMat);
      shin.position.set(side * 0.5, 2.0, 0.85);
      shin.castShadow = !isBasement;
      const foot = new THREE.Mesh(footGeo, statueStoneMat);
      foot.position.set(side * 0.5, 1.5, 0.98);
      const armUpper = new THREE.Mesh(armUpperGeo, statueStoneMat);
      armUpper.position.set(side * 1.05, 3.85, 0.05);
      armUpper.rotation.z = side * 0.14;
      armUpper.castShadow = !isBasement;
      const forearm = new THREE.Mesh(forearmGeo, statueStoneMat);
      forearm.position.set(side * 0.65, 3.3, 0.55);
      forearm.rotation.y = side * 0.55;
      forearm.castShadow = !isBasement;
      statueGroup.add(thigh, shin, foot, armUpper, forearm);
    }
    const torso = new THREE.Mesh(torsoGeo, statueStoneMat);
    torso.scale.set(1.18, 1.0, 0.76);
    torso.position.set(0, 3.82, -0.1);
    torso.castShadow = !isBasement;
    const collar = new THREE.Mesh(collarGeo, goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 4.56, 0.05);

    const head = new THREE.Mesh(headGeo, statueStoneMat);
    head.scale.set(0.9, 1.12, 0.95);
    head.position.set(0, 5.25, 0.06);
    head.castShadow = !isBasement;
    const nemesHood = new THREE.Mesh(nemesHoodGeo, statueStoneMat);
    nemesHood.position.set(0, 5.18, -0.08);
    nemesHood.scale.set(1.05, 1.0, 0.78);
    const crownBase = new THREE.Mesh(crownBaseGeo, goldMat);
    crownBase.position.set(0, 5.88, 0.08);
    const sunDisc = new THREE.Mesh(sunDiscGeo, goldMat);
    sunDisc.scale.set(1.0, 1.0, 0.48);
    sunDisc.position.set(0, 6.45, 0.08);
    const beard = new THREE.Mesh(beardGeo, goldMat);
    beard.position.set(0, 4.68, 0.55);

    statueGroup.add(
      statuePlinth1,
      statuePlinth2,
      throneSeat,
      throneBack,
      torso,
      collar,
      head,
      nemesHood,
      crownBase,
      sunDisc,
      beard,
    );
    root.add(statueGroup);
    colliders.push({ x: 0, z: -36.5, radius: 2.35, minY: colMinY, maxY: colMaxY });

    // --- 7. Glowing Fire Braziers, Standing Candelabra, Wall Torches, Amphora Jars & Treasure Chests ---
    const addStoneBrazier = (
      bx: number,
      by: number,
      bz: number,
      scale = 1.0,
      addCollider = true,
      cMinY = colMinY,
      cMaxY = colMaxY,
    ) => {
      const bg = new THREE.Group();
      bg.position.set(bx, by, bz);
      bg.scale.setScalar(scale);

      const ped = new THREE.Mesh(brazierPedGeo, trimStoneMat);
      ped.position.y = 0.575;
      ped.castShadow = !isBasement;
      const bowl = new THREE.Mesh(brazierBowlGeo, bronzeIronMat);
      bowl.position.y = 1.28;
      bowl.castShadow = !isBasement;
      const coalBed = new THREE.Mesh(brazierCoalGeo, coalBedMat);
      coalBed.position.y = 1.44;

      bg.add(ped, bowl, coalBed);
      root.add(bg);

      if (addCollider) {
        colliders.push({ x: bx, z: bz, radius: 0.68 * scale, minY: cMinY, maxY: cMaxY });
      }
      torchCluster.addSite({
        x: bx,
        y: by + 1.44 * scale,
        z: bz,
        scale: 1.08 * scale,
        range: 16,
        baseIntensity: 13.5,
      });
      lightSites.push({
        x: bx,
        y: by + 2.35 * scale,
        z: bz,
        range: 16,
        baseIntensity: 13.5,
      });
    };

    for (const side of [-1, 1] as const) {
      addStoneBrazier(side * 5.6, baseY + 0.68, -29.2, 1.05);
      addStoneBrazier(side * 5.6, baseY + 0.68, -34.2, 1.05);

      for (const bz of [-22, -12, -2, 8, 18, 28]) {
        addStoneBrazier(side * 10.6, baseY, bz, 0.96);
      }
      for (const bz of [-16, 4, 24]) {
        addStoneBrazier(side * 17.6, baseY, bz, 0.96);
      }
      addStoneBrazier(side * 4.4, baseY, 36.2, 1.02);
      addStoneBrazier(side * 15.8, baseY, 36.6, 1.0);
      addStoneBrazier(side * 8.4, baseY, -35.2, 0.95);
      addStoneBrazier(side * 14.4, baseY, -35.2, 0.95);

      if (side !== outgoingSide && side !== incomingSide) {
        addStoneBrazier(side * 29.2, baseY, -11.2, 0.95);
        addStoneBrazier(side * 29.2, baseY, -4.8, 0.95);
      }
      if (side === outgoingSide) {
        addStoneBrazier(side * 33.6, baseY, 17.6, 0.9);
        addStoneBrazier(side * 29.6, baseY, 22.8, 0.95);
      } else {
        addStoneBrazier(side * 29.2, baseY, 16.4, 0.95);
        addStoneBrazier(side * 29.2, baseY, 22.6, 0.95);
      }
    }

    // Centerpiece obelisk brazier in South Alcove on basement floors (where there is no warp portal)
    if (isBasement) {
      addStoneBrazier(0, baseY, 37.2, 1.18);
    }

    const addCandelabrum = (cx: number, cz: number) => {
      const cg = new THREE.Group();
      cg.position.set(cx, baseY, cz);
      const base = new THREE.Mesh(candBaseGeo, bronzeIronMat);
      base.position.y = 0.08;
      const stem = new THREE.Mesh(candStemGeo, bronzeIronMat);
      stem.position.y = 1.0;
      const bar = new THREE.Mesh(candBarGeo, bronzeIronMat);
      bar.position.y = 1.88;
      cg.add(base, stem, bar);
      for (const ox of [-0.32, 0, 0.32]) {
        const candle = new THREE.Mesh(candCandleGeo, parchmentMat);
        candle.position.set(ox, 2.02, 0);
        const flame = new THREE.Mesh(candFlameGeo, flameInnerMat);
        flame.position.set(ox, 2.18, 0);
        cg.add(candle, flame);
      }
      root.add(cg);
      colliders.push({ x: cx, z: cz, radius: 0.42, minY: colMinY, maxY: colMaxY });
    };

    for (const side of [-1, 1] as const) {
      for (const cz of [-19.5, -7.8, 6.2, 18.2]) {
        addCandelabrum(side * 3.15, cz);
      }
    }

    const addWallTorch = (tx: number, ty: number, tz: number, dirX: number, dirZ: number) => {
      const tg = new THREE.Group();
      tg.position.set(tx, ty, tz);
      const yaw = Math.atan2(dirX, dirZ);
      tg.rotation.y = yaw;
      const bracket = new THREE.Mesh(torchBracketGeo, bronzeIronMat);
      bracket.position.set(0, 0, 0.2);
      const stick = new THREE.Mesh(torchStickGeo, darkWoodMat);
      stick.position.set(0, 0.22, 0.38);
      stick.rotation.x = 0.25;
      const coalTip = new THREE.Mesh(torchCupCoalGeo, coalBedMat);
      coalTip.position.set(0, 0.46, 0.45);
      tg.add(bracket, stick, coalTip);
      root.add(tg);
      torchCluster.addSite({
        x: tx + Math.sin(yaw) * 0.45,
        y: ty + 0.46,
        z: tz + Math.cos(yaw) * 0.45,
        scale: 0.72,
        range: 22,
        baseIntensity: 18,
      });
      lightSites.push({
        x: tx + dirX * 0.75,
        y: ty + 0.75,
        z: tz + dirZ * 0.75,
        range: 22,
        baseIntensity: 18,
      });
    };

    for (const side of [-1, 1] as const) {
      for (const tz of [-24, -12, 0, 12, 24]) {
        addWallTorch(side * 20.0, baseY + 2.8, tz, -side, 0);
        addWallTorch(side * 34.6, baseY + 2.8, tz, -side, 0);
      }
      for (const tx of [-15, -10, 10, 15]) {
        addWallTorch(tx, baseY + 3.1, -37.9, 0, 1);
        addWallTorch(tx, baseY + 3.1, 41.45, 0, -1);
      }
    }

    const addAmphoraCluster = (ax: number, az: number, count = 2) => {
      for (let i = 0; i < count; i++) {
        const ox = i === 0 ? 0 : i % 2 === 0 ? -0.52 : 0.52;
        const oz = i === 0 ? 0 : 0.35;
        const jar = new THREE.Mesh(amphoraGeo, terracottaMat);
        const sc = i === 0 ? 1.05 : 0.82;
        jar.position.set(ax + ox, baseY, az + oz);
        jar.scale.setScalar(sc);
        jar.castShadow = !isBasement;
        jar.receiveShadow = true;
        root.add(jar);
      }
      colliders.push({ x: ax, z: az, radius: 0.68, minY: colMinY, maxY: colMaxY });
    };

    const addTreasureChest = (cx: number, cz: number, rotY = 0) => {
      const cg = new THREE.Group();
      cg.position.set(cx, baseY, cz);
      cg.rotation.y = rotY;
      const body = new THREE.Mesh(chestBodyGeo, darkWoodMat);
      body.position.y = 0.34;
      body.castShadow = !isBasement;
      const lid = new THREE.Mesh(chestLidGeo, darkWoodMat);
      lid.rotation.z = Math.PI / 2;
      lid.position.y = 0.68;
      lid.castShadow = !isBasement;
      for (const bx of [-0.52, 0, 0.52]) {
        const band = new THREE.Mesh(chestBandGeo, bronzeIronMat);
        band.position.set(bx, 0.36, 0);
        cg.add(band);
      }
      const clasp = new THREE.Mesh(chestClaspGeo, goldMat);
      clasp.position.set(0, 0.66, 0.48);
      cg.add(body, lid, clasp);
      root.add(cg);
      colliders.push({ x: cx, z: cz, radius: 0.85, minY: colMinY, maxY: colMaxY });
    };

    for (const side of [-1, 1] as const) {
      addAmphoraCluster(side * 15.6, -20.5, 3);
      addAmphoraCluster(side * 15.6, 10.5, 2);
      addAmphoraCluster(side * 33.4, -18.5, 3);
      addAmphoraCluster(side * 33.4, 27.5, 3);
      addTreasureChest(side * 18.2, -8.5, -side * Math.PI * 0.5);
      addTreasureChest(side * 18.2, 16.5, -side * Math.PI * 0.5);
      if (side !== outgoingSide && side !== incomingSide) {
        addTreasureChest(side * 33.2, -3.5, -side * Math.PI * 0.5);
      }
      addTreasureChest(side * 33.2, 19.5, -side * Math.PI * 0.5);
    }

    // --- 7b. Descending Basement Stairwell (Continuous Ramp + 24 Sandstone Steps, Pylons & Railings) ---
    if (outgoingSide !== null) {
      const sx = outgoingSide * 31.0;

      // Twin sandstone obelisks & flanking braziers wide outside the stairwell entrance
      for (const pSide of [-1, 1] as const) {
        const px = sx + pSide * 3.45;
        const pylonShaft = new THREE.Mesh(stairPylonShaftGeo, trimStoneMat);
        pylonShaft.position.set(px, baseY + 1.8, STAIR_Z_TOP + 0.8);
        pylonShaft.rotation.y = Math.PI / 4;
        pylonShaft.castShadow = !isBasement;
        const pylonCap = new THREE.Mesh(stairPylonCapGeo, goldMat);
        pylonCap.position.set(px, baseY + 3.95, STAIR_Z_TOP + 0.8);
        pylonCap.rotation.y = Math.PI / 4;
        root.add(pylonShaft, pylonCap);
        colliders.push({ x: px, z: STAIR_Z_TOP + 0.8, radius: 0.45, minY: colMinY, maxY: colMaxY });
      }
      addStoneBrazier(sx - 3.45, baseY, STAIR_Z_TOP + 2.6, 0.85, true, colMinY, colMaxY);
      addStoneBrazier(sx + 3.45, baseY, STAIR_Z_TOP + 2.6, 0.85, true, colMinY, colMaxY);

      // Balustrade railing along North pit edge (z = -10.65) & North-Arch pit edge (x = outgoingSide * 27.05)
      const railNorthTop = new THREE.Mesh(stairRailNorthGeo, trimStoneMat);
      railNorthTop.position.set(sx, baseY + 1.0, -10.65);
      root.add(railNorthTop);
      for (let rx = -3.0; rx <= 3.0; rx += 1.5) {
        const post = new THREE.Mesh(stairRailPostGeo, trimStoneMat);
        post.position.set(sx + rx, baseY + 0.5, -10.65);
        root.add(post);
      }
      registerWallColliders(sx - 3.6, -10.65, sx + 3.6, -10.65, 0.48, 1.2, baseY - 0.85, colMaxY);

      const hallRailX = outgoingSide * 27.05;
      const railSideTop = new THREE.Mesh(stairRailSideGeo, trimStoneMat);
      railSideTop.position.set(hallRailX, baseY + 1.0, -0.3);
      root.add(railSideTop);
      for (let rz = -10.0; rz <= 9.6; rz += 2.45) {
        const post = new THREE.Mesh(stairRailPostGeo, trimStoneMat);
        post.position.set(hallRailX, baseY + 0.5, rz);
        root.add(post);
      }
      // Strictly cover the North Archway pit edge on upper floor; lower stair & wall section stay unobstructed
      registerWallColliders(hallRailX, -10.65, hallRailX, -4.6, 0.38, 1.2, baseY - 0.65, colMaxY);

      // Single continuous smooth ramp platform for glitch-free climbing up & down
      platforms.push({
        kind: 'box',
        x: sx,
        z: 0,
        halfW: 4.2,
        halfD: 10.4,
        cosYaw: 1,
        sinYaw: 0,
        topY: baseY,
        slopeZ: {
          zStart: STAIR_Z_TOP,
          yStart: baseY,
          zEnd: STAIR_Z_BOTTOM,
          yEnd: baseY - PHARAOH_FLOOR_SPACING,
        },
      });

      // 24 visual sandstone steps aligned flush along the continuous ramp
      for (let s = 0; s < STAIR_STEPS; s++) {
        const stepTopY = baseY - (s + 0.5) * STAIR_STEP_DROP;
        const stepCz = STAIR_Z_TOP - (s + 0.5) * STAIR_STEP_DEPTH;

        const stepMesh = new THREE.Mesh(stairStepBlockGeo, trimStoneMat);
        stepMesh.position.set(sx, stepTopY - 0.6, stepCz);
        stepMesh.receiveShadow = true;
        root.add(stepMesh);

        if (s % 2 === 0) {
          const runnerStrip = new THREE.Mesh(stairStepMosaicGeo, stairRunnerMat);
          runnerStrip.position.set(sx, stepTopY + 0.015, stepCz);
          runnerStrip.receiveShadow = true;
          root.add(runnerStrip);
        }

        // Wide side shaft guard colliders scoped to each step elevation so stairs stay 6.2m wide & smooth
        for (const wallSide of [-1, 1] as const) {
          colliders.push({
            x: sx + wallSide * 3.95,
            z: stepCz,
            radius: 0.42,
            minY: stepTopY - 1.2,
            maxY: stepTopY + 6.5,
          });
        }

        // Wall torches stepping down the stairwell shaft
        if (s === 3 || s === 9 || s === 15 || s === 21) {
          addWallTorch(outgoingSide * 34.85, stepTopY + 2.5, stepCz, -outgoingSide, 0);
        }
      }
    }

    // --- 7c. Under-Stair Retaining Bulkheads on Floor Below Incoming Stairs ---
    if (incomingSide !== null) {
      const ix = incomingSide * 31.0;

      // Low bulkhead near bottom landing (z = -1.2): overhead stairs sit at +5.28m (soffit +4.08m),
      // so maxY = baseY + 3.2m keeps stair walking 100% unobstructed while sealing the under-stair wedge.
      const bulkheadZ = -1.2;
      const bulkhead = new THREE.Mesh(stairBulkheadWallGeo, wallStoneMat);
      bulkhead.position.set(ix, baseY + 1.9, bulkheadZ);
      bulkhead.receiveShadow = true;
      root.add(bulkhead);

      const bhBanner = new THREE.Mesh(stairBulkheadBannerGeo, tapestryMat);
      bhBanner.position.set(ix, baseY + 2.0, bulkheadZ - 0.52);
      bhBanner.rotation.y = Math.PI;
      root.add(bhBanner);

      registerWallColliders(
        ix - 4.2,
        bulkheadZ,
        ix + 4.2,
        bulkheadZ,
        0.75,
        1.4,
        colMinY,
        baseY + 3.2,
      );

      // Full-height retaining bulkhead closing the South Wing room (z = +9.6) under the stair head
      const southBulkheadZ = 9.6;
      const southBulkhead = new THREE.Mesh(stairSouthBulkheadGeo, wallStoneMat);
      southBulkhead.position.set(ix, baseY + 5.7, southBulkheadZ);
      southBulkhead.receiveShadow = true;
      root.add(southBulkhead);

      const southBanner = new THREE.Mesh(stairSouthBannerGeo, tapestryMat);
      southBanner.position.set(ix, baseY + 3.6, southBulkheadZ + 0.52);
      root.add(southBanner);

      registerWallColliders(
        ix - 4.2,
        southBulkheadZ,
        ix + 4.2,
        southBulkheadZ,
        0.75,
        1.4,
        colMinY,
        baseY + 8.5,
      );
    }

    // --- 8. Mount Carved Architectural Props & Relics from mapacc-v1.glb ---
    const accPlacements: Array<{
      x: number;
      z: number;
      rotY: number;
      scale: number;
      pedestalW: number;
      pedestalH: number;
      pedestalD: number;
      colliderRadius: number;
    }> = [
      {
        x: -11.4,
        z: -36.0,
        rotY: 0,
        scale: 3.4,
        pedestalW: 5.2,
        pedestalH: 0.45,
        pedestalD: 1.7,
        colliderRadius: 2.0,
      },
      {
        x: 11.4,
        z: -36.0,
        rotY: 0,
        scale: 3.4,
        pedestalW: 5.2,
        pedestalH: 0.45,
        pedestalD: 1.7,
        colliderRadius: 2.0,
      },
    ];

    if (outgoingSide !== -1 && incomingSide !== -1) {
      accPlacements.push({
        x: -31.8,
        z: -8.0,
        rotY: Math.PI * 0.5,
        scale: 2.8,
        pedestalW: 4.4,
        pedestalH: 0.42,
        pedestalD: 1.5,
        colliderRadius: 1.7,
      });
    }
    if (outgoingSide !== 1 && incomingSide !== 1) {
      accPlacements.push({
        x: 31.8,
        z: -8.0,
        rotY: -Math.PI * 0.5,
        scale: 2.8,
        pedestalW: 4.4,
        pedestalH: 0.42,
        pedestalD: 1.5,
        colliderRadius: 1.7,
      });
    }

    accPlacements.push(
      {
        x: -31.8,
        z: 19.5,
        rotY: Math.PI * 0.5,
        scale: 2.4,
        pedestalW: 3.8,
        pedestalH: 0.38,
        pedestalD: 1.4,
        colliderRadius: 1.5,
      },
      {
        x: 31.8,
        z: 19.5,
        rotY: -Math.PI * 0.5,
        scale: 2.4,
        pedestalW: 3.8,
        pedestalH: 0.38,
        pedestalD: 1.4,
        colliderRadius: 1.5,
      },
    );

    for (const cfg of accPlacements) {
      const anchor = new THREE.Group();
      anchor.position.set(cfg.x, baseY, cfg.z);
      anchor.rotation.y = cfg.rotY;
      root.add(anchor);

      const plinth = new THREE.Mesh(
        track(new THREE.BoxGeometry(cfg.pedestalW, cfg.pedestalH, cfg.pedestalD)),
        trimStoneMat,
      );
      plinth.position.y = cfg.pedestalH * 0.5;
      plinth.castShadow = !isBasement;
      plinth.receiveShadow = true;
      anchor.add(plinth);
      colliders.push({ x: cfg.x, z: cfg.z, radius: cfg.colliderRadius, minY: colMinY, maxY: colMaxY });
      allAccAnchors.push({ anchor, scale: cfg.scale, pedestalH: cfg.pedestalH });
    }
  };

  for (let floorIdx = 0; floorIdx < PHARAOH_FLOOR_COUNT; floorIdx++) {
    buildFloor(floorIdx);
  }
  torchCluster.finalize(root, textures, track, { enablePointLights: false });

  let accMounted = false;
  let disposed = false;
  let unsubAccReady: (() => void) | null = null;
  const mountMapaccProps = () => {
    if (disposed || accMounted) return;
    const asset = getCachedMapaccGlbAsset();
    if (!asset) return;
    accMounted = true;
    for (let i = 0; i < allAccAnchors.length; i++) {
      const entry = allAccAnchors[i];
      const propGroup = instantiateGlbProp(asset, track, {
        tintHex: 0xefe0c2,
        roughness: 0.72,
        metalness: 0.08,
        envMapIntensity: 1.05,
        emissiveHex: 0x3b2a16,
        emissiveIntensity: 0.14,
        castShadow: false,
        receiveShadow: true,
      });
      propGroup.position.y = entry.pedestalH;
      propGroup.scale.setScalar(entry.scale);
      entry.anchor.add(propGroup);
    }
  };

  if (getCachedMapaccGlbAsset()) {
    mountMapaccProps();
  } else {
    void preloadMapaccGlbModel();
    unsubAccReady = onMapaccGlbReady(() => {
      mountMapaccProps();
    });
  }

  // --- 9. Pooled Warm Torch PointLights (fixed 9-light budget, 3D floor-aware tracking) ---
  const sanctuaryLight = new THREE.PointLight(0xffb454, 24, 34, 1.4);
  sanctuaryLight.position.set(0, 5.2, -32.2);
  sanctuaryLight.castShadow = false;
  root.add(sanctuaryLight);

  const pooledLights: Array<{ light: THREE.PointLight; baseIntensity: number }> = [];
  for (let i = 0; i < 8; i++) {
    const l = new THREE.PointLight(0xffa94d, 18, 24, 1.55);
    l.castShadow = false;
    l.position.set(0, 2.6, -24 + i * 8);
    root.add(l);
    pooledLights.push({ light: l, baseIntensity: 18 });
  }

  const siteScores = new Float32Array(lightSites.length);
  const topIndices = new Int16Array(pooledLights.length);

  track({
    dispose: () => {
      disposed = true;
      unsubAccReady?.();
      unsubAccReady = null;
      scene.remove(root);
    },
  });

  return {
    update: (_dt: number, sceneryClock: number, freezeScenery: boolean, playerPos?: THREE.Vector3) => {
      torchCluster.update(sceneryClock, freezeScenery, playerPos);
      if (!freezeScenery) {
        sanctuaryLight.intensity = 17.5 + Math.sin(sceneryClock * 6.2) * 1.6;
      }

      if (playerPos) {
        const clampedFloorIdx = Math.min(
          PHARAOH_FLOOR_COUNT - 1,
          Math.max(0, Math.round(-playerPos.y / PHARAOH_FLOOR_SPACING)),
        );
        sanctuaryLight.position.set(0, -clampedFloorIdx * PHARAOH_FLOOR_SPACING + 5.2, -32.2);
      }

      if (playerPos && lightSites.length > 1) {
        const px = playerPos.x;
        const py = playerPos.y + 1.5;
        const pz = playerPos.z;
        for (let s = 1; s < lightSites.length; s++) {
          const dx = lightSites[s].x - px;
          const dy = lightSites[s].y - py;
          const dz = lightSites[s].z - pz;
          siteScores[s] = dx * dx + dy * dy * 2.8 + dz * dz;
        }
        for (let k = 0; k < pooledLights.length; k++) {
          let bestIdx = -1;
          let bestDist = Infinity;
          for (let s = 1; s < lightSites.length; s++) {
            let alreadyPicked = false;
            for (let prev = 0; prev < k; prev++) {
              if (topIndices[prev] === s) {
                alreadyPicked = true;
                break;
              }
            }
            if (!alreadyPicked && siteScores[s] < bestDist) {
              bestDist = siteScores[s];
              bestIdx = s;
            }
          }
          if (bestIdx >= 0) {
            topIndices[k] = bestIdx;
            const site = lightSites[bestIdx];
            const pl = pooledLights[k];
            pl.light.position.set(site.x, site.y, site.z);
            pl.light.distance = site.range;
            pl.baseIntensity = site.baseIntensity;
            pl.light.intensity = site.baseIntensity * (0.93 + Math.sin(sceneryClock * 8.4 + k * 1.7) * 0.07);
          }
        }
      }
    },
  };
}
