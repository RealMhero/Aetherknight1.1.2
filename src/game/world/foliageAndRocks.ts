import * as THREE from 'three';
import type { WorldMapData } from '../mapData';
import type { QualityLevel } from '../settings';
import { groundHeightAt } from '../terrain';
import type { ProceduralTexturePack } from '../textures';
import {
  getCachedTreeGlbAsset,
  onTreeGlbModelReady,
  preloadTreeGlbModel,
} from './treeModel';
import type { TrackDisposableFn, WorldCollider } from './types';

export interface FoliageAndRocksController {
  update: (sceneryClock: number) => void;
  setQuality: (quality: QualityLevel, shadowsEnabled: boolean, isMobile: boolean) => void;
}

function buildHeadstoneGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, 0);
  shape.lineTo(0.46, 0);
  shape.lineTo(0.42, 1.15);
  shape.absarc(0, 1.15, 0.42, 0, Math.PI, false);
  shape.lineTo(-0.46, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.12);
  geo.computeVertexNormals();
  return geo;
}

function mergeTwoGeometries(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const ga = a.index ? a.toNonIndexed() : a.clone();
  const gb = b.index ? b.toNonIndexed() : b.clone();
  ga.computeVertexNormals();
  gb.computeVertexNormals();

  const posA = ga.getAttribute('position') as THREE.BufferAttribute;
  const posB = gb.getAttribute('position') as THREE.BufferAttribute;
  const normA = ga.getAttribute('normal') as THREE.BufferAttribute;
  const normB = gb.getAttribute('normal') as THREE.BufferAttribute;
  const uvA = ga.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const uvB = gb.getAttribute('uv') as THREE.BufferAttribute | undefined;

  const totalCount = posA.count + posB.count;
  const positions = new Float32Array(totalCount * 3);
  const normals = new Float32Array(totalCount * 3);
  const uvs = new Float32Array(totalCount * 2);

  positions.set(posA.array as Float32Array, 0);
  positions.set(posB.array as Float32Array, posA.count * 3);
  normals.set(normA.array as Float32Array, 0);
  normals.set(normB.array as Float32Array, normA.count * 3);
  if (uvA) uvs.set(uvA.array as Float32Array, 0);
  if (uvB) uvs.set(uvB.array as Float32Array, posA.count * 2);

  ga.dispose();
  gb.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

function buildGraveCrossGeometry(): THREE.BufferGeometry {
  const post = new THREE.BoxGeometry(0.18, 1.85, 0.14);
  post.translate(0, 0.925, 0);
  const beam = new THREE.BoxGeometry(0.96, 0.16, 0.13);
  beam.translate(0, 1.32, 0);
  const cross = mergeTwoGeometries(post, beam);
  post.dispose();
  beam.dispose();
  return cross;
}

export function buildFoliageAndRocks(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  mapData: WorldMapData,
  colliders: WorldCollider[],
  rand: () => number,
  track: TrackDisposableFn,
): FoliageAndRocksController {
  const biome = mapData.biome;
  const treeCoords = mapData.treeCoords;
  const playableRadius = mapData.playableRadius;
  const treeCount = treeCoords.length;

  const isHeavenForest = biome === 'heaven_forest';
  const isVillage = biome === 'village';
  const isDeadForest = biome === 'ghost_wasteland';
  const isCave = biome === 'demon_cave';
  const isPharaohTemple = biome === 'pharaoh_temple';
  const usesGlbTree = isHeavenForest || isVillage || isDeadForest;

  const uLeafWindTime = { value: 0 };

  const buildLeafClusterGeo = (): THREE.BufferGeometry => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const planes = 3;
    let vOff = 0;

    for (let p = 0; p < planes; p++) {
      const yaw = (p / planes) * Math.PI;
      const tilt = p === 0 ? 0.3 : p === 1 ? -0.34 : 0.08;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      const grid = 1;
      const size = 2.52;
      for (let iy = 0; iy <= grid; iy++) {
        for (let ix = 0; ix <= grid; ix++) {
          const u = ix / grid;
          const v = iy / grid;
          const lx = (u - 0.5) * size;
          const ly = (v - 0.5) * size;
          const domeZ = (1 - ((u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5)) * 2.2) * 0.34;

          const ty = ly * cosT - domeZ * sinT;
          const tz = ly * sinT + domeZ * cosT;
          const wx = lx * cosY + tz * sinY;
          const wz = -lx * sinY + tz * cosY;

          positions.push(wx, ty, wz);
          const nx = sinY * 0.35;
          const ny = 0.85;
          const nz = cosY * 0.35;
          const nLen = Math.hypot(nx, ny, nz);
          normals.push(nx / nLen, ny / nLen, nz / nLen);
          uvs.push(u, v);
        }
      }

      for (let iy = 0; iy < grid; iy++) {
        for (let ix = 0; ix < grid; ix++) {
          const a = vOff + iy * (grid + 1) + ix;
          const b = a + 1;
          const c = a + (grid + 1);
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
      vOff += (grid + 1) * (grid + 1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  };

  const leafClusterGeo = track(buildLeafClusterGeo());
  const leafMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.treeLeafColor,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02,
    }),
  );
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLeafWindTime = uLeafWindTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLeafWindTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instWorld = instanceMatrix[3].xyz;
        float rustle = sin(uLeafWindTime * 2.1 + instWorld.x * 0.35 + instWorld.z * 0.28 + position.x * 1.4) * 0.095;
        float rustleY = cos(uLeafWindTime * 2.7 + instWorld.z * 0.4 + position.y * 1.2) * 0.055;
        transformed.x += rustle;
        transformed.y += rustleY;`,
      );
  };

  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();

  let glbTreeInst: THREE.InstancedMesh | null = null;
  let graveMoundInst: THREE.InstancedMesh | null = null;
  let headstoneInst: THREE.InstancedMesh | null = null;
  let plinthInst: THREE.InstancedMesh | null = null;
  let crossInst: THREE.InstancedMesh | null = null;
  let disposed = false;
  let unsubTreeReady: (() => void) | null = null;

  track({
    dispose: () => {
      disposed = true;
      unsubTreeReady?.();
      unsubTreeReady = null;
      if (glbTreeInst) {
        if (glbTreeInst.parent) glbTreeInst.parent.remove(glbTreeInst);
        glbTreeInst.dispose();
        glbTreeInst = null;
      }
    },
  });

  if (usesGlbTree) {
    // Both "ป่าใต้ภูเขาสวรรค์" (heaven_forest) and "หมู่บ้านสเตมิน่า" (village) use Tonmai1-v1.glb exclusively
    for (let idx = 0; idx < treeCoords.length; idx++) {
      const t = treeCoords[idx];
      if (Math.hypot(t.x, t.z) < playableRadius + 4) {
        colliders.push({ x: t.x, z: t.z, radius: 0.85 * t.scale });
      }
    }

    const mountGlbTrees = () => {
      if (disposed || glbTreeInst || treeCount === 0) return;
      const asset = getCachedTreeGlbAsset();
      if (!asset) return;

      const mat = track(asset.material.clone());
      if (isDeadForest) {
        mat.color.setHex(0x8b7e99);
      }
      mat.customProgramCacheKey = () => 'tonmai1-wind-v1';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uLeafWindTime = uLeafWindTime;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uLeafWindTime;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 instWorld = instanceMatrix[3].xyz;
            float canopyMask = smoothstep(2.2, 6.8, position.y);
            float swayX = sin(uLeafWindTime * 1.45 + instWorld.x * 0.24 + instWorld.z * 0.19 + position.y * 0.45) * 0.085 * canopyMask;
            float swayZ = cos(uLeafWindTime * 1.15 + instWorld.z * 0.28 + position.x * 0.55) * 0.065 * canopyMask;
            transformed.x += swayX;
            transformed.z += swayZ;`,
          );
      };

      const inst = new THREE.InstancedMesh(asset.geometry, mat, treeCount);
      for (let idx = 0; idx < treeCoords.length; idx++) {
        const t = treeCoords[idx];
        const gy = groundHeightAt(t.x, t.z, biome);
        dummy.position.set(t.x, gy - 0.14 * t.scale, t.z);
        dummy.rotation.set((rand() - 0.5) * 0.04, t.rotY, (rand() - 0.5) * 0.04);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = false;
      inst.receiveShadow = false;
      glbTreeInst = inst;
      scene.add(inst);
    };

    if (treeCount > 0) {
      if (getCachedTreeGlbAsset()) {
        mountGlbTrees();
      } else {
        void preloadTreeGlbModel();
        unsubTreeReady = onTreeGlbModelReady(() => {
          mountGlbTrees();
        });
      }
    }
  }

  if (isDeadForest && treeCount > 0) {
    // "ป่าร้างวิญญาน" (ghost_wasteland): render 3D Tonmai1-v1 trees AND weathered gravestones/crosses offset beside them
    const moundGeo = track(new THREE.CylinderGeometry(0.62, 0.86, 0.28, 10));
    moundGeo.scale(0.86, 1.0, 1.48);
    moundGeo.translate(0, 0.10, 0);

    const moundMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.stoneRockColor,
        bumpMap: textures.stoneRockBump,
        bumpScale: 0.38,
        color: 0x3b3542,
        roughness: 0.96,
        metalness: 0.02,
      }),
    );

    const plinthGeo = track(new THREE.BoxGeometry(1.18, 0.22, 0.56));
    plinthGeo.translate(0, 0.11, 0);

    const headstoneGeo = track(buildHeadstoneGeometry());
    const stoneGraveMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.stoneRockColor,
        bumpMap: textures.stoneRockBump,
        bumpScale: 0.34,
        roughnessMap: textures.stoneRockRoughness,
        color: 0x7e838e,
        roughness: 0.9,
        metalness: 0.06,
      }),
    );

    const crossGeo = track(buildGraveCrossGeometry());
    const crossMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.barkColor,
        bumpMap: textures.barkBump,
        bumpScale: 0.3,
        color: 0x5c4f4a,
        roughness: 0.88,
        metalness: 0.04,
      }),
    );

    const headstoneIndexes: number[] = [];
    const crossIndexes: number[] = [];
    for (let idx = 0; idx < treeCoords.length; idx++) {
      if (idx % 2 === 0 && !treeCoords[idx].isMagic) {
        headstoneIndexes.push(idx);
      } else {
        crossIndexes.push(idx);
      }
    }

    graveMoundInst = new THREE.InstancedMesh(moundGeo, moundMat, treeCount);
    plinthInst = new THREE.InstancedMesh(plinthGeo, stoneGraveMat, Math.max(1, headstoneIndexes.length));
    headstoneInst = new THREE.InstancedMesh(headstoneGeo, stoneGraveMat, Math.max(1, headstoneIndexes.length));
    crossInst = new THREE.InstancedMesh(crossGeo, crossMat, Math.max(1, crossIndexes.length));

    graveMoundInst.castShadow = false;
    graveMoundInst.receiveShadow = true;
    plinthInst.visible = headstoneIndexes.length > 0;
    plinthInst.castShadow = true;
    plinthInst.receiveShadow = true;
    headstoneInst.visible = headstoneIndexes.length > 0;
    headstoneInst.castShadow = true;
    headstoneInst.receiveShadow = true;
    crossInst.visible = crossIndexes.length > 0;
    crossInst.castShadow = true;
    crossInst.receiveShadow = true;

    const graveTint = new THREE.Color();
    let headCursor = 0;
    let crossCursor = 0;

    for (let idx = 0; idx < treeCoords.length; idx++) {
      const t = treeCoords[idx];
      const scale = THREE.MathUtils.clamp(t.scale * 0.96, 0.82, 1.38);
      const gx = t.x + Math.cos(t.rotY + 1.2) * (2.35 * scale);
      const gz = t.z + Math.sin(t.rotY + 1.2) * (2.35 * scale);
      const gy = groundHeightAt(gx, gz, biome);
      const yaw = t.rotY;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);

      if (Math.hypot(gx, gz) < playableRadius + 4) {
        colliders.push({ x: gx, z: gz, radius: 0.72 * scale });
      }

      // Dirt mound stretched just in front (+local Z) of marker
      dummy.position.set(gx + sinY * 0.85 * scale, gy - 0.04, gz + cosY * 0.85 * scale);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      graveMoundInst.setMatrixAt(idx, dummy.matrix);
      graveTint.setHSL(0.76, 0.14, 0.24 + rand() * 0.08);
      graveMoundInst.setColorAt(idx, graveTint);

      const tiltX = (rand() - 0.5) * 0.14;
      const tiltZ = (rand() - 0.5) * 0.14;

      if (idx % 2 === 0 && !t.isMagic) {
        dummy.position.set(gx, gy - 0.03, gz);
        dummy.rotation.set(tiltX * 0.4, yaw, tiltZ * 0.4);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        plinthInst.setMatrixAt(headCursor, dummy.matrix);

        dummy.position.set(gx, gy + 0.16 * scale, gz);
        dummy.rotation.set(tiltX, yaw, tiltZ);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        headstoneInst.setMatrixAt(headCursor, dummy.matrix);
        graveTint.setHSL(0.62, 0.07, 0.46 + rand() * 0.16);
        plinthInst.setColorAt(headCursor, graveTint);
        headstoneInst.setColorAt(headCursor, graveTint);
        headCursor++;
      } else {
        const markerScale = t.isMagic ? scale * 1.18 : scale;
        dummy.position.set(gx, gy - 0.04, gz);
        dummy.rotation.set(tiltX, yaw, tiltZ);
        dummy.scale.setScalar(markerScale);
        dummy.updateMatrix();
        crossInst.setMatrixAt(crossCursor, dummy.matrix);
        if (t.isMagic) {
          graveTint.setHSL(0.73, 0.16, 0.52);
        } else {
          graveTint.setHSL(0.07, 0.16, 0.28 + rand() * 0.12);
        }
        crossInst.setColorAt(crossCursor, graveTint);
        crossCursor++;
      }
    }

    graveMoundInst.instanceMatrix.needsUpdate = true;
    if (graveMoundInst.instanceColor) graveMoundInst.instanceColor.needsUpdate = true;
    graveMoundInst.computeBoundingSphere();
    scene.add(graveMoundInst);

    if (headstoneIndexes.length > 0) {
      plinthInst.instanceMatrix.needsUpdate = true;
      headstoneInst.instanceMatrix.needsUpdate = true;
      if (plinthInst.instanceColor) plinthInst.instanceColor.needsUpdate = true;
      if (headstoneInst.instanceColor) headstoneInst.instanceColor.needsUpdate = true;
      plinthInst.computeBoundingSphere();
      headstoneInst.computeBoundingSphere();
      scene.add(plinthInst);
      scene.add(headstoneInst);
    }
    if (crossIndexes.length > 0) {
      crossInst.instanceMatrix.needsUpdate = true;
      if (crossInst.instanceColor) crossInst.instanceColor.needsUpdate = true;
      crossInst.computeBoundingSphere();
      scene.add(crossInst);
    }
  }

  // Low decorative bushes ONLY in lush biomes (zero green bushes in cave, ghost wasteland, or pharaoh temple)
  const bushCount = isCave || isDeadForest || isPharaohTemple ? 0 : isVillage ? 18 : 65;
  const bushInst = new THREE.InstancedMesh(leafClusterGeo, leafMat, Math.max(1, bushCount));
  bushInst.visible = bushCount > 0;
  bushInst.castShadow = false;
  bushInst.receiveShadow = false;

  for (let i = 0; i < bushCount; i++) {
    let bx = 0;
    let bz = 0;
    if (i < Math.floor(bushCount * 0.55) && treeCount > 0) {
      const host = treeCoords[i % treeCount];
      const ang = rand() * Math.PI * 2;
      const dist = (1.6 + rand() * 2.6) * host.scale;
      bx = host.x + Math.cos(ang) * dist;
      bz = host.z + Math.sin(ang) * dist;
    } else {
      const r = (biome === 'village' ? 20 : 13) + rand() * (playableRadius - 14);
      const ang = rand() * Math.PI * 2;
      bx = Math.cos(ang) * r;
      bz = Math.sin(ang) * r;
    }
    if (biome === 'village' && Math.abs(bx) < 12.5 && bz > 36 && bz < 60) {
      bz = -Math.abs(bz);
    }
    const gy = groundHeightAt(bx, bz, biome);
    const bScale = 0.42 + rand() * 0.42;
    dummy.position.set(bx, gy + 0.3 * bScale, bz);
    dummy.rotation.set((rand() - 0.5) * 0.24, rand() * Math.PI * 2, (rand() - 0.5) * 0.24);
    dummy.scale.set(bScale * 1.24, bScale * 0.74, bScale * 1.24);
    dummy.updateMatrix();
    bushInst.setMatrixAt(i, dummy.matrix);
    cColor.setHSL(0.28 + (rand() - 0.5) * 0.07, 0.52 + rand() * 0.14, 0.34 + rand() * 0.14);
    bushInst.setColorAt(i, cColor);
  }
  if (bushCount > 0) {
    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    bushInst.computeBoundingSphere();
    scene.add(bushInst);
  }

  // Sculpted Craggy Granite & Cavern Boulders
  const rockGeo = track(new THREE.IcosahedronGeometry(1.18, 1));
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const ridge1 = Math.abs(Math.sin(vx * 2.1 + vz * 1.7 + 0.6));
    const ridge2 = Math.cos(vy * 3.2 - vx * 1.9) * 0.14;
    const strata = Math.sin(vy * 5.2 + vx * 0.8) * 0.07;
    const disp = 0.84 + ridge1 * 0.24 + ridge2 + strata;
    const flatY = vy < -0.25 ? vy * 0.72 : vy;
    rPos.setXYZ(i, vx * disp * 1.18, flatY * disp * 0.82, vz * disp * 1.02);
  }
  rockGeo.computeVertexNormals();

  const rockMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.stoneRockColor,
      bumpMap: textures.stoneRockBump,
      bumpScale: 0.48,
      roughnessMap: textures.stoneRockRoughness,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );
  const rockData = mapData.rockCoords;
  const rockCount = rockData.length;
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, rockCount));
  rockInst.visible = rockCount > 0;
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;

  const rockTint = new THREE.Color();
  for (let i = 0; i < rockCount; i++) {
    const rc = rockData[i];
    const gy = groundHeightAt(rc.x, rc.z, biome);
    dummy.position.set(rc.x, gy + 0.22 * rc.sy, rc.z);
    dummy.rotation.set(rc.rx, rc.ry, rc.rz);
    dummy.scale.set(rc.sx, rc.sy, rc.sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    rockTint.setHSL(rc.hue, rc.sat, rc.light);
    rockInst.setColorAt(i, rockTint);
    if (Math.hypot(rc.x, rc.z) < playableRadius) {
      colliders.push({ x: rc.x, z: rc.z, radius: 1.04 * Math.max(rc.sx, rc.sz) });
    }
  }
  if (rockCount > 0) {
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    scene.add(rockInst);
  }

  return {
    update: (sceneryClock: number) => {
      uLeafWindTime.value = sceneryClock;
    },
    setQuality: (quality: QualityLevel, shadowsEnabled: boolean, _isMobile: boolean) => {
      const castMeshShadows = quality !== 'low' && shadowsEnabled;
      if (glbTreeInst) glbTreeInst.castShadow = false;
      if (graveMoundInst) graveMoundInst.castShadow = false;
      if (plinthInst) plinthInst.castShadow = castMeshShadows;
      if (headstoneInst) headstoneInst.castShadow = castMeshShadows;
      if (crossInst) crossInst.castShadow = castMeshShadows;
      bushInst.castShadow = false;
      rockInst.castShadow = castMeshShadows;
    },
  };
}
