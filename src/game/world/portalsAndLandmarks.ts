import * as THREE from 'three';
import type { LandmarkDef, PortalDef, WorldMapData } from '../mapData';
import { createBannerNameplateTexture } from '../nameplateRenderer';
import { groundHeightAt } from '../terrain';
import type { ProceduralTexturePack } from '../textures';
import {
  getCachedMapfaloGlbAsset,
  instantiateGlbProp,
  onMapfaloGlbReady,
  preloadMapfaloGlbModel,
} from './pharaohModels';
import { createTorchClusterController, type TorchClusterController } from './torchEffect';
import type {
  MiningOreRuntime,
  PortalRuntime,
  TrackDisposableFn,
  WalkablePlatform,
  WorldCollider,
} from './types';

export interface PortalsAndLandmarksController {
  portals: PortalRuntime[];
  miningOres: MiningOreRuntime[];
  update: (dt: number, sceneryClock: number, playerPos?: THREE.Vector3, freezeScenery?: boolean) => void;
}

function localToWorldXZ(
  originX: number,
  originZ: number,
  rotY: number,
  lx: number,
  lz: number,
): [number, number] {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [originX + lx * cos + lz * sin, originZ - lx * sin + lz * cos];
}

function createFloatingLabelTexture(
  title: string,
  accentHex: string,
  subtitle?: string,
  variant: 'npc' | 'portal' | 'monster' = 'npc',
): { texture: THREE.CanvasTexture; aspectRatio: number; dispose: () => void } {
  const banner = createBannerNameplateTexture({
    text: title,
    subtitle,
    variant,
    accentHex,
  });
  return {
    texture: banner.texture,
    aspectRatio: banner.worldWidth / Math.max(0.01, banner.worldHeight),
    dispose: banner.dispose,
  };
}

function createPortalVortexTexture(accentHexStr: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  ctx.clearRect(0, 0, 512, 512);

  // Soft outer radial aura
  const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 246);
  bg.addColorStop(0.0, '#ffffff');
  bg.addColorStop(0.18, '#e0f2fe');
  bg.addColorStop(0.48, accentHexStr);
  bg.addColorStop(0.82, `${accentHexStr}55`);
  bg.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Swirling dimensional spiral arms
  ctx.save();
  ctx.translate(cx, cy);
  for (let arm = 0; arm < 6; arm++) {
    ctx.save();
    ctx.rotate((arm / 6) * Math.PI * 2);
    ctx.beginPath();
    for (let t = 0; t <= 48; t++) {
      const f = t / 48;
      const r = 16 + f * 212;
      const ang = f * Math.PI * 2.15;
      const px = Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = arm % 2 === 0 ? 'rgba(255,255,255,0.72)' : `${accentHexStr}cc`;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // Outer celestial runic ring ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 212, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 196, Math.sin(a) * 196);
    ctx.lineTo(Math.cos(a) * 222, Math.sin(a) * 222);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFountainWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 250);
  grad.addColorStop(0.0, '#e0f2fe');
  grad.addColorStop(0.28, '#38bdf8');
  grad.addColorStop(0.68, '#0284c7');
  grad.addColorStop(1.0, '#0c4a6e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric water caustic rings
  for (let r = 46; r <= 230; r += 36) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SightCullEntry {
  group: THREE.Group;
  x: number;
  z: number;
  cullDistSq: number;
}

interface FountainAnimator {
  group: THREE.Group;
  x: number;
  z: number;
  mainCrystal: THREE.Mesh;
  innerCore: THREE.Mesh;
  goldHalo: THREE.Mesh;
  cyanHalo: THREE.Mesh;
  rippleRing: THREE.Mesh;
  waterMesh: THREE.Mesh;
  satellites: THREE.Mesh[];
  particles: THREE.Points;
  particleBase: Float32Array;
}

interface PortalSpinnerEntry {
  group: THREE.Group;
  x: number;
  z: number;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  vortexDisc: THREE.Mesh;
  innerDisc: THREE.Mesh;
  groundHalo: THREE.Mesh;
  finials: THREE.Mesh[];
  particles: THREE.Points;
  particleBase: Float32Array;
}

export function buildPortalsAndLandmarks(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  mapData: WorldMapData,
  colliders: WorldCollider[],
  platforms: WalkablePlatform[],
  track: TrackDisposableFn,
): PortalsAndLandmarksController {
  const biome = mapData.biome;

  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.castleStoneColor,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.28,
      color:
        biome === 'demon_cave'
          ? 0x452d31
          : biome === 'ghost_wasteland'
            ? 0x524c66
            : biome === 'pharaoh_temple'
              ? 0xb5a384
              : 0xaab4b0,
      roughness: 0.85,
      metalness: 0.08,
    }),
  );

  const woodMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.barkColor,
      color: 0x6f4a2e,
      roughness: 0.88,
    }),
  );

  const plasterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6dcc6,
      roughness: 0.86,
    }),
  );

  const timberMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.barkColor,
      color: 0x4b2e1b,
      roughness: 0.88,
    }),
  );

  const roofMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.castleStoneColor,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.24,
      color: 0x7a2b24,
      roughness: 0.78,
      metalness: 0.06,
    }),
  );

  const slateMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.castleStoneColor,
      color: 0x3b4252,
      roughness: 0.76,
      metalness: 0.14,
    }),
  );

  const windowGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.55,
      roughness: 0.25,
    }),
  );

  const darkRockMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.stoneRockColor,
      bumpMap: textures.stoneRockBump,
      bumpScale: 0.58,
      color: 0x4a3d42,
      roughness: 0.92,
      metalness: 0.06,
    }),
  );

  const mountainCliffMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.stoneRockColor,
      bumpMap: textures.stoneRockBump,
      bumpScale: 0.62,
      color: 0x595257,
      roughness: 0.93,
      metalness: 0.04,
    }),
  );

  const ironMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262933,
      roughness: 0.42,
      metalness: 0.82,
    }),
  );

  const lanternGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x2dd4bf,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );

  const coalEmberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff6b1a,
      emissive: 0xea580c,
      emissiveIntensity: 1.9,
      roughness: 0.42,
    }),
  );

  const fountainAnimators: FountainAnimator[] = [];
  const portalSpinners: PortalSpinnerEntry[] = [];
  const portals: PortalRuntime[] = [];
  const miningOres: MiningOreRuntime[] = [];
  const sightEntries: SightCullEntry[] = [];
  const torchCluster = createTorchClusterController();

  for (const lm of mapData.landmarks) {
    buildSingleLandmark(
      scene,
      textures,
      lm,
      biome,
      colliders,
      platforms,
      track,
      fountainAnimators,
      miningOres,
      sightEntries,
      torchCluster,
      {
        stoneMat,
        woodMat,
        timberMat,
        plasterMat,
        roofMat,
        slateMat,
        windowGlowMat,
        darkRockMat,
        mountainCliffMat,
        ironMat,
        lanternGlowMat,
        coalEmberMat,
      },
    );
  }

  // Grounded Biome Standing Torches (Medieval Village, Heaven Forest, Demon Cave, Ghost Wasteland)
  const biomeTorchCoords: Array<[number, number, number]> =
    biome === 'village'
      ? [
          [-6.4, -6.4, 0.95],
          [6.4, -6.4, 0.95],
          [-6.4, 6.4, 0.95],
          [6.4, 6.4, 0.95],
          [-4.4, -14.0, 0.92],
          [4.4, -14.0, 0.92],
          [-4.4, -24.5, 0.95],
          [4.4, -24.5, 0.95],
          [-4.6, 20.0, 0.92],
          [4.6, 20.0, 0.92],
          [-4.4, 38.0, 0.92],
          [4.4, 38.0, 0.92],
        ]
      : biome === 'heaven_forest'
        ? [
            [-4.8, -28.0, 0.98],
            [4.8, -28.0, 0.98],
            [-6.4, -34.0, 1.0],
            [6.4, -34.0, 1.0],
            [-4.4, 38.0, 0.95],
            [4.4, 38.0, 0.95],
            [-24.0, -32.0, 0.92],
            [24.0, -32.0, 0.92],
          ]
        : biome === 'demon_cave'
          ? [
              [-4.4, 32.0, 1.0],
              [4.4, 32.0, 1.0],
              [-6.5, 16.0, 1.02],
              [6.5, 16.0, 1.02],
              [-6.5, -6.0, 1.02],
              [6.5, -6.0, 1.02],
              [-6.8, -26.0, 1.1],
              [6.8, -26.0, 1.1],
              [-6.8, -38.0, 1.1],
              [6.8, -38.0, 1.1],
            ]
          : biome === 'ghost_wasteland'
            ? [
                [-4.4, 32.0, 0.96],
                [4.4, 32.0, 0.96],
                [-5.8, 18.0, 0.96],
                [5.8, 18.0, 0.96],
                [-5.8, -10.0, 0.96],
                [5.8, -10.0, 0.96],
                [-6.4, -28.0, 1.02],
                [6.4, -28.0, 1.02],
              ]
            : [];

  if (biomeTorchCoords.length > 0) {
    const plinthGeo = track(new THREE.CylinderGeometry(0.46, 0.58, 0.9, 6));
    const standPostGeo = track(new THREE.CylinderGeometry(0.2, 0.32, 2.35, 6));
    const standBowlGeo = track(new THREE.CylinderGeometry(0.46, 0.22, 0.36, 8));
    const standCoalGeo = track(new THREE.CylinderGeometry(0.35, 0.28, 0.12, 8));
    const torchRoot = new THREE.Group();
    scene.add(torchRoot);
    track({
      dispose: () => {
        scene.remove(torchRoot);
      },
    });

    for (let i = 0; i < biomeTorchCoords.length; i++) {
      const [tx, tz, sc] = biomeTorchCoords[i];
      const ty = groundHeightAt(tx, tz, biome);
      const tg = new THREE.Group();
      tg.position.set(tx, ty, tz);
      tg.scale.setScalar(sc);

      const plinth = new THREE.Mesh(plinthGeo, biome === 'demon_cave' ? darkRockMat : stoneMat);
      plinth.position.y = 0.05;
      plinth.receiveShadow = true;

      const post = new THREE.Mesh(
        standPostGeo,
        biome === 'village' ? timberMat : biome === 'demon_cave' ? darkRockMat : stoneMat,
      );
      post.position.y = 1.32;
      post.castShadow = true;

      const bowl = new THREE.Mesh(standBowlGeo, ironMat);
      bowl.position.y = 2.58;
      bowl.castShadow = true;

      const coal = new THREE.Mesh(standCoalGeo, coalEmberMat);
      coal.position.y = 2.74;

      tg.add(plinth, post, bowl, coal);
      torchRoot.add(tg);
      colliders.push({ x: tx, z: tz, radius: 0.48 * sc });

      torchCluster.addSite({
        x: tx,
        y: ty + 2.74 * sc,
        z: tz,
        scale: 1.02 * sc,
        range: biome === 'demon_cave' ? 20 : 17,
        baseIntensity: biome === 'demon_cave' ? 14 : 11,
      });
    }
  }

  if (biome === 'demon_cave') {
    const caveCeilingMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.stoneRockColor,
        color: 0x1e1318,
        roughness: 0.95,
        side: THREE.BackSide,
      }),
    );
    const domeGeo = track(new THREE.SphereGeometry(96, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48));
    const dome = new THREE.Mesh(domeGeo, caveCeilingMat);
    dome.position.y = -4;
    scene.add(dome);
  }

  for (const pDef of mapData.portals) {
    const pRuntime = buildPortalGate(
      scene,
      textures,
      pDef,
      biome,
      colliders,
      track,
      stoneMat,
      portalSpinners,
    );
    portals.push(pRuntime);
  }

  const torchVfxGroup = new THREE.Group();
  scene.add(torchVfxGroup);
  track({
    dispose: () => {
      scene.remove(torchVfxGroup);
    },
  });
  torchCluster.finalize(torchVfxGroup, textures, track, {
    enablePointLights: true,
    maxPointLights: biome === 'demon_cave' || biome === 'ghost_wasteland' ? 7 : 5,
  });

  return {
    portals,
    miningOres,
    update: (dt: number, sceneryClock: number, playerPos?: THREE.Vector3, freezeScenery = false) => {
      torchCluster.update(sceneryClock, freezeScenery, playerPos);
      const hasPlayer = Boolean(playerPos);
      const px = playerPos?.x ?? 0;
      const pz = playerPos?.z ?? 0;
      const particleCullDistSq = 38 * 38;
      const portalCullDistSq = 58 * 58;

      for (let i = 0; i < sightEntries.length; i++) {
        const entry = sightEntries[i];
        if (!hasPlayer) {
          entry.group.visible = true;
          continue;
        }
        const dx = entry.x - px;
        const dz = entry.z - pz;
        const distSq = dx * dx + dz * dz;
        const visible = distSq <= entry.cullDistSq;
        if (entry.group.visible !== visible) {
          entry.group.visible = visible;
        }
      }

      // Animate Crystal Fountain Sanctuary Tower (skip when outside sight radius)
      for (let i = 0; i < fountainAnimators.length; i++) {
        const fa = fountainAnimators[i];
        const dx = fa.x - px;
        const dz = fa.z - pz;
        const distSq = hasPlayer ? dx * dx + dz * dz : 0;
        if (hasPlayer && !fa.group.visible) {
          continue;
        }

        const hoverY = 5.45 + Math.sin(sceneryClock * 1.9) * 0.18;
        fa.mainCrystal.position.y = hoverY;
        fa.mainCrystal.rotation.y = sceneryClock * 0.72;
        fa.innerCore.position.y = hoverY;
        fa.innerCore.rotation.y = -sceneryClock * 1.15;

        fa.goldHalo.position.y = hoverY;
        fa.goldHalo.rotation.z = sceneryClock * 0.85;
        fa.goldHalo.rotation.x = Math.PI * 0.36 + Math.sin(sceneryClock * 0.9) * 0.14;

        fa.cyanHalo.position.y = hoverY;
        fa.cyanHalo.rotation.z = -sceneryClock * 1.12;
        fa.cyanHalo.rotation.y = sceneryClock * 0.48;

        fa.waterMesh.rotation.y = sceneryClock * 0.12;

        // Expanding water ripple cycle
        const ripT = (sceneryClock * 0.55) % 1;
        const ripScale = 1 + ripT * 2.45;
        fa.rippleRing.scale.set(ripScale, ripScale, 1);
        (fa.rippleRing.material as THREE.MeshBasicMaterial).opacity = (1 - ripT) * 0.52;

        // Orbiting miniature mana crystals
        for (let s = 0; s < fa.satellites.length; s++) {
          const sat = fa.satellites[s];
          const ang = sceneryClock * 0.85 + (s / fa.satellites.length) * Math.PI * 2;
          sat.position.set(
            Math.cos(ang) * 2.35,
            3.72 + Math.sin(sceneryClock * 2.4 + s * 1.5) * 0.22,
            Math.sin(ang) * 2.35,
          );
          sat.rotation.y = -ang + sceneryClock * 1.6;
        }

        // Rising luminous aether motes (skip buffer updates when far)
        if (!hasPlayer || distSq <= particleCullDistSq) {
          fa.particles.visible = true;
          const posAttr = fa.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const count = arr.length / 3;
          for (let p = 0; p < count; p++) {
            const baseAngle = fa.particleBase[p * 3];
            const baseRadius = fa.particleBase[p * 3 + 1];
            const speed = fa.particleBase[p * 3 + 2];
            const prog = (sceneryClock * speed + p * 0.083) % 1;
            const swirlAng = baseAngle + prog * Math.PI * 1.4;
            const r = baseRadius * (1 - prog * 0.42);
            arr[p * 3] = Math.cos(swirlAng) * r;
            arr[p * 3 + 1] = 0.85 + prog * 6.4;
            arr[p * 3 + 2] = Math.sin(swirlAng) * r;
          }
          posAttr.needsUpdate = true;
        } else {
          fa.particles.visible = false;
        }
      }

      // Animate Multi-Dimensional Warp Portals (cull when outside player sight radius)
      for (let i = 0; i < portalSpinners.length; i++) {
        const sp = portalSpinners[i];
        const dx = sp.x - px;
        const dz = sp.z - pz;
        const distSq = hasPlayer ? dx * dx + dz * dz : 0;
        const inSight = !hasPlayer || distSq <= portalCullDistSq;
        if (sp.group.visible !== inSight) {
          sp.group.visible = inSight;
        }
        if (!inSight) {
          continue;
        }

        sp.outerRing.rotation.z = sceneryClock * 0.9;
        sp.innerRing.rotation.z = -sceneryClock * 1.85;
        sp.innerRing.rotation.y = Math.sin(sceneryClock * 1.3 + i) * 0.14;
        sp.vortexDisc.rotation.z = -sceneryClock * 1.35;
        sp.innerDisc.rotation.z = sceneryClock * 2.15;
        sp.groundHalo.rotation.z = sceneryClock * 0.55;

        const breath = 0.94 + Math.sin(sceneryClock * 3.1 + i) * 0.07;
        sp.vortexDisc.scale.setScalar(breath);
        sp.innerDisc.scale.setScalar(0.88 + Math.cos(sceneryClock * 3.8 + i) * 0.11);
        (sp.vortexDisc.material as THREE.MeshBasicMaterial).opacity =
          0.74 + Math.sin(sceneryClock * 3.6 + i) * 0.14;

        for (let f = 0; f < sp.finials.length; f++) {
          sp.finials[f].rotation.y = sceneryClock * 1.6 + f;
          sp.finials[f].position.y = 4.58 + Math.sin(sceneryClock * 2.6 + f) * 0.1;
        }

        if (!hasPlayer || distSq <= particleCullDistSq) {
          sp.particles.visible = true;
          const pPos = sp.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
          const pArr = pPos.array as Float32Array;
          const pCount = pArr.length / 3;
          for (let p = 0; p < pCount; p++) {
            const baseA = sp.particleBase[p * 3];
            const rad = sp.particleBase[p * 3 + 1];
            const spd = sp.particleBase[p * 3 + 2];
            const prog = (sceneryClock * spd + p * 0.09) % 1;
            const a = baseA + prog * Math.PI * 2;
            pArr[p * 3] = Math.cos(a) * rad * (0.95 - prog * 0.35);
            pArr[p * 3 + 1] = 0.35 + prog * 3.85;
            pArr[p * 3 + 2] = Math.sin(a) * (0.45 + prog * 0.35);
          }
          pPos.needsUpdate = true;
        } else {
          sp.particles.visible = false;
        }
      }
      // Animate Village Crystal Mine Ore Piles
      for (let i = 0; i < miningOres.length; i++) {
        const ore = miningOres[i];
        ore.hitFlash = Math.max(0, ore.hitFlash - dt * 3.5);
        const pulse = 0.85 + Math.sin(sceneryClock * 2.6 + i * 1.1) * 0.12 + ore.hitFlash * 0.35;
        ore.haloRing.rotation.z = sceneryClock * (0.45 + i * 0.08);
        ore.haloRing.scale.setScalar(pulse);
        for (let c = 0; c < ore.crystals.length; c++) {
          const cr = ore.crystals[c];
          cr.rotation.y += dt * (0.35 + c * 0.12);
          const mat = cr.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 1.25 + Math.sin(sceneryClock * 3.2 + i + c) * 0.35 + ore.hitFlash * 1.6;
        }
      }
    },
  };
}

function buildSingleLandmark(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  lm: LandmarkDef,
  biome: WorldMapData['biome'],
  colliders: WorldCollider[],
  platforms: WalkablePlatform[],
  track: TrackDisposableFn,
  fountainAnimators: FountainAnimator[],
  miningOres: MiningOreRuntime[],
  sightEntries: SightCullEntry[],
  torchCluster: TorchClusterController,
  mats: {
    stoneMat: THREE.MeshStandardMaterial;
    woodMat: THREE.MeshStandardMaterial;
    timberMat: THREE.MeshStandardMaterial;
    plasterMat: THREE.MeshStandardMaterial;
    roofMat: THREE.MeshStandardMaterial;
    slateMat: THREE.MeshStandardMaterial;
    windowGlowMat: THREE.MeshStandardMaterial;
    darkRockMat: THREE.MeshStandardMaterial;
    mountainCliffMat: THREE.MeshStandardMaterial;
    ironMat: THREE.MeshStandardMaterial;
    lanternGlowMat: THREE.MeshStandardMaterial;
    coalEmberMat: THREE.MeshStandardMaterial;
  },
): void {
  const gy = groundHeightAt(lm.x, lm.z, biome);
  const g = new THREE.Group();
  g.position.set(lm.x, gy, lm.z);
  g.rotation.y = lm.rotY;
  scene.add(g);
  const cullRadius =
    lm.kind === 'pharaoh_entrance'
      ? 125
      : lm.kind === 'corner_cave'
        ? 96
        : lm.kind === 'village_house' || lm.kind === 'village_fountain' || lm.kind === 'corner_graveyard'
          ? 68
          : 58;
  const sightEntry: SightCullEntry = {
    group: g,
    x: lm.x,
    z: lm.z,
    cullDistSq: cullRadius * cullRadius,
  };
  sightEntries.push(sightEntry);

  if (lm.kind === 'village_house') {
    // 1. Deep Stone Masonry Foundation & Front Porch Steps (never floats on sloped village ground)
    const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 1.5, 6.2)), mats.stoneMat);
    plinth.position.y = -0.15;
    plinth.receiveShadow = true;

    const stoneWallBase = new THREE.Mesh(track(new THREE.BoxGeometry(6.55, 1.35, 5.55)), mats.stoneMat);
    stoneWallBase.position.y = 1.18;
    stoneWallBase.castShadow = true;
    stoneWallBase.receiveShadow = true;

    // Grounded front stone threshold & two approach steps
    for (let st = 0; st < 2; st++) {
      const sz = 3.35 + st * 0.65;
      const [sx, szW] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, sz);
      const stepLocalY = groundHeightAt(sx, szW, biome) - gy + (st === 0 ? 0.34 : 0.14);
      const step = new THREE.Mesh(
        track(new THREE.BoxGeometry(2.35 + st * 0.25, 0.9, 0.72)),
        mats.stoneMat,
      );
      step.position.set(0, stepLocalY - 0.45, sz);
      step.receiveShadow = true;
      g.add(step);
    }

    // 2. Upper Wattle-and-Daub Plaster Story + Overhanging Half-Timbered Framing
    const upperBody = new THREE.Mesh(track(new THREE.BoxGeometry(6.4, 2.55, 5.4)), mats.plasterMat);
    upperBody.position.y = 3.05;
    upperBody.castShadow = true;
    upperBody.receiveShadow = true;

    // Solid triangular front & back gables
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-3.2, 0);
    gableShape.lineTo(0, 2.65);
    gableShape.lineTo(3.2, 0);
    gableShape.closePath();
    const gableGeo = track(
      new THREE.ExtrudeGeometry(gableShape, { depth: 5.4, bevelEnabled: false }),
    );
    gableGeo.translate(0, 0, -2.7);
    const gableMesh = new THREE.Mesh(gableGeo, mats.plasterMat);
    gableMesh.position.y = 4.32;
    gableMesh.castShadow = true;
    gableMesh.receiveShadow = true;

    // Half-timber corner & center framing beams
    const cornerGeo = track(new THREE.BoxGeometry(0.28, 3.85, 0.28));
    for (const cx of [-3.18, 3.18]) {
      for (const cz of [-2.68, 2.68]) {
        const post = new THREE.Mesh(cornerGeo, mats.timberMat);
        post.position.set(cx, 2.45, cz);
        post.castShadow = true;
        g.add(post);
      }
    }
    const midBeamF = new THREE.Mesh(track(new THREE.BoxGeometry(6.65, 0.24, 5.65)), mats.timberMat);
    midBeamF.position.y = 1.84;
    const eavesBeam = new THREE.Mesh(track(new THREE.BoxGeometry(6.72, 0.24, 5.72)), mats.timberMat);
    eavesBeam.position.y = 4.32;
    const gableCross = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 0.18, 5.56)), mats.timberMat);
    gableCross.position.y = 5.55;
    const gableKing = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 2.5, 5.56)), mats.timberMat);
    gableKing.position.y = 5.55;

    // Diagonal Tudor timber braces on front & back upper story
    const braceGeo = track(new THREE.BoxGeometry(0.16, 1.55, 0.18));
    for (const side of [-1, 1]) {
      for (const zWall of [-2.68, 2.68]) {
        const brace = new THREE.Mesh(braceGeo, mats.timberMat);
        brace.position.set(side * 2.35, 3.1, zWall);
        brace.rotation.z = side * 0.62;
        g.add(brace);
      }
      // Side wall timber studs
      const sideStud = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 2.6, 0.24)), mats.timberMat);
      sideStud.position.set(side * 3.18, 3.08, 0);
      g.add(sideStud);
    }

    // 3. Steep Pitched Medieval Gabled Shingle Roof + Ridge Cap + Bargeboards
    const slopeLen = Math.hypot(3.2, 2.65) + 0.72; // extends cleanly past eaves
    const slopeAngle = Math.atan2(2.65, 3.2);
    const roofSlopeGeo = track(new THREE.BoxGeometry(slopeLen, 0.24, 6.45));
    for (const side of [-1, 1]) {
      const slope = new THREE.Mesh(roofSlopeGeo, mats.roofMat);
      slope.position.set(side * 1.72, 5.58, 0);
      slope.rotation.z = -side * slopeAngle;
      slope.castShadow = true;
      slope.receiveShadow = true;
      g.add(slope);

      // Front & back gable bargeboards
      const bargeGeo = track(new THREE.BoxGeometry(slopeLen + 0.15, 0.22, 0.2));
      for (const bz of [-3.18, 3.18]) {
        const barge = new THREE.Mesh(bargeGeo, mats.timberMat);
        barge.position.set(side * 1.72, 5.54, bz);
        barge.rotation.z = -side * slopeAngle;
        g.add(barge);
      }
    }
    const ridgeCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.3, 6.62)), mats.slateMat);
    ridgeCap.position.set(0, 7.04, 0);
    ridgeCap.castShadow = true;

    // 4. Studded Medieval Oak Door, Covered Timber Porch Canopy & Iron Lantern
    const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.66, 2.35, 0.3)), mats.timberMat);
    doorFrame.position.set(0, 1.72, 2.75);
    const door = new THREE.Mesh(track(new THREE.BoxGeometry(1.26, 2.12, 0.22)), mats.woodMat);
    door.position.set(0, 1.66, 2.82);
    for (const hy of [1.1, 2.15]) {
      const strap = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.08, 0.26)), mats.ironMat);
      strap.position.set(-0.1, hy, 2.84);
      g.add(strap);
    }

    // Timber Porch Canopy above doorway
    for (const side of [-1, 1]) {
      const porchPost = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 2.35, 0.2)), mats.timberMat);
      porchPost.position.set(side * 1.05, 1.65, 3.55);
      porchPost.castShadow = true;
      g.add(porchPost);
    }
    const porchRoof = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.18, 1.45)), mats.slateMat);
    porchRoof.position.set(0, 2.95, 3.25);
    porchRoof.rotation.x = 0.28;
    porchRoof.castShadow = true;

    // Hanging warm iron lantern beside the porch
    const lanternHook = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.08, 0.45)), mats.ironMat);
    lanternHook.position.set(1.08, 2.55, 3.72);
    const lanternGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.32, 0.22)), mats.windowGlowMat);
    lanternGlass.position.set(1.08, 2.3, 3.88);
    const lanternCap = new THREE.Mesh(track(new THREE.ConeGeometry(0.2, 0.16, 4)), mats.ironMat);
    lanternCap.position.set(1.08, 2.52, 3.88);
    lanternCap.rotation.y = Math.PI / 4;

    // 5. Shuttered Multi-Pane Glowing Cottage Windows (Front, Gable Attic & Sides)
    const addMedievalWindow = (wx: number, wy: number, wz: number, rotYWin = 0, small = false) => {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, wz);
      wg.rotation.y = rotYWin;
      const wScale = small ? 0.68 : 1.0;
      wg.scale.setScalar(wScale);

      const sill = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 0.14, 0.24)), mats.timberMat);
      sill.position.y = -0.52;
      const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 0.14, 0.24)), mats.timberMat);
      lintel.position.y = 0.52;
      const pane = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.9, 0.14)), mats.windowGlowMat);
      const mullionV = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.92, 0.18)), mats.timberMat);
      const mullionH = new THREE.Mesh(track(new THREE.BoxGeometry(0.94, 0.08, 0.18)), mats.timberMat);
      wg.add(sill, lintel, pane, mullionV, mullionH);

      if (!small) {
        for (const s of [-1, 1]) {
          const shutter = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.9, 0.08)), mats.woodMat);
          shutter.position.set(s * 0.68, 0, 0.04);
          wg.add(shutter);
        }
      }
      g.add(wg);
    };

    addMedievalWindow(-1.85, 2.95, 2.74, 0);
    addMedievalWindow(1.85, 2.95, 2.74, 0);
    addMedievalWindow(0, 5.25, 2.74, 0, true);
    addMedievalWindow(-3.23, 2.95, -0.75, -Math.PI / 2);
    addMedievalWindow(-3.23, 2.95, 0.95, -Math.PI / 2);
    addMedievalWindow(3.23, 2.95, 0.95, Math.PI / 2);

    // 6. Stepped Stone Hearth Chimney Stack
    const chimneyBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.45, 3.6, 1.45)), mats.stoneMat);
    chimneyBase.position.set(2.55, 1.75, -1.25);
    chimneyBase.castShadow = true;
    const chimneyShaft = new THREE.Mesh(track(new THREE.BoxGeometry(1.02, 4.4, 1.02)), mats.stoneMat);
    chimneyShaft.position.set(2.55, 5.45, -1.25);
    chimneyShaft.castShadow = true;
    const chimneyCrown = new THREE.Mesh(track(new THREE.BoxGeometry(1.24, 0.26, 1.24)), mats.slateMat);
    chimneyCrown.position.set(2.55, 7.68, -1.25);
    const chimneyPot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.3, 0.52, 8)), mats.roofMat);
    chimneyPot.position.set(2.55, 8.02, -1.25);

    g.add(
      plinth,
      stoneWallBase,
      upperBody,
      gableMesh,
      midBeamF,
      eavesBeam,
      gableCross,
      gableKing,
      ridgeCap,
      doorFrame,
      door,
      porchRoof,
      lanternHook,
      lanternGlass,
      lanternCap,
      chimneyBase,
      chimneyShaft,
      chimneyCrown,
      chimneyPot,
    );
    for (const lx of [-2.25, 0, 2.25]) {
      for (const lz of [-1.75, 0, 1.75]) {
        const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, lx, lz);
        colliders.push({ x: wx, z: wz, radius: 1.45 });
      }
    }
    for (const [lx, lz, radius] of [
      [0, 3.35, 1.15],
      [0, 3.95, 0.85],
    ] as const) {
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, lx, lz);
      colliders.push({ x: wx, z: wz, radius });
    }
    return;
  }

  if (lm.kind === 'village_fountain') {
    const goldMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xb45309,
        emissiveIntensity: 0.35,
        metalness: 0.88,
        roughness: 0.24,
      }),
    );
    const crystalMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.85,
        metalness: 0.25,
        roughness: 0.1,
      }),
    );
    const coreMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );
    const waterTex = track(createFountainWaterTexture());
    const waterMat = track(
      new THREE.MeshStandardMaterial({
        map: waterTex,
        color: 0x7dd3fc,
        emissive: 0x0284c7,
        emissiveIntensity: 0.72,
        roughness: 0.12,
        metalness: 0.18,
      }),
    );

    // 1. Stepped Octagonal Marble Plinth & Basin Curb
    const outerPlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(5.15, 5.75, 0.72, 8)), mats.stoneMat);
    outerPlinth.position.y = -0.05;
    outerPlinth.receiveShadow = true;

    const basinWall = new THREE.Mesh(track(new THREE.CylinderGeometry(4.78, 4.95, 0.68, 16)), mats.stoneMat);
    basinWall.position.y = 0.42;
    basinWall.receiveShadow = true;

    const rimTorus = new THREE.Mesh(track(new THREE.TorusGeometry(4.56, 0.2, 10, 24)), mats.stoneMat);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = 0.74;
    rimTorus.receiveShadow = true;

    const goldBaseTrim = new THREE.Mesh(track(new THREE.TorusGeometry(4.82, 0.07, 8, 24)), goldMat);
    goldBaseTrim.rotation.x = Math.PI / 2;
    goldBaseTrim.position.y = 0.36;

    // 8 Perimeter Carved Pillars + 4 Cardinal Crystal Lanterns
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const px = Math.cos(ang) * 4.75;
      const pz = Math.sin(ang) * 4.75;
      const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.24, 0.72, 6)), mats.stoneMat);
      post.position.set(px, 0.96, pz);
      post.castShadow = true;
      g.add(post);

      if (i % 2 === 0) {
        const cap = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.2, 0)), crystalMat);
        cap.scale.set(0.85, 1.35, 0.85);
        cap.position.set(px, 1.52, pz);
        g.add(cap);
      }
    }

    // 2. Animated Shimmering Mana Pool & Concentric Expanding Ripple
    const waterMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(4.36, 4.36, 0.14, 24)), waterMat);
    waterMesh.position.y = 0.64;

    const rippleMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const rippleRing = new THREE.Mesh(track(new THREE.RingGeometry(0.92, 1.24, 32)), rippleMat);
    rippleRing.rotation.x = -Math.PI / 2;
    rippleRing.position.y = 0.72;

    // 3. Fluted Crystal Sanctuary Column, Gold Filigree Collars & Upper Chalice
    const columnFoot = new THREE.Mesh(track(new THREE.CylinderGeometry(1.18, 1.58, 0.75, 8)), mats.stoneMat);
    columnFoot.position.y = 0.98;
    columnFoot.castShadow = true;

    const spireColumn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.76, 1.08, 1.95, 8)), mats.stoneMat);
    spireColumn.position.y = 2.02;
    spireColumn.castShadow = true;

    for (const [cy, cr] of [
      [1.36, 1.06],
      [2.56, 0.84],
    ] as const) {
      const collar = new THREE.Mesh(track(new THREE.TorusGeometry(cr, 0.065, 8, 24)), goldMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = cy;
      g.add(collar);
    }

    // 4 Buttress crystal fins flanking the pedestal
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const fin = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.36, 0)), crystalMat);
      fin.scale.set(0.55, 1.95, 0.55);
      fin.position.set(Math.cos(ang) * 1.12, 1.62, Math.sin(ang) * 1.12);
      fin.rotation.set(Math.sin(ang) * 0.25, 0, -Math.cos(ang) * 0.25);
      g.add(fin);
    }

    const upperChalice = new THREE.Mesh(track(new THREE.CylinderGeometry(1.92, 0.82, 0.56, 8)), mats.stoneMat);
    upperChalice.position.y = 3.04;
    upperChalice.castShadow = true;

    const upperPool = new THREE.Mesh(track(new THREE.CircleGeometry(1.68, 24)), waterMat);
    upperPool.rotation.x = -Math.PI / 2;
    upperPool.position.y = 3.33;

    const upperRim = new THREE.Mesh(track(new THREE.TorusGeometry(1.88, 0.06, 8, 24)), goldMat);
    upperRim.rotation.x = Math.PI / 2;
    upperRim.position.y = 3.32;

    // 4. Hovering Royal Aether Crystal Spire + Inner Glow Core + Dual Celestial Halo Rings
    const mainCrystal = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.88, 0)), crystalMat);
    mainCrystal.scale.set(0.84, 1.72, 0.84);
    mainCrystal.position.y = 5.45;
    mainCrystal.castShadow = true;

    const innerCore = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.42, 0)), coreMat);
    innerCore.scale.set(0.75, 1.45, 0.75);
    innerCore.position.y = 5.45;

    const goldHalo = new THREE.Mesh(track(new THREE.TorusGeometry(1.48, 0.055, 8, 36)), goldMat);
    goldHalo.position.y = 5.45;

    const cyanHaloMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const cyanHalo = new THREE.Mesh(track(new THREE.TorusGeometry(2.02, 0.045, 8, 40)), cyanHaloMat);
    cyanHalo.position.y = 5.45;

    // 5. 4 Orbiting Miniature Mana Crystals
    const satellites: THREE.Mesh[] = [];
    for (let s = 0; s < 4; s++) {
      const sat = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.3, 0)), crystalMat);
      sat.scale.set(0.68, 1.45, 0.68);
      const ang = (s / 4) * Math.PI * 2;
      sat.position.set(Math.cos(ang) * 2.35, 3.72, Math.sin(ang) * 2.35);
      g.add(sat);
      satellites.push(sat);
    }

    // 6. Rising Luminous Aether Particles
    const particleCount = 20;
    const pPositions = new Float32Array(particleCount * 3);
    const particleBase = new Float32Array(particleCount * 3);
    for (let p = 0; p < particleCount; p++) {
      const a = (p / particleCount) * Math.PI * 2 * 2.3;
      const r = 0.95 + (p % 5) * 0.58;
      const spd = 0.18 + (p % 4) * 0.045;
      particleBase[p * 3] = a;
      particleBase[p * 3 + 1] = r;
      particleBase[p * 3 + 2] = spd;
      pPositions[p * 3] = Math.cos(a) * r;
      pPositions[p * 3 + 1] = 0.85 + (p / particleCount) * 6.4;
      pPositions[p * 3 + 2] = Math.sin(a) * r;
    }
    const pGeo = track(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = track(
      new THREE.PointsMaterial({
        map: textures.sparkSprite,
        color: 0xbae6fd,
        size: 0.42,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const particles = new THREE.Points(pGeo, pMat);

    const fountainLabelBanner = track(
      createFloatingLabelTexture('หอคริสตัลแห่งสเตมิน่า', '#38bdf8', 'เขตปลอดภัย · ฟื้นฟูพลังชีวิตอัตโนมัติ', 'npc'),
    );
    const fountainLabel = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: fountainLabelBanner.texture,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    fountainLabel.position.set(0, 8.1, 0);
    fountainLabel.scale.set(1.55 * fountainLabelBanner.aspectRatio, 1.55, 1);

    g.add(
      outerPlinth,
      basinWall,
      rimTorus,
      goldBaseTrim,
      waterMesh,
      rippleRing,
      columnFoot,
      spireColumn,
      upperChalice,
      upperPool,
      upperRim,
      mainCrystal,
      innerCore,
      goldHalo,
      cyanHalo,
      particles,
      fountainLabel,
    );

    fountainAnimators.push({
      group: g,
      x: lm.x,
      z: lm.z,
      mainCrystal,
      innerCore,
      goldHalo,
      cyanHalo,
      rippleRing,
      waterMesh,
      satellites,
      particles,
      particleBase,
    });

    platforms.push({ kind: 'cylinder', x: lm.x, z: lm.z, radius: 4.8, topY: gy + 0.68 });
    colliders.push({ x: lm.x, z: lm.z, radius: 1.55 });
    return;
  }

  if (lm.kind === 'corner_cave') {
    const cosRot = Math.cos(lm.rotY);
    const sinRot = Math.sin(lm.rotY);

    // 1. Towering Mountain Cliffside Mass backing & flanking the recessed Cave Mouth (bases sunk deep into ground)
    const cliffCrags: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; colRad: number }> = [
      { x: 0, y: 7.8, z: -10.5, sx: 11.8, sy: 12.6, sz: 8.6, ry: 0.25, colRad: 7.5 },
      { x: -6.8, y: 5.8, z: -8.2, sx: 7.8, sy: 9.8, sz: 7.4, ry: 0.85, colRad: 5.5 },
      { x: 6.8, y: 6.0, z: -8.0, sx: 8.0, sy: 10.0, sz: 7.4, ry: -0.65, colRad: 5.5 },
      { x: -2.4, y: 14.2, z: -12.5, sx: 5.5, sy: 9.0, sz: 5.2, ry: 0.4, colRad: 0 },
      { x: 3.1, y: 13.5, z: -12.0, sx: 5.0, sy: 8.2, sz: 4.8, ry: -0.5, colRad: 0 },
      { x: -6.4, y: 2.5, z: -2.6, sx: 4.8, sy: 6.4, sz: 5.4, ry: 0.4, colRad: 3.6 },
      { x: 6.4, y: 2.5, z: -2.6, sx: 4.8, sy: 6.4, sz: 5.4, ry: -0.4, colRad: 3.6 },
      { x: -8.8, y: 1.6, z: 2.2, sx: 4.2, sy: 4.8, sz: 4.6, ry: 1.1, colRad: 3.2 },
      { x: 8.8, y: 1.6, z: 2.2, sx: 4.2, sy: 4.8, sz: 4.6, ry: -1.1, colRad: 3.2 },
    ];

    const cragGeo = track(new THREE.DodecahedronGeometry(1.0, 1));
    for (let i = 0; i < cliffCrags.length; i++) {
      const c = cliffCrags[i];
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, c.x, c.z);
      const localTerrainOffset = groundHeightAt(wx, wz, biome) - gy;
      const mesh = new THREE.Mesh(cragGeo, i < 5 ? mats.mountainCliffMat : mats.darkRockMat);
      mesh.position.set(c.x, c.y + localTerrainOffset * 0.35, c.z);
      mesh.scale.set(c.sx, c.sy, c.sz);
      mesh.rotation.set(0.08, c.ry, 0.05);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      if (c.colRad > 0) {
        colliders.push({ x: wx, z: wz, radius: c.colRad });
      }
    }

    // 2. Sculpted Rocky Cave Mouth Arch, Side Ribs, & Hanging Stalactites
    for (const side of [-1, 1]) {
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, side * 3.7, 0.6);
      const localGround = groundHeightAt(wx, wz, biome) - gy;
      const jamb = new THREE.Mesh(track(new THREE.CylinderGeometry(1.25, 1.95, 6.2, 7)), mats.darkRockMat);
      jamb.position.set(side * 3.7, localGround + 2.3, 0.6);
      jamb.rotation.z = side * 0.14;
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);
      const [colWx, colWz] = localToWorldXZ(lm.x, lm.z, lm.rotY, side * 3.85, 0.6);
      colliders.push({ x: colWx, z: colWz, radius: 1.45 });
    }

    const browRock = new THREE.Mesh(track(new THREE.DodecahedronGeometry(2.6, 1)), mats.darkRockMat);
    browRock.position.set(0, 6.2, 0.1);
    browRock.scale.set(2.4, 0.95, 1.75);
    browRock.castShadow = true;
    g.add(browRock);

    const stalactiteGeo = track(new THREE.ConeGeometry(0.32, 1.35, 6));
    for (const sx of [-2.2, -1.1, 0.0, 1.2, 2.3]) {
      const fang = new THREE.Mesh(stalactiteGeo, mats.darkRockMat);
      fang.rotation.x = Math.PI;
      fang.position.set(sx, 4.95 - Math.abs(sx) * 0.14, 1.25);
      fang.scale.setScalar(0.8 + (Math.abs(sx) < 0.5 ? 0.3 : 0));
      g.add(fang);
    }

    // 3. Recessed Deep Dark Cavern Interior Tunnel
    const darkAbyssMat = track(new THREE.MeshBasicMaterial({ color: 0x060205, side: THREE.DoubleSide }));
    const tunnelBack = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 6.2, 1.4)), darkAbyssMat);
    tunnelBack.position.set(0, 2.6, -3.4);
    const tunnelRoof = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.8, 4.8)), darkAbyssMat);
    tunnelRoof.position.set(0, 5.35, -1.5);
    const tunnelLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 6.0, 4.8)), darkAbyssMat);
    tunnelLeft.position.set(-3.35, 2.6, -1.5);
    const tunnelRight = tunnelLeft.clone();
    tunnelRight.position.x = 3.35;
    g.add(tunnelBack, tunnelRoof, tunnelLeft, tunnelRight);

    // 4. Glowing Crimson Magma Crystals
    const emberMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf87171,
        emissive: 0xef4444,
        emissiveIntensity: 2.1,
        roughness: 0.25,
      }),
    );

    const crystalOffsets: Array<[number, number, number, number]> = [
      [-3.1, 4.1, 1.5, 0.9],
      [3.1, 4.1, 1.5, 0.9],
      [-4.2, 1.8, 2.1, 1.15],
      [4.2, 1.8, 2.1, 1.15],
    ];
    for (const [cx, cy, cz, sc] of crystalOffsets) {
      const crys = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.58, 0)), emberMat);
      crys.scale.set(0.6 * sc, 1.65 * sc, 0.6 * sc);
      crys.position.set(cx, cy, cz);
      crys.rotation.z = cx < 0 ? 0.25 : -0.25;
      g.add(crys);
    }

    // 5. Continuous Grounded Stone Causeway Ramp & Retaining Masonry Curbs (zero floating!)
    // Spans from z = -2.0 inside cave mouth cleanly out to z = 18.0 with terrain-sampled elevation & deep foundations
    const segmentCount = 10;
    const stepLen = 2.0;
    for (let s = 0; s < segmentCount; s++) {
      const slabZ = -1.2 + s * stepLen;
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ);
      const [wxFront, wzFront] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ + 1.0);
      const [wxBack, wzBack] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ - 1.0);
      const hMid = groundHeightAt(wx, wz, biome);
      const hFront = groundHeightAt(wxFront, wzFront, biome);
      const hBack = groundHeightAt(wxBack, wzBack, biome);
      const pitchX = -Math.atan2(hFront - hBack, 2.0);
      const topLocalY = (hMid - gy) + 0.1;
      const slabWidth = 5.6 - s * 0.1;

      const causewaySlab = new THREE.Mesh(
        track(new THREE.BoxGeometry(slabWidth, 1.6, 2.32)),
        mats.stoneMat,
      );
      causewaySlab.position.set(0, topLocalY - 0.8, slabZ);
      causewaySlab.rotation.x = pitchX;
      causewaySlab.receiveShadow = true;
      g.add(causewaySlab);

      // Register walkable surface so feet follow the stone pavers seamlessly
      platforms.push({
        kind: 'box',
        x: wx,
        z: wz,
        topY: hMid + 0.1,
        halfW: slabWidth * 0.5,
        halfD: 1.18,
        cosYaw: cosRot,
        sinYaw: sinRot,
      });

      // Flanking stone retaining curbs along both sides of the approach road (from z >= 2.2 outward)
      if (slabZ >= 2.2) {
        for (const side of [-1, 1]) {
          const curbX = side * (slabWidth * 0.5 + 0.22);
          const curb = new THREE.Mesh(
            track(new THREE.BoxGeometry(0.46, 1.75, 2.28)),
            mats.darkRockMat,
          );
          curb.position.set(curbX, topLocalY - 0.72, slabZ);
          curb.rotation.x = pitchX;
          curb.receiveShadow = true;
          g.add(curb);
        }
      }
    }

    // 6. 3 Pairs of Terrain-Grounded Torch Braziers flanking the Cave Road (volumetric animated flame)
    const caveCoalGeo = track(new THREE.CylinderGeometry(0.4, 0.3, 0.12, 8));
    for (const zOff of [4.2, 9.6, 15.0]) {
      for (const side of [-1, 1]) {
        const bx = side * 3.85;
        const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, bx, zOff);
        const worldBaseY = groundHeightAt(wx, wz, biome);
        const localBaseY = worldBaseY - gy;

        const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(0.62, 0.74, 1.2, 6)), mats.darkRockMat);
        plinth.position.set(bx, localBaseY - 0.22, zOff);
        plinth.receiveShadow = true;

        const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.3, 0.48, 2.55, 6)), mats.stoneMat);
        post.position.set(bx, localBaseY + 1.45, zOff);
        post.castShadow = true;
        const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.28, 0.42, 8)), mats.ironMat);
        bowl.position.set(bx, localBaseY + 2.88, zOff);
        const coal = new THREE.Mesh(caveCoalGeo, mats.coalEmberMat);
        coal.position.set(bx, localBaseY + 3.06, zOff);
        g.add(plinth, post, bowl, coal);

        colliders.push({ x: wx, z: wz, radius: 0.65 });
        torchCluster.addSite({
          x: wx,
          y: worldBaseY + 3.06,
          z: wz,
          scale: 1.15,
          range: 18,
          baseIntensity: 13.5,
        });
      }
    }

    // Cave Entrance Overhead Guide Signpost
    const signBanner = track(
      createFloatingLabelTexture('ทางเข้าถ้ำปีศาจ', '#f87171', 'มอนสเตอร์ Lv.20–31', 'portal'),
    );
    const signSprite = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: signBanner.texture,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    signSprite.position.set(0, 7.6, 2.8);
    signSprite.scale.set(1.55 * signBanner.aspectRatio, 1.55, 1);
    g.add(signSprite);
    return;
  }

  if (lm.kind === 'corner_graveyard') {
    const cosRot = Math.cos(lm.rotY);
    const sinRot = Math.sin(lm.rotY);

    // Deep Forest Graveyard stone gatehouse with sunken foundations, continuous causeway & spectral lanterns
    for (const side of [-1, 1]) {
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, side * 3.6, -0.4);
      const localBaseY = groundHeightAt(wx, wz, biome) - gy;
      const pillar = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 6.2, 1.15)), mats.stoneMat);
      pillar.position.set(side * 3.6, localBaseY + 2.2, -0.4);
      pillar.castShadow = true;
      const cap = new THREE.Mesh(track(new THREE.ConeGeometry(0.95, 1.25, 4)), mats.ironMat);
      cap.position.set(side * 3.6, localBaseY + 5.9, -0.4);
      cap.rotation.y = Math.PI / 4;
      const lantern = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.38, 0)), mats.lanternGlowMat);
      lantern.position.set(side * 3.6, localBaseY + 3.8, 0.45);
      g.add(pillar, cap, lantern);
      colliders.push({ x: wx, z: wz, radius: 0.9 });
    }
    const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(8.6, 0.65, 0.7)), mats.ironMat);
    lintel.position.set(0, 5.1, -0.4);
    g.add(lintel);

    // Continuous terrain-following stone causeway pavers with sunken foundations & walkable registration
    for (let s = 0; s < 8; s++) {
      const slabZ = -0.5 + s * 1.9;
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ);
      const [wxFront, wzFront] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ + 0.95);
      const [wxBack, wzBack] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ - 0.95);
      const hMid = groundHeightAt(wx, wz, biome);
      const pitchX = -Math.atan2(
        groundHeightAt(wxFront, wzFront, biome) - groundHeightAt(wxBack, wzBack, biome),
        1.9,
      );
      const topLocalY = (hMid - gy) + 0.08;
      const slab = new THREE.Mesh(track(new THREE.BoxGeometry(4.6, 1.45, 2.2)), mats.stoneMat);
      slab.position.set(0, topLocalY - 0.725, slabZ);
      slab.rotation.x = pitchX;
      slab.receiveShadow = true;
      g.add(slab);

      platforms.push({
        kind: 'box',
        x: wx,
        z: wz,
        topY: hMid + 0.08,
        halfW: 2.3,
        halfD: 1.12,
        cosYaw: cosRot,
        sinYaw: sinRot,
      });
    }

    for (const zOff of [4.8, 10.2]) {
      for (const side of [-1, 1]) {
        const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, side * 3.2, zOff);
        const localBaseY = groundHeightAt(wx, wz, biome) - gy;
        const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.28, 3.6, 6)), mats.ironMat);
        post.position.set(side * 3.2, localBaseY + 1.0, zOff);
        const orb = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.32, 0)), mats.lanternGlowMat);
        orb.position.set(side * 3.2, localBaseY + 3.05, zOff);
        g.add(post, orb);
        colliders.push({ x: wx, z: wz, radius: 0.45 });
      }
    }

    const graveOffsets: Array<[number, number, number]> = [
      [-5.6, 1.8, 0.14],
      [-5.2, -3.4, -0.18],
      [5.5, 1.6, -0.12],
      [5.1, -3.2, 0.2],
      [-2.2, -4.8, 0.08],
      [2.4, -4.6, -0.1],
    ];
    for (const [gx, gz, tilt] of graveOffsets) {
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, gx, gz);
      const localBaseY = groundHeightAt(wx, wz, biome) - gy;
      const stone = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 2.2, 0.34)), mats.stoneMat);
      stone.position.set(gx, localBaseY + 0.55, gz);
      stone.rotation.z = tilt;
      stone.castShadow = true;
      g.add(stone);
    }

    const graveSignBanner = track(
      createFloatingLabelTexture('สุสานป่าลึก (ป่าร้างวิญญาณ)', '#c084fc', 'มอนสเตอร์ Lv.33–50', 'portal'),
    );
    const graveSign = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: graveSignBanner.texture,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    graveSign.position.set(0, 7.2, 1.6);
    graveSign.scale.set(1.55 * graveSignBanner.aspectRatio, 1.55, 1);
    g.add(graveSign);
    return;
  }

  if (lm.kind === 'cave_pillar') {
    const pillar = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 2.2, 17, 8)), mats.darkRockMat);
    pillar.position.y = 7.0;
    pillar.castShadow = true;
    const veinMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf87171,
        emissive: 0xdc2626,
        emissiveIntensity: 1.5,
      }),
    );
    const vein = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.65, 0)), veinMat);
    vein.scale.set(0.6, 1.9, 0.6);
    vein.position.set(1.2, 2.2, 0);
    g.add(pillar, vein);
    colliders.push({ x: lm.x, z: lm.z, radius: 2.0 });
    return;
  }

  if (lm.kind === 'village_crystal_mine') {
  // Fenced Crystal Mining Enclosure at back of village with wide front entrance & 5 crystal ore piles
  const halfW = 10.0;
  const halfD = 8.0;
  const gateHalfW = 2.4;

  const postGeo = track(new THREE.BoxGeometry(0.32, 1.55, 0.32));
  const postCapGeo = track(new THREE.BoxGeometry(0.42, 0.14, 0.42));
  const railGeo = track(new THREE.BoxGeometry(1, 0.14, 0.12));

  const placeFencePost = (lx: number, lz: number): number => {
    const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, lx, lz);
    const wy = groundHeightAt(wx, wz, biome);
    const ly = wy - gy;
    const post = new THREE.Mesh(postGeo, mats.timberMat);
    post.position.set(lx, ly + 0.72, lz);
    post.castShadow = true;
    post.receiveShadow = true;
    const cap = new THREE.Mesh(postCapGeo, mats.stoneMat);
    cap.position.set(lx, ly + 1.52, lz);
    g.add(post, cap);
    return ly;
  };

  const buildFenceSegment = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    steps: number,
  ) => {
    const ptsY: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const px = THREE.MathUtils.lerp(x1, x2, f);
      const pz = THREE.MathUtils.lerp(z1, z2, f);
      ptsY.push(placeFencePost(px, pz));
      if (s < steps) {
        const mx = THREE.MathUtils.lerp(x1, x2, (s + 0.5) / steps);
        const mz = THREE.MathUtils.lerp(z1, z2, (s + 0.5) / steps);
        const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, mx, mz);
        colliders.push({ x: wx, z: wz, radius: 0.65 });
      }
      const [wxP, wzP] = localToWorldXZ(lm.x, lm.z, lm.rotY, px, pz);
      colliders.push({ x: wxP, z: wzP, radius: 0.45 });
    }
    const segLen = Math.hypot(x2 - x1, z2 - z1) / steps;
    const angY = Math.atan2(z2 - z1, x2 - x1);
    for (let s = 0; s < steps; s++) {
      const mx = THREE.MathUtils.lerp(x1, x2, (s + 0.5) / steps);
      const mz = THREE.MathUtils.lerp(z1, z2, (s + 0.5) / steps);
      const my = (ptsY[s] + ptsY[s + 1]) * 0.5;
      for (const hOff of [0.55, 1.15]) {
        const rail = new THREE.Mesh(railGeo, mats.woodMat);
        rail.position.set(mx, my + hOff, mz);
        rail.scale.x = segLen;
        rail.rotation.y = -angY;
        rail.castShadow = true;
        g.add(rail);
      }
    }
  };

  // Back fence, Left fence, Right fence, and Front Left + Front Right leaving open entrance [-2.4, +2.4]
  buildFenceSegment(-halfW, halfD, halfW, halfD, 8);
  buildFenceSegment(-halfW, -halfD, -halfW, halfD, 6);
  buildFenceSegment(halfW, -halfD, halfW, halfD, 6);
  buildFenceSegment(-halfW, -halfD, -gateHalfW, -halfD, 3);
  buildFenceSegment(gateHalfW, -halfD, halfW, -halfD, 3);

  // Entrance Timber Pillars + Lanterns + Signpost
  const gatePostGeo = track(new THREE.BoxGeometry(0.46, 3.2, 0.46));
  for (const gx of [-gateHalfW, gateHalfW]) {
    const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, gx, -halfD);
    const ly = groundHeightAt(wx, wz, biome) - gy;
    const gp = new THREE.Mesh(gatePostGeo, mats.timberMat);
    gp.position.set(gx, ly + 1.55, -halfD);
    gp.castShadow = true;
    const lantern = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.24, 0)), mats.lanternGlowMat);
    lantern.position.set(gx, ly + 3.28, -halfD);
    g.add(gp, lantern);
  }
  const crossbeam = new THREE.Mesh(track(new THREE.BoxGeometry(gateHalfW * 2 + 0.9, 0.34, 0.42)), mats.timberMat);
  crossbeam.position.set(0, 3.12, -halfD);
  crossbeam.castShadow = true;
  g.add(crossbeam);

  const mineLabelBanner = track(createFloatingLabelTexture('เหมืองแร่ผนึกคริสตั้น', '#38bdf8', 'ขุด 5วิ (ถุงมือ 3วิ) · ระบบออโต้ขุด', 'npc'));
  const mineLabelMat = track(new THREE.SpriteMaterial({ map: mineLabelBanner.texture, transparent: true, depthWrite: false }));
  const mineLabel = new THREE.Sprite(mineLabelMat);
  mineLabel.position.set(0, 4.35, -halfD);
  mineLabel.scale.set(1.32 * mineLabelBanner.aspectRatio, 1.32, 1);
  g.add(mineLabel);

  // 5 Crystal Ore Piles inside the fenced yard
  const crystalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7ef9ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.32,
      flatShading: true,
    }),
  );
  const goldVeinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xd97706,
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.65,
      flatShading: true,
    }),
  );
  const oreOffsets: Array<[number, number]> = [
    [-5.8, -3.2],
    [5.8, -3.2],
    [0.0, 0.4],
    [-5.4, 4.4],
    [5.4, 4.4],
  ];
  const baseRockGeo = track(new THREE.DodecahedronGeometry(0.92, 0));
  const crystalSpireGeo = track(new THREE.ConeGeometry(0.22, 1.15, 5));
  const goldNuggetGeo = track(new THREE.OctahedronGeometry(0.16, 0));
  const haloRingGeo = track(new THREE.RingGeometry(1.15, 1.38, 28));

  oreOffsets.forEach(([ox, oz], idx) => {
    const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, ox, oz);
    const wy = groundHeightAt(wx, wz, biome);
    const ly = wy - gy;

    const oreGroup = new THREE.Group();
    oreGroup.position.set(ox, ly, oz);
    g.add(oreGroup);

    // Granite base mound
    const mound = new THREE.Mesh(baseRockGeo, mats.darkRockMat);
    mound.scale.set(1.15, 0.55, 1.05);
    mound.position.y = 0.25;
    mound.rotation.y = idx * 1.1;
    mound.castShadow = true;
    mound.receiveShadow = true;
    oreGroup.add(mound);

    const crystals: THREE.Mesh[] = [];
    for (let c = 0; c < 5; c++) {
      const ang = (c / 5) * Math.PI * 2 + idx * 0.5;
      const dist = c === 0 ? 0.05 : 0.42;
      const spireMat = track(crystalMat.clone());
      const spire = new THREE.Mesh(crystalSpireGeo, spireMat);
      const hScale = c === 0 ? 1.28 : 0.72 + (c % 2) * 0.26;
      spire.scale.set(0.85, hScale, 0.85);
      spire.position.set(Math.cos(ang) * dist, 0.52 + hScale * 0.34, Math.sin(ang) * dist);
      spire.rotation.set(Math.sin(ang) * 0.28, ang, -Math.cos(ang) * 0.28);
      spire.castShadow = true;
      oreGroup.add(spire);
      crystals.push(spire);

      // Matching golden flecks embedded around the crystal seams
      if (c > 0) {
        const gAng = ang + 0.42;
        const nugget = new THREE.Mesh(goldNuggetGeo, goldVeinMat);
        nugget.position.set(Math.cos(gAng) * 0.62, 0.38 + (c % 2) * 0.14, Math.sin(gAng) * 0.62);
        nugget.rotation.set(ang, gAng, 0.4);
        nugget.scale.set(1.1, 0.85, 0.9);
        oreGroup.add(nugget);
      }
    }

    const haloMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const haloRing = new THREE.Mesh(haloRingGeo, haloMat);
    haloRing.rotation.x = -Math.PI * 0.5;
    haloRing.position.y = 0.08;
    oreGroup.add(haloRing);

    colliders.push({ x: wx, z: wz, radius: 1.02 });
    miningOres.push({
      id: `village_ore_${idx + 1}`,
      name: `กองแร่ผนึกคริสตั้น #${idx + 1}`,
      x: wx,
      y: wy,
      z: wz,
      group: oreGroup,
      crystals,
      haloRing,
      hitFlash: 0,
    });
  });
  return;
  }

  if (lm.kind === 'pharaoh_entrance') {
    const cosRot = Math.cos(lm.rotY);
    const sinRot = Math.sin(lm.rotY);

    // 1. Mount mapfalo-v1.glb monument at the corner, color-tuned to Ghost Wasteland's twilight-slate atmosphere
    const glbAnchor = new THREE.Group();
    glbAnchor.position.set(0, -0.06, -1.8);
    g.add(glbAnchor);

    let mounted = false;
    let disposed = false;
    let unsubReady: (() => void) | null = null;
    const mountPharaohGateGlb = () => {
      if (disposed || mounted) return;
      const asset = getCachedMapfaloGlbAsset();
      if (!asset) return;
      mounted = true;
      const propGroup = instantiateGlbProp(asset, track, {
        tintHex: 0xd9cde8,
        roughness: 0.76,
        metalness: 0.05,
        envMapIntensity: 0.95,
        emissiveHex: 0x322518,
        emissiveIntensity: 0.14,
        castShadow: true,
        receiveShadow: true,
      });
      propGroup.scale.setScalar(7.2);
      glbAnchor.add(propGroup);
    };

    if (getCachedMapfaloGlbAsset()) {
      mountPharaohGateGlb();
    } else {
      void preloadMapfaloGlbModel();
      unsubReady = onMapfaloGlbReady(() => {
        mountPharaohGateGlb();
      });
    }
    track({
      dispose: () => {
        disposed = true;
        unsubReady?.();
        unsubReady = null;
      },
    });

    // Monument foundation pad & side flanking colliders (leaving the portal approach clear!)
    const basePlinth = new THREE.Mesh(
      track(new THREE.BoxGeometry(15.6, 1.35, 13.8)),
      mats.stoneMat,
    );
    basePlinth.position.set(0, -0.62, -1.8);
    basePlinth.receiveShadow = true;
    g.add(basePlinth);

    const monumentColliders: Array<[number, number, number]> = [
      [-5.2, -1.5, 2.2],
      [5.2, -1.5, 2.2],
      [-5.4, -5.6, 2.4],
      [5.4, -5.6, 2.4],
      [0, -6.4, 3.0],
      [-4.8, 2.4, 1.9],
      [4.8, 2.4, 1.9],
    ];
    for (const [cx, cz, cr] of monumentColliders) {
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, cx, cz);
      colliders.push({ x: wx, z: wz, radius: cr });
    }

    // 2. Continuous stone approach pavers leading out toward the Ghost Wasteland clearing
    for (let s = 0; s < 8; s++) {
      const slabZ = 3.2 + s * 2.0;
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ);
      const [wxFront, wzFront] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ + 1.0);
      const [wxBack, wzBack] = localToWorldXZ(lm.x, lm.z, lm.rotY, 0, slabZ - 1.0);
      const hMid = groundHeightAt(wx, wz, biome);
      const pitchX = -Math.atan2(
        groundHeightAt(wxFront, wzFront, biome) - groundHeightAt(wxBack, wzBack, biome),
        2.0,
      );
      const topLocalY = (hMid - gy) + 0.08;
      const slabW = 5.8 - s * 0.1;
      const slab = new THREE.Mesh(track(new THREE.BoxGeometry(slabW, 1.4, 2.24)), mats.stoneMat);
      slab.position.set(0, topLocalY - 0.7, slabZ);
      slab.rotation.x = pitchX;
      slab.receiveShadow = true;
      g.add(slab);

      platforms.push({
        kind: 'box',
        x: wx,
        z: wz,
        topY: hMid + 0.08,
        halfW: slabW * 0.5,
        halfD: 1.14,
        cosYaw: cosRot,
        sinYaw: sinRot,
      });
    }

    // 3. Exactly 4 Realistic Stone Torches flanking the front gateway approach
    const torchPostGeo = track(new THREE.CylinderGeometry(0.32, 0.48, 2.55, 6));
    const torchBowlGeo = track(new THREE.CylinderGeometry(0.56, 0.28, 0.38, 8));
    const torchCoalGeo = track(new THREE.CylinderGeometry(0.42, 0.32, 0.12, 8));

    const torchFrontCoords: Array<[number, number, number]> = [
      [-3.4, 6.2, 1.0],
      [3.4, 6.2, 1.0],
      [-3.4, 10.8, 1.0],
      [3.4, 10.8, 1.0],
    ];

    for (let t = 0; t < torchFrontCoords.length; t++) {
      const [bx, zOff, sc] = torchFrontCoords[t];
      const [wx, wz] = localToWorldXZ(lm.x, lm.z, lm.rotY, bx, zOff);
      const worldBaseY = groundHeightAt(wx, wz, biome);
      const localBaseY = worldBaseY - gy;

      const torchGroup = new THREE.Group();
      torchGroup.position.set(bx, localBaseY, zOff);
      torchGroup.scale.setScalar(sc);

      const post = new THREE.Mesh(torchPostGeo, mats.stoneMat);
      post.position.y = 1.22;
      post.castShadow = true;
      const bowl = new THREE.Mesh(torchBowlGeo, mats.ironMat);
      bowl.position.y = 2.58;
      const coal = new THREE.Mesh(torchCoalGeo, mats.coalEmberMat);
      coal.position.y = 2.74;

      torchGroup.add(post, bowl, coal);
      g.add(torchGroup);

      colliders.push({ x: wx, z: wz, radius: 0.58 * sc });
      torchCluster.addSite({
        x: wx,
        y: worldBaseY + 2.74 * sc,
        z: wz,
        scale: 1.18 * sc,
        range: 24,
        baseIntensity: 18,
      });
    }

    // 4. Overhead Entrance Banner
    const signBanner = track(
      createFloatingLabelTexture(
        lm.label || 'ทางเข้าวิหารแห่งฟาโร',
        '#fbbf24',
        'โถงศิลาศักดิ์สิทธิ์',
        'portal',
      ),
    );
    const signSprite = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: signBanner.texture,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    signSprite.position.set(0, 9.6, 3.2);
    signSprite.scale.set(1.65 * signBanner.aspectRatio, 1.65, 1);
    g.add(signSprite);
    return;
  }

  // ghost_crypt
  const obelisk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.5, 1.05, 5.4, 4)), mats.stoneMat);
  obelisk.position.y = 1.9;
  obelisk.castShadow = true;
  const wisp = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.4, 0)), mats.lanternGlowMat);
  wisp.position.set(0, 5.1, 0);
  const tomb = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 2.0, 0.36)), mats.stoneMat);
  tomb.position.set(1.9, 0.65, 0.9);
  tomb.rotation.z = -0.12;
  g.add(obelisk, wisp, tomb);
  colliders.push({ x: lm.x, z: lm.z, radius: 1.1 });
}

function buildPortalGate(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  pDef: PortalDef,
  biome: WorldMapData['biome'],
  colliders: WorldCollider[],
  track: TrackDisposableFn,
  stoneMat: THREE.MeshStandardMaterial,
  portalSpinners: PortalSpinnerEntry[],
): PortalRuntime {
  const gy = groundHeightAt(pDef.x, pDef.z, biome);
  const rotY = pDef.rotY ?? 0;
  const group = new THREE.Group();
  group.position.set(pDef.x, gy, pDef.z);
  group.rotation.y = rotY;
  scene.add(group);

  const colorNum = Number.parseInt(pDef.colorHex.replace('#', ''), 16) || 0x38bdf8;

  const goldTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0x92400e,
      emissiveIntensity: 0.4,
      metalness: 0.88,
      roughness: 0.25,
    }),
  );

  // 1. Stepped Stone Dais & Inlaid Runic Trim
  const dais = new THREE.Mesh(track(new THREE.CylinderGeometry(2.85, 3.35, 1.05, 16)), stoneMat);
  dais.position.y = -0.26;
  dais.receiveShadow = true;
  group.add(dais);

  const daisTrim = new THREE.Mesh(track(new THREE.TorusGeometry(2.75, 0.08, 8, 32)), goldTrimMat);
  daisTrim.rotation.x = Math.PI / 2;
  daisTrim.position.y = 0.26;
  group.add(daisTrim);

  // Ground Glowing Magic Rune Halo
  const groundHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.magicRuneRing,
      color: colorNum,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const groundHalo = new THREE.Mesh(track(new THREE.CircleGeometry(2.65, 32)), groundHaloMat);
  groundHalo.rotation.x = -Math.PI / 2;
  groundHalo.position.y = 0.29;
  group.add(groundHalo);

  // 2. Carved Twin Gate Pillars, Capitals & Glowing Finial Crystals
  const crystalFinialMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorNum,
      emissiveIntensity: 2.1,
      roughness: 0.15,
    }),
  );
  const finials: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 4.5, 0.72)), stoneMat);
    pillar.position.set(side * 2.18, 1.92, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;

    const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(1.02, 0.52, 1.02)), stoneMat);
    plinth.position.set(side * 2.18, 0.45, 0);
    plinth.castShadow = true;

    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 0.34, 0.96)), goldTrimMat);
    cap.position.set(side * 2.18, 4.22, 0);

    const finial = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.32, 0)), crystalFinialMat);
    finial.scale.set(0.78, 1.48, 0.78);
    finial.position.set(side * 2.18, 4.58, 0);
    finials.push(finial);

    group.add(pillar, plinth, cap, finial);
    const [wx, wz] = localToWorldXZ(pDef.x, pDef.z, rotY, side * 2.18, 0);
    colliders.push(
      biome === 'pharaoh_temple'
        ? { x: wx, z: wz, radius: 0.54, minY: gy - 2, maxY: gy + 10 }
        : { x: wx, z: wz, radius: 0.54 },
    );
  }

  // Carved Stone Arch & Keystone Crown bridging the pillars
  const archSpan = 5;
  for (let a = 0; a < archSpan; a++) {
    const frac = (a + 0.5) / archSpan;
    const ang = Math.PI * (0.12 + frac * 0.76);
    const ax = Math.cos(ang) * 2.16;
    const ay = 3.65 + Math.sin(ang) * 1.15;
    const voussoir = new THREE.Mesh(
      track(new THREE.BoxGeometry(a === 2 ? 0.92 : 0.78, a === 2 ? 0.68 : 0.48, 0.76)),
      a === 2 ? goldTrimMat : stoneMat,
    );
    voussoir.position.set(ax, ay, 0);
    voussoir.rotation.z = ang - Math.PI / 2;
    voussoir.castShadow = true;
    group.add(voussoir);
  }
  const keystoneGem = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.28, 0)), crystalFinialMat);
  keystoneGem.position.set(0, 4.82, 0.38);
  group.add(keystoneGem);

  // 3. Dual Counter-Rotating Dimensional Torus Rings
  const outerRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: colorNum,
      emissiveIntensity: 1.45,
      metalness: 0.72,
      roughness: 0.2,
    }),
  );
  const outerRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.84, 0.11, 10, 36)), outerRingMat);
  outerRing.position.y = 2.28;

  const innerRingMat = track(
    new THREE.MeshBasicMaterial({
      color: colorNum,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    }),
  );
  const innerRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.64, 0.065, 8, 36)), innerRingMat);
  innerRing.position.y = 2.28;

  // 4. Layered Spiral Arcane Vortex Discs
  const vortexTex = track(createPortalVortexTexture(pDef.colorHex));
  const vortexMat = track(
    new THREE.MeshBasicMaterial({
      map: vortexTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const vortexDisc = new THREE.Mesh(track(new THREE.CircleGeometry(1.66, 36)), vortexMat);
  vortexDisc.position.set(0, 2.28, 0.02);

  const innerDiscMat = track(
    new THREE.MeshBasicMaterial({
      map: vortexTex,
      color: colorNum,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const innerDisc = new THREE.Mesh(track(new THREE.CircleGeometry(1.18, 32)), innerDiscMat);
  innerDisc.position.set(0, 2.28, -0.02);

  // 5. Rising Swirling Portal Energy Particles
  const pCount = 14;
  const pPosArr = new Float32Array(pCount * 3);
  const particleBase = new Float32Array(pCount * 3);
  for (let p = 0; p < pCount; p++) {
    const a = (p / pCount) * Math.PI * 2;
    const rad = 1.15 + (p % 3) * 0.35;
    const spd = 0.24 + (p % 4) * 0.05;
    particleBase[p * 3] = a;
    particleBase[p * 3 + 1] = rad;
    particleBase[p * 3 + 2] = spd;
    pPosArr[p * 3] = Math.cos(a) * rad;
    pPosArr[p * 3 + 1] = 0.4 + (p / pCount) * 3.8;
    pPosArr[p * 3 + 2] = Math.sin(a) * 0.4;
  }
  const pGeo = track(new THREE.BufferGeometry());
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPosArr, 3));
  const pMat = track(
    new THREE.PointsMaterial({
      map: textures.sparkSprite,
      color: colorNum,
      size: 0.38,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const particles = new THREE.Points(pGeo, pMat);

  const labelBanner = track(createFloatingLabelTexture(`ประตูวาป: ${pDef.label}`, pDef.colorHex, undefined, 'portal'));
  const labelMat = track(
    new THREE.SpriteMaterial({
      map: labelBanner.texture,
      transparent: true,
      depthWrite: false,
    }),
  );
  const labelSprite = new THREE.Sprite(labelMat);
  labelSprite.position.set(0, 5.85, 0);
  labelSprite.scale.set(1.06 * labelBanner.aspectRatio, 1.06, 1);

  group.add(outerRing, innerRing, vortexDisc, innerDisc, particles, labelSprite);

  portalSpinners.push({
    group,
    x: pDef.x,
    z: pDef.z,
    outerRing,
    innerRing,
    vortexDisc,
    innerDisc,
    groundHalo,
    finials,
    particles,
    particleBase,
  });

  return {
    def: pDef,
    position: new THREE.Vector3(pDef.x, gy, pDef.z),
    group,
  };
}
