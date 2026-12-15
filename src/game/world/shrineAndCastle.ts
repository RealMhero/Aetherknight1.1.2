import * as THREE from 'three';
import type { WorldMapData } from '../mapData';
import { groundHeightAt } from '../terrain';
import type { ProceduralTexturePack } from '../textures';
import type {
  InteractiveCrystal,
  TrackDisposableFn,
  WalkablePlatform,
  WorldCollider,
} from './types';

export interface ShrineAndCastleController {
  update: (dt: number, sceneryClock: number, freezeScenery: boolean) => void;
}

export function buildShrineAndCastle(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  mapData: WorldMapData,
  colliders: WorldCollider[],
  platforms: WalkablePlatform[],
  _crystals: InteractiveCrystal[],
  track: TrackDisposableFn,
): ShrineAndCastleController {
  const biome = mapData.biome;
  const showShrineAndCastle = biome === 'heaven_forest';

  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.castleStoneColor,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.25,
      color: biome === 'demon_cave' ? 0x5c363a : biome === 'ghost_wasteland' ? 0x5e5775 : 0xa4b0ac,
      roughness: 0.85,
      metalness: 0.06,
    }),
  );

  const shrineX = mapData.shrineCenter.x;
  const shrineZ = mapData.shrineCenter.z;

  if (showShrineAndCastle) {
    const shrineGroup = new THREE.Group();
    const shrineY = groundHeightAt(shrineX, shrineZ, biome);
    shrineGroup.position.set(shrineX, shrineY, shrineZ);
    scene.add(shrineGroup);

    const runeGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      }),
    );

    const dais1 = new THREE.Mesh(track(new THREE.CylinderGeometry(5.6, 6.2, 0.45, 24)), stoneMat);
    dais1.position.y = 0.22;
    dais1.receiveShadow = true;
    shrineGroup.add(dais1);
    platforms.push({ kind: 'cylinder', x: shrineX, z: shrineZ, radius: 5.85, topY: shrineY + 0.445 });

    const dais2 = new THREE.Mesh(track(new THREE.CylinderGeometry(4.1, 4.5, 0.4, 24)), stoneMat);
    dais2.position.y = 0.62;
    dais2.receiveShadow = true;
    shrineGroup.add(dais2);
    platforms.push({ kind: 'cylinder', x: shrineX, z: shrineZ, radius: 4.25, topY: shrineY + 0.82 });

    const shrineStepDefs = [
      { zOff: 6.45, w: 3.4, d: 1.25, yTop: 0.24 },
      { zOff: 4.85, w: 3.0, d: 1.25, yTop: 0.64 },
    ];
    for (const st of shrineStepDefs) {
      const stepH = st.yTop + 0.35;
      const stepMesh = new THREE.Mesh(track(new THREE.BoxGeometry(st.w, stepH, st.d)), stoneMat);
      stepMesh.position.set(0, st.yTop - stepH * 0.5, st.zOff);
      stepMesh.receiveShadow = true;
      shrineGroup.add(stepMesh);
      platforms.push({
        kind: 'box',
        x: shrineX,
        z: shrineZ + st.zOff,
        halfW: st.w * 0.5,
        halfD: st.d * 0.5,
        cosYaw: 1,
        sinYaw: 0,
        topY: shrineY + st.yTop,
      });
    }

    const terraceSites: Array<{ x: number; z: number; yaw: number; tiers: number }> = [
      { x: 10.5, z: -15.5, yaw: -0.45, tiers: 3 },
      { x: -11.5, z: -17.5, yaw: 0.52, tiers: 3 },
      { x: 15.0, z: 10.5, yaw: -1.1, tiers: 2 },
      { x: -15.5, z: 9.0, yaw: 1.2, tiers: 2 },
    ];
    for (const site of terraceSites) {
      const baseY = groundHeightAt(site.x, site.z, biome);
      const cosY = Math.cos(site.yaw);
      const sinY = Math.sin(site.yaw);
      for (let t = 0; t < site.tiers; t++) {
        const tierRadius = 3.2 - t * 0.85;
        const tierTopOffset = (t + 1) * 0.42;
        const tierHeight = tierTopOffset + 0.5;
        const slab = new THREE.Mesh(
          track(new THREE.CylinderGeometry(tierRadius, tierRadius + 0.25, tierHeight, 10)),
          stoneMat,
        );
        slab.position.set(site.x, baseY + tierTopOffset - tierHeight * 0.5, site.z);
        slab.rotation.y = site.yaw;
        slab.receiveShadow = true;
        scene.add(slab);
        platforms.push({
          kind: 'cylinder',
          x: site.x,
          z: site.z,
          radius: tierRadius + 0.08,
          topY: baseY + tierTopOffset,
        });

        if (t === 0) {
          const sx = site.x + sinY * (tierRadius + 0.45);
          const sz = site.z + cosY * (tierRadius + 0.45);
          const stepTop = baseY + 0.22;
          const stepMesh = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.72, 1.35)), stoneMat);
          stepMesh.position.set(sx, stepTop - 0.36, sz);
          stepMesh.rotation.y = site.yaw;
          stepMesh.receiveShadow = true;
          scene.add(stepMesh);
          platforms.push({
            kind: 'box',
            x: sx,
            z: sz,
            halfW: 1.05,
            halfD: 0.68,
            cosYaw: cosY,
            sinYaw: sinY,
            topY: stepTop,
          });
        }
      }
    }

    const runeRing = new THREE.Mesh(track(new THREE.RingGeometry(2.6, 2.85, 32)), runeGlowMat);
    runeRing.rotation.x = -Math.PI / 2;
    runeRing.position.y = 0.835;
    shrineGroup.add(runeRing);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 5.4, 0.95)), stoneMat);
      pillar.position.set(side * 3.1, 3.2, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      shrineGroup.add(pillar);
      colliders.push({ x: shrineX + side * 3.1, z: shrineZ, radius: 0.72 });

      const runeBand = new THREE.Mesh(track(new THREE.BoxGeometry(1.0, 0.24, 1.0)), runeGlowMat);
      runeBand.position.set(side * 3.1, 3.4, 0);
      shrineGroup.add(runeBand);
    }
    const archBeam = new THREE.Mesh(track(new THREE.BoxGeometry(7.8, 0.9, 1.25)), stoneMat);
    archBeam.position.set(0, 6.1, 0);
    archBeam.castShadow = true;
    shrineGroup.add(archBeam);
  }

  // Interactive map crystals have been removed for smoother performance across all maps.

  // Floating Sky Castle (only in ป่าใต้ภูเขาสวรรค์!)
  let castleRoot: THREE.Group | null = null;
  let castleBasePos = new THREE.Vector3();
  let haloRing1: THREE.Mesh | null = null;
  let haloRing2: THREE.Mesh | null = null;
  let coreCrystal: THREE.Mesh | null = null;
  const orbitRocks: Array<{ mesh: THREE.Mesh; radius: number; speed: number; phase: number; yOff: number }> = [];

  if (showShrineAndCastle) {
    castleRoot = new THREE.Group();
    castleBasePos = new THREE.Vector3(mapData.castlePos.x, mapData.castlePos.y, mapData.castlePos.z);
    castleRoot.position.copy(castleBasePos);
    scene.add(castleRoot);

    const castleWallMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.castleStoneColor,
        bumpMap: textures.castleStoneBump,
        bumpScale: 0.2,
        color: 0xe2e8f0,
        roughness: 0.65,
        metalness: 0.08,
      }),
    );
    const castleRoofMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x2558a8,
        roughness: 0.36,
        metalness: 0.32,
      }),
    );
    const castleGoldMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf6c453,
        emissive: 0x9a6510,
        emissiveIntensity: 0.35,
        roughness: 0.24,
        metalness: 0.88,
      }),
    );
    const castleIslandRockMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.stoneRockColor,
        bumpMap: textures.stoneRockBump,
        bumpScale: 0.42,
        roughnessMap: textures.stoneRockRoughness,
        color: 0x828c92,
        roughness: 0.9,
        metalness: 0.04,
      }),
    );
    const castleWindowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.75,
        roughness: 0.2,
      }),
    );
    const manaCoreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x0ea5e9,
        emissiveIntensity: 2.0,
        roughness: 0.15,
      }),
    );

    const islandTop = new THREE.Mesh(track(new THREE.CylinderGeometry(24, 21, 5.2, 14)), castleIslandRockMat);
    islandTop.position.y = -2.4;
    castleRoot.add(islandTop);

    const islandMid = new THREE.Mesh(track(new THREE.ConeGeometry(21, 22, 11)), castleIslandRockMat);
    islandMid.rotation.x = Math.PI;
    islandMid.position.y = -15.5;
    castleRoot.add(islandMid);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const spike = new THREE.Mesh(track(new THREE.ConeGeometry(5.5, 14, 7)), castleIslandRockMat);
      spike.rotation.x = Math.PI;
      spike.position.set(Math.cos(a) * 12.5, -10.5 - (i % 2) * 2.5, Math.sin(a) * 12.5);
      castleRoot.add(spike);
    }

    const islandGrass = new THREE.Mesh(
      track(new THREE.CylinderGeometry(23.5, 24.1, 1.1, 16)),
      track(new THREE.MeshStandardMaterial({ color: 0x4b8a44, roughness: 0.85 })),
    );
    islandGrass.position.y = 0.5;
    castleRoot.add(islandGrass);

    coreCrystal = new THREE.Mesh(track(new THREE.OctahedronGeometry(4.2, 0)), manaCoreMat);
    coreCrystal.scale.set(0.85, 1.8, 0.85);
    coreCrystal.position.y = -27.5;
    castleRoot.add(coreCrystal);

    const waterfallMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xa5f3fc,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const waterfall = new THREE.Mesh(track(new THREE.PlaneGeometry(3.4, 34, 1, 1)), waterfallMat);
    waterfall.position.set(-14, -17, 16);
    waterfall.rotation.y = 0.45;
    castleRoot.add(waterfall);

    const wallRing = new THREE.Mesh(track(new THREE.CylinderGeometry(17.5, 18.2, 7.2, 8, 1, true)), castleWallMat);
    wallRing.position.y = 4.6;
    castleRoot.add(wallRing);

    const innerFloor = new THREE.Mesh(track(new THREE.CylinderGeometry(17.4, 17.4, 1.0, 8)), castleWallMat);
    innerFloor.position.y = 1.5;
    castleRoot.add(innerFloor);

    const keepBase = new THREE.Mesh(track(new THREE.BoxGeometry(13.5, 14, 13.5)), castleWallMat);
    keepBase.position.y = 8.5;
    castleRoot.add(keepBase);

    const keepRoof = new THREE.Mesh(track(new THREE.ConeGeometry(10.5, 11, 4)), castleRoofMat);
    keepRoof.rotation.y = Math.PI / 4;
    keepRoof.position.y = 21;
    castleRoot.add(keepRoof);

    const centralSpire = new THREE.Mesh(track(new THREE.CylinderGeometry(2.8, 3.6, 17, 12)), castleWallMat);
    centralSpire.position.y = 23.5;
    castleRoot.add(centralSpire);

    const centralRoof = new THREE.Mesh(track(new THREE.ConeGeometry(3.6, 10.5, 12)), castleRoofMat);
    centralRoof.position.y = 37.2;
    castleRoot.add(centralRoof);

    const spireFinial = new THREE.Mesh(track(new THREE.OctahedronGeometry(1.1, 0)), castleGoldMat);
    spireFinial.position.y = 43.2;
    castleRoot.add(spireFinial);

    const roseWindow = new THREE.Mesh(track(new THREE.CircleGeometry(2.4, 16)), castleWindowMat);
    roseWindow.position.set(0, 11.2, 6.82);
    castleRoot.add(roseWindow);

    const turretOffsets: Array<[number, number, number]> = [
      [-12.5, 12.5, 15],
      [12.5, 12.5, 15],
      [-12.5, -12.5, 17],
      [12.5, -12.5, 17],
    ];
    turretOffsets.forEach(([tx, tz, th]) => {
      const tower = new THREE.Mesh(track(new THREE.CylinderGeometry(2.3, 2.7, th, 12)), castleWallMat);
      tower.position.set(tx, th * 0.5 + 1, tz);
      castleRoot!.add(tower);

      const tRoof = new THREE.Mesh(track(new THREE.ConeGeometry(3.0, 6.8, 12)), castleRoofMat);
      tRoof.position.set(tx, th + 4.4, tz);
      castleRoot!.add(tRoof);

      const tGold = new THREE.Mesh(track(new THREE.SphereGeometry(0.48, 8, 8)), castleGoldMat);
      tGold.position.set(tx, th + 8.0, tz);
      castleRoot!.add(tGold);

      const tWin = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 2.1, 0.25)), castleWindowMat);
      tWin.position.set(tx, th * 0.68, tz + 2.45);
      castleRoot!.add(tWin);
    });

    const satIsland = new THREE.Group();
    satIsland.position.set(30, 3, 6);
    castleRoot.add(satIsland);
    const satRock = new THREE.Mesh(track(new THREE.ConeGeometry(7.2, 13, 8)), castleIslandRockMat);
    satRock.rotation.x = Math.PI;
    satRock.position.y = -6.5;
    satIsland.add(satRock);
    const satTower = new THREE.Mesh(track(new THREE.CylinderGeometry(2.4, 2.8, 14, 10)), castleWallMat);
    satTower.position.y = 7;
    satIsland.add(satTower);
    const satRoof = new THREE.Mesh(track(new THREE.ConeGeometry(3.2, 7.2, 10)), castleRoofMat);
    satRoof.position.y = 17.5;
    satIsland.add(satRoof);

    const skyBridge = new THREE.Mesh(track(new THREE.BoxGeometry(15, 1.3, 3.2)), castleWallMat);
    skyBridge.position.set(22, 3.2, 3);
    skyBridge.rotation.y = -0.22;
    castleRoot.add(skyBridge);

    haloRing1 = new THREE.Mesh(track(new THREE.TorusGeometry(9.2, 0.24, 8, 24)), castleGoldMat);
    haloRing1.position.y = 29;
    haloRing1.rotation.x = Math.PI * 0.42;
    castleRoot.add(haloRing1);

    haloRing2 = new THREE.Mesh(track(new THREE.TorusGeometry(6.5, 0.18, 8, 20)), manaCoreMat);
    haloRing2.position.y = 33;
    haloRing2.rotation.x = -Math.PI * 0.36;
    castleRoot.add(haloRing2);

    const orbitRockGeo = track(new THREE.DodecahedronGeometry(1.4, 0));
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(orbitRockGeo, castleIslandRockMat);
      m.scale.setScalar(0.75 + (i % 2) * 0.45);
      castleRoot.add(m);
      orbitRocks.push({
        mesh: m,
        radius: 26 + (i % 2) * 6.0,
        speed: 0.18 + (i % 3) * 0.06,
        phase: (i / 4) * Math.PI * 2,
        yOff: -12 + (i % 3) * 6.0,
      });
    }
  }

  return {
    update: (dt: number, sceneryClock: number, freezeScenery: boolean) => {
      if (!freezeScenery && castleRoot && haloRing1 && haloRing2 && coreCrystal) {
        castleRoot.position.y = castleBasePos.y + Math.sin(sceneryClock * 0.55) * 1.15;
        haloRing1.rotation.z = sceneryClock * 0.24;
        haloRing2.rotation.z = -sceneryClock * 0.38;
        coreCrystal.rotation.y = sceneryClock * 0.5;

        for (let i = 0; i < orbitRocks.length; i++) {
          const r = orbitRocks[i];
          const ang = r.phase + sceneryClock * r.speed;
          r.mesh.position.set(
            Math.cos(ang) * r.radius,
            r.yOff + Math.sin(sceneryClock * 1.1 + r.phase) * 0.9,
            Math.sin(ang) * r.radius,
          );
          r.mesh.rotation.y += dt * 0.4;
        }
      }
    },
  };
}
