import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { reportAssetFailure } from '../config/assetManifest';
import {
  type AssetFetchMeta,
  fetchArrayBufferWithProgress,
  getKnownModelBytes,
  parseGlbArrayBuffer,
} from './assetDownloader';
import { createBannerNameplateTexture } from './nameplateRenderer';
import type { GuardSpawnDef } from './mapData';
import { groundHeightAt } from './terrain';
import type { ProceduralTexturePack } from './textures';
import type { WorldCollider } from './world';

const GUARD_MODEL_URL = '/models/npcyam-v1.glb';

// 17-bone anatomical rig calibrated to npcyam-v1.glb after centering (-0.045, +0.95173, 0)
const BONE_PELVIS = 0;
const BONE_WAIST = 1;
const BONE_CHEST = 2;
const BONE_NECK = 3;
const BONE_HEAD = 4;
const BONE_L_SHOULDER = 5;
const BONE_L_ELBOW = 6;
const BONE_L_WRIST = 7;
const BONE_R_SHOULDER = 8;
const BONE_R_ELBOW = 9;
const BONE_R_WRIST = 10;
const BONE_L_HIP = 11;
const BONE_L_KNEE = 12;
const BONE_L_ANKLE = 13;
const BONE_R_HIP = 14;
const BONE_R_KNEE = 15;
const BONE_R_ANKLE = 16;

interface CachedGuardAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

let cachedGuardAsset: CachedGuardAsset | null = null;
let loadGuardPromise: Promise<CachedGuardAsset | null> | null = null;
const guardReadyListeners = new Set<() => void>();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

/**
 * Computes distortion-free skinning weights for npcyam-v1.glb (after shifting -0.045 in X and +0.95173 in Y):
 *  - Isolates the left halberd/spear completely onto BONE_L_WRIST so it stays rigid and never tears into the left leg.
 *  - Anchors the right-hip scabbard cleanly onto BONE_PELVIS.
 *  - Enforces a triangle-span pass across the leg midline (x = 0) so no tunic/skirt triangle splits between L and R legs.
 */
function bakeGuardSkinAttributes(geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;

  // Identify every vertex belonging to any triangle that spans across x = 0 in the lower body
  const centerBridgeVert = new Uint8Array(count);
  const indexAttr = geometry.getIndex();
  if (indexAttr) {
    const triCount = Math.floor(indexAttr.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr.getX(t * 3);
      const i1 = indexAttr.getX(t * 3 + 1);
      const i2 = indexAttr.getX(t * 3 + 2);
      const minX = Math.min(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const maxX = Math.max(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const minY = Math.min(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2));
      if (minY < 0.91 && minX <= 0.001 && maxX >= -0.001) {
        centerBridgeVert[i0] = 1;
        centerBridgeVert[i1] = 1;
        centerBridgeVert[i2] = 1;
      }
    }
  }

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  const bones = [0, 0, 0, 0];
  const weights = [0, 0, 0, 0];

  const pushWeight = (slotCount: { n: number }, boneIdx: number, w: number) => {
    if (w <= 0.0005 || slotCount.n >= 4) return;
    bones[slotCount.n] = boneIdx;
    weights[slotCount.n] = w;
    slotCount.n += 1;
  };

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const absX = Math.abs(x);

    bones.fill(0);
    weights.fill(0);
    const s = { n: 0 };

    // 1. Halberd / Polearm carried cleanly on the left side (separated by clean gap from left leg)
    const isHalberd =
      (y > 1.32 && x < -0.265) ||
      (y >= 0.88 && y <= 1.32 && x < -0.345) ||
      (y <= 0.88 && x < -0.260);

    if (isHalberd) {
      pushWeight(s, BONE_L_WRIST, 1.0);
    }
    // 2. Head & Helmet
    else if (y >= 1.54) {
      const wHead = smoothstep(1.56, 1.66, y);
      const wNeck = (1 - wHead) * smoothstep(1.48, 1.58, y);
      const wChest = Math.max(0, 1 - wHead - wNeck);
      pushWeight(s, BONE_HEAD, wHead);
      pushWeight(s, BONE_NECK, wNeck);
      pushWeight(s, BONE_CHEST, wChest);
    }
    // 3. Arms (Left holds halberd gently, Right swings naturally)
    else if (y >= 0.82 && absX >= 0.175) {
      const isLeft = x < 0;
      const bSh = isLeft ? BONE_L_SHOULDER : BONE_R_SHOULDER;
      const bEl = isLeft ? BONE_L_ELBOW : BONE_R_ELBOW;
      const bWr = isLeft ? BONE_L_WRIST : BONE_R_WRIST;

      const wArmSocket = smoothstep(0.175, 0.245, absX);
      const wChest = Math.max(0, 1 - wArmSocket);

      const wWrist = 1 - smoothstep(0.84, 0.94, y);
      const wBelowElbow = 1 - smoothstep(1.14, 1.26, y);
      const wElbow = Math.max(0, wBelowElbow - wWrist);
      const wShoulder = Math.max(0, 1 - wBelowElbow);

      pushWeight(s, BONE_CHEST, wChest);
      pushWeight(s, bSh, wArmSocket * wShoulder);
      pushWeight(s, bEl, wArmSocket * wElbow);
      pushWeight(s, bWr, wArmSocket * wWrist);
    }
    // 4. Right hip sword scabbard (rigidly anchored to pelvis so leg strides never distort it)
    else if (y < 0.86 && x > 0.275) {
      pushWeight(s, BONE_PELVIS, 1.0);
    }
    // 5. Lower body: Legs, rear tunic/cloak hem, and crotch bridge
    else if (y < 0.88) {
      const isRearCloak = z < -0.115 && y >= 0.20 ? smoothstep(-0.095, -0.165, z) : 0;
      const isCenterSeam = centerBridgeVert[i] ? 1 : 1 - smoothstep(0.018, 0.058, absX);
      const wPelvisY = smoothstep(0.71, 0.86, y);
      const wPelvis = THREE.MathUtils.clamp(
        Math.max(wPelvisY, isRearCloak * 0.96, isCenterSeam * smoothstep(0.18, 0.34, y)),
        0,
        1,
      );
      const wLeg = Math.max(0, 1 - wPelvis);

      const isLeft = x < 0;
      const bHip = isLeft ? BONE_L_HIP : BONE_R_HIP;
      const bKnee = isLeft ? BONE_L_KNEE : BONE_R_KNEE;
      const bAnkle = isLeft ? BONE_L_ANKLE : BONE_R_ANKLE;

      const wAnkle = 1 - smoothstep(0.06, 0.14, y);
      const wBelowKnee = 1 - smoothstep(0.41, 0.52, y);
      const wKnee = Math.max(0, wBelowKnee - wAnkle);
      const wHip = Math.max(0, 1 - wBelowKnee);

      pushWeight(s, BONE_PELVIS, wPelvis);
      pushWeight(s, bHip, wLeg * wHip);
      pushWeight(s, bKnee, wLeg * wKnee);
      pushWeight(s, bAnkle, wLeg * wAnkle);
    }
    // 6. Spine / Torso (Pelvis -> Waist -> Chest -> Neck)
    else {
      if (y < 1.10) {
        const wWaist = smoothstep(0.88, 1.10, y);
        pushWeight(s, BONE_PELVIS, 1 - wWaist);
        pushWeight(s, BONE_WAIST, wWaist);
      } else if (y < 1.32) {
        const wChest = smoothstep(1.10, 1.32, y);
        pushWeight(s, BONE_WAIST, 1 - wChest);
        pushWeight(s, BONE_CHEST, wChest);
      } else {
        const wNeck = absX < 0.14 ? smoothstep(1.48, 1.56, y) : 0;
        const wChest = Math.max(0, 1 - wNeck);
        pushWeight(s, BONE_CHEST, wChest);
        pushWeight(s, BONE_NECK, wNeck);
      }
    }

    const sum = weights[0] + weights[1] + weights[2] + weights[3];
    if (sum <= 0.0001) {
      skinIndices[i * 4] = BONE_PELVIS;
      skinWeights[i * 4] = 1.0;
    } else {
      const inv = 1 / sum;
      for (let k = 0; k < 4; k++) {
        skinIndices[i * 4 + k] = bones[k];
        skinWeights[i * 4 + k] = weights[k] * inv;
      }
    }
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

export function onVillageGuardModelReady(listener: () => void): () => void {
  if (cachedGuardAsset) {
    listener();
    return () => {};
  }
  guardReadyListeners.add(listener);
  return () => {
    guardReadyListeners.delete(listener);
  };
}

export async function preloadVillageGuardModel(
  onProgress?: (pctFraction: number, label: string) => void,
  onBytes?: (url: string, loaded: number, total: number, meta?: AssetFetchMeta) => void,
): Promise<CachedGuardAsset | null> {
  if (cachedGuardAsset) {
    const known = getKnownModelBytes(GUARD_MODEL_URL);
    onBytes?.(GUARD_MODEL_URL, known, known, { fromCache: true });
    onProgress?.(1, 'โหลดโมเดลทหารยามประจำหมู่บ้านเรียบร้อย');
    return cachedGuardAsset;
  }
  if (loadGuardPromise) return loadGuardPromise;

  const loader = new GLTFLoader();
  loadGuardPromise = (async () => {
    const buffer = await fetchArrayBufferWithProgress(GUARD_MODEL_URL, (loaded, total, meta) => {
      onBytes?.(GUARD_MODEL_URL, loaded, total, meta);
    });
    const gltf = await parseGlbArrayBuffer(loader, buffer);
    let found: CachedGuardAsset | null = null;
    gltf.scene.traverse((obj) => {
      if (found || !(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const srcMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardMaterial({
        map: srcMat?.map ?? null,
        normalMap: srcMat?.normalMap ?? null,
        roughnessMap: srcMat?.roughnessMap ?? null,
        metalnessMap: srcMat?.metalnessMap ?? null,
        color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
        metalness: srcMat?.metalness ?? 0.28,
        roughness: srcMat?.roughness ?? 0.62,
        envMapIntensity: 0.95,
        side: THREE.DoubleSide,
      });
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = 8;
        mat.map.needsUpdate = true;
      }

      const geo = mesh.geometry;
      // Normalize npcyam-v1.glb to canonical ground origin: center X around 0 (-0.045) and place soles at y = 0 (+0.95173)
      geo.translate(-0.045, 0.95173, 0);
      bakeGuardSkinAttributes(geo);
      geo.computeBoundingSphere();
      found = { geometry: geo, material: mat };
    });

    cachedGuardAsset = found;
    onProgress?.(1, 'กำลังโหลดโมเดลทหารยามประจำหมู่บ้าน (npcyam-v1)...');
    for (const cb of [...guardReadyListeners]) {
      guardReadyListeners.delete(cb);
      cb();
    }
    return cachedGuardAsset;
  })().catch((err) => {
    loadGuardPromise = null;
    const reason = err instanceof Error ? err.message : 'ไม่สามารถโหลดโมเดลทหารยามได้';
    reportAssetFailure({
      logicalPath: GUARD_MODEL_URL,
      fileName: 'npcyam-v1.glb',
      url: GUARD_MODEL_URL,
      category: 'model',
      reason,
    });
    console.warn('Failed to load npcyam-v1.glb:', err);
    return null;
  });

  return loadGuardPromise;
}

export class VillageGuard {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  private readonly homeX: number;
  private readonly homeZ: number;
  private readonly patrolRadius: number;
  private readonly basePatrolAngle: number;
  private readonly seedOffsetSec: number;
  private readonly turnSign: 1 | -1;
  private patrolAngle: number;
  private patrolSpeed: number;
  private yaw = 0;
  private idleScanTimer = 0;
  private stridePhase: number;
  private currentSpeed = 0;
  private strideAmp = 0;
  private patrolPauseTimer = 0;
  private patrolWalkTimer: number;

  private readonly modelHolder = new THREE.Group();
  private bones: THREE.Bone[] = [];
  private skeleton: THREE.Skeleton | null = null;
  private guardMesh: THREE.SkinnedMesh | null = null;
  private unsubReady: (() => void) | null = null;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(def: GuardSpawnDef, textures: ProceduralTexturePack, seedIndex: number) {
    this.homeX = def.x;
    this.homeZ = def.z;
    this.patrolRadius = def.patrolRadius;
    this.basePatrolAngle = (seedIndex * 1.67) % (Math.PI * 2);
    this.seedOffsetSec = seedIndex * 2.7;
    this.turnSign = seedIndex % 2 === 0 ? 1 : -1;
    this.patrolAngle = this.basePatrolAngle;
    this.patrolSpeed = this.turnSign * (0.24 + (seedIndex % 3) * 0.04);
    this.stridePhase = seedIndex * 1.35;
    this.patrolWalkTimer = 4.5 + (seedIndex % 3) * 1.6;

    const startX = this.homeX + Math.cos(this.patrolAngle) * this.patrolRadius;
    const startZ = this.homeZ + Math.sin(this.patrolAngle) * this.patrolRadius;
    const startY = groundHeightAt(startX, startZ, 'village');
    this.position.set(startX, startY, startZ);
    // Start facing tangent along patrol circle smoothly
    this.yaw = Math.atan2(
      -Math.sin(this.patrolAngle) * this.turnSign,
      Math.cos(this.patrolAngle) * this.turnSign,
    );
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    this.modelHolder.scale.setScalar(1.06);
    this.group.add(this.modelHolder);

    const track = <T extends { dispose: () => void }>(d: T): T => {
      this.disposables.push(d);
      return d;
    };

    // Contact shadow
    const shadowGeo = track(new THREE.PlaneGeometry(1.3, 1.3));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.52,
      }),
    );
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.03;
    this.group.add(shadow);

    // Overhead Guard Tag (3805.png auto-fit banner)
    const guardBanner = track({
      ...createBannerNameplateTexture({
        text: def.name || 'ทหารยาม',
        variant: 'npc',
        accentHex: '#38bdf8',
      }),
    });
    const tagMat = track(
      new THREE.SpriteMaterial({
        map: guardBanner.texture,
        transparent: true,
        depthWrite: false,
      }),
    );
    const tag = new THREE.Sprite(tagMat);
    tag.position.set(0, 2.34, 0);
    tag.scale.set(guardBanner.worldWidth * 0.68, guardBanner.worldHeight * 0.68, 1);
    this.group.add(tag);

    if (cachedGuardAsset) {
      this.attachGuardRig(cachedGuardAsset);
    } else {
      void preloadVillageGuardModel();
      this.unsubReady = onVillageGuardModelReady(() => {
        if (cachedGuardAsset) this.attachGuardRig(cachedGuardAsset);
      });
    }
  }

  private attachGuardRig(asset: CachedGuardAsset): void {
    if (this.guardMesh) return;

    const bones = Array.from({ length: 17 }, () => new THREE.Bone());
    // Pivots matched precisely to centered npcyam-v1.glb anatomy
    bones[BONE_PELVIS].position.set(0, 0.91, 0);
    bones[BONE_WAIST].position.set(0, 0.14, 0);
    bones[BONE_CHEST].position.set(0, 0.20, 0);
    bones[BONE_NECK].position.set(0, 0.28, 0);
    bones[BONE_HEAD].position.set(0, 0.11, 0);

    bones[BONE_L_SHOULDER].position.set(-0.28, 0.21, 0.03);
    bones[BONE_L_ELBOW].position.set(0.04, -0.27, -0.06);
    bones[BONE_L_WRIST].position.set(0.06, -0.34, 0.02);

    bones[BONE_R_SHOULDER].position.set(0.21, 0.21, -0.01);
    bones[BONE_R_ELBOW].position.set(0.08, -0.27, 0.04);
    bones[BONE_R_WRIST].position.set(-0.06, -0.34, 0.05);

    bones[BONE_L_HIP].position.set(-0.15, -0.02, 0.0);
    bones[BONE_L_KNEE].position.set(0, -0.43, -0.03);
    bones[BONE_L_ANKLE].position.set(0, -0.39, 0.01);

    bones[BONE_R_HIP].position.set(0.16, -0.02, 0.06);
    bones[BONE_R_KNEE].position.set(0, -0.43, -0.04);
    bones[BONE_R_ANKLE].position.set(0, -0.39, 0.03);

    this.modelHolder.add(bones[BONE_PELVIS]);
    bones[BONE_PELVIS].add(bones[BONE_WAIST]);
    bones[BONE_WAIST].add(bones[BONE_CHEST]);
    bones[BONE_CHEST].add(bones[BONE_NECK]);
    bones[BONE_NECK].add(bones[BONE_HEAD]);

    bones[BONE_CHEST].add(bones[BONE_L_SHOULDER]);
    bones[BONE_L_SHOULDER].add(bones[BONE_L_ELBOW]);
    bones[BONE_L_ELBOW].add(bones[BONE_L_WRIST]);

    bones[BONE_CHEST].add(bones[BONE_R_SHOULDER]);
    bones[BONE_R_SHOULDER].add(bones[BONE_R_ELBOW]);
    bones[BONE_R_ELBOW].add(bones[BONE_R_WRIST]);

    bones[BONE_PELVIS].add(bones[BONE_L_HIP]);
    bones[BONE_L_HIP].add(bones[BONE_L_KNEE]);
    bones[BONE_L_KNEE].add(bones[BONE_L_ANKLE]);

    bones[BONE_PELVIS].add(bones[BONE_R_HIP]);
    bones[BONE_R_HIP].add(bones[BONE_R_KNEE]);
    bones[BONE_R_KNEE].add(bones[BONE_R_ANKLE]);

    this.modelHolder.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    skeleton.calculateInverses();

    const mat = asset.material.clone();
    const sm = new THREE.SkinnedMesh(asset.geometry, mat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.frustumCulled = false;
    sm.bind(skeleton, new THREE.Matrix4());

    this.modelHolder.add(sm);
    this.bones = bones;
    this.skeleton = skeleton;
    this.guardMesh = sm;
    this.disposables.push(mat, skeleton);
  }

  public update(
    dt: number,
    colliders: WorldCollider[],
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number,
    syncedTimeSec?: number,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    let isPaused = false;

    if (typeof syncedTimeSec === 'number' && Number.isFinite(syncedTimeSec)) {
      // Deterministic walk (10.5s) -> calm look-around pause (3.0s) cycle without jumping targets
      const cycleLen = 13.5;
      const walkLen = 10.5;
      const t = syncedTimeSec + this.seedOffsetSec;
      const completedCycles = Math.floor(t / cycleLen);
      const inCycle = t - completedCycles * cycleLen;
      const activeWalkSec = completedCycles * walkLen + Math.min(inCycle, walkLen);
      this.patrolAngle = this.basePatrolAngle + activeWalkSec * this.patrolSpeed;
      this.idleScanTimer = syncedTimeSec + this.seedOffsetSec;
      isPaused = inCycle > walkLen;
    } else {
      this.idleScanTimer += safeDt;
      if (this.patrolPauseTimer > 0) {
        this.patrolPauseTimer -= safeDt;
        isPaused = true;
        if (this.patrolPauseTimer <= 0) {
          this.patrolWalkTimer = 4.6 + Math.random() * 3.8;
        }
      } else {
        this.patrolWalkTimer -= safeDt;
        this.patrolAngle += this.patrolSpeed * safeDt;
        if (this.patrolWalkTimer <= 0) {
          this.patrolPauseTimer = 1.8 + Math.random() * 1.4;
          isPaused = true;
        }
      }
    }

    const prevX = this.position.x;
    const prevZ = this.position.z;

    const targetX = this.homeX + Math.cos(this.patrolAngle) * this.patrolRadius;
    const targetZ = this.homeZ + Math.sin(this.patrolAngle) * this.patrolRadius;

    let steerX = targetX - this.position.x;
    let steerZ = targetZ - this.position.z;
    const targetDist = Math.hypot(steerX, steerZ);

    if (!isPaused && targetDist > 0.05) {
      steerX /= targetDist;
      steerZ /= targetDist;

      // Smooth tangential collider avoidance so guards glide gracefully around fountains/houses/trees
      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        const cx = this.position.x - col.x;
        const cz = this.position.z - col.z;
        const cDist = Math.hypot(cx, cz);
        const avoidR = col.radius + 1.35;
        if (cDist < avoidR && cDist > 0.001) {
          const nx = cx / cDist;
          const nz = cz / cDist;
          const strength = 1 - cDist / avoidR;
          // Push smoothly away + add tangent along guard's orbit direction
          const tx = -nz * this.turnSign;
          const tz = nx * this.turnSign;
          steerX += (nx * 1.25 + tx * 1.45) * strength;
          steerZ += (nz * 1.25 + tz * 1.45) * strength;
        }
      }
    }

    const steerLen = Math.hypot(steerX, steerZ);
    const maxPatrolSpeed = 1.78;
    let targetSpeed = 0;

    if (!isPaused && targetDist > 0.08 && steerLen > 0.001) {
      const desiredYaw = Math.atan2(steerX, steerZ);
      const yawDiff = shortestAngleDiff(this.yaw, desiredYaw);
      this.yaw += yawDiff * Math.min(1, safeDt * 5.2);

      // Slow down slightly on sharp turns, accelerate smoothly along facing direction
      const turnFactor = THREE.MathUtils.clamp((Math.cos(yawDiff) + 0.4) / 1.4, 0.22, 1);
      const catchupBoost = targetDist > 2.4 ? Math.min(1.35, 1 + (targetDist - 2.4) * 0.14) : 1;
      const distEase = THREE.MathUtils.clamp(targetDist / 0.45, 0.25, 1);
      targetSpeed = maxPatrolSpeed * turnFactor * catchupBoost * distEase;
    }

    this.currentSpeed = THREE.MathUtils.damp(this.currentSpeed, targetSpeed, 6.2, safeDt);
    if (this.currentSpeed > 0.015) {
      const step = this.currentSpeed * safeDt;
      this.position.x += Math.sin(this.yaw) * step;
      this.position.z += Math.cos(this.yaw) * step;
    }

    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      const cx = this.position.x - col.x;
      const cz = this.position.z - col.z;
      const cDist = Math.hypot(cx, cz);
      const minD = col.radius + 0.48;
      if (cDist < minD && cDist > 0.001) {
        const push = minD - cDist;
        this.position.x += (cx / cDist) * push;
        this.position.z += (cz / cDist) * push;
      }
    }

    const movedDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    // Advance walk phase strictly proportional to ground distance covered (zero foot sliding)
    this.stridePhase += movedDist * 3.1;

    const targetGroundY = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
    this.position.y = THREE.MathUtils.damp(this.position.y, targetGroundY, 15, safeDt);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    const targetAmp = THREE.MathUtils.clamp(this.currentSpeed / maxPatrolSpeed, 0, 1);
    this.strideAmp = THREE.MathUtils.damp(this.strideAmp, targetAmp, 6.8, safeDt);

    if (this.bones.length === 17) {
      const amp = this.strideAmp;
      const stride = Math.sin(this.stridePhase) * amp;
      const swingL = Math.max(0, -Math.cos(this.stridePhase)) * amp;
      const swingR = Math.max(0, Math.cos(this.stridePhase)) * amp;
      const idleBreath = Math.sin(this.idleScanTimer * 2.0) * (1 - amp);

      // Smoothly blend walking stride -> calm standing pose (never freezes awkwardly mid-step)
      this.bones[BONE_L_HIP].rotation.x = stride * 0.34 - 0.05 * amp;
      this.bones[BONE_L_KNEE].rotation.x = swingL * 0.46 + 0.04 * amp;
      this.bones[BONE_L_ANKLE].rotation.x = -stride * 0.14 - swingL * 0.12;

      this.bones[BONE_R_HIP].rotation.x = -stride * 0.34 + 0.05 * amp;
      this.bones[BONE_R_KNEE].rotation.x = swingR * 0.46 + 0.04 * amp;
      this.bones[BONE_R_ANKLE].rotation.x = stride * 0.14 - swingR * 0.12;

      // Subtle vertical bounce on stride + gentle chest breath at rest
      const stepBounce = Math.abs(Math.cos(this.stridePhase)) * 0.018 * amp;
      this.bones[BONE_PELVIS].position.y = 0.908 + stepBounce + idleBreath * 0.006;
      this.bones[BONE_PELVIS].rotation.y = stride * 0.05;
      this.bones[BONE_WAIST].rotation.y = -stride * 0.06;
      this.bones[BONE_CHEST].rotation.x = 0.03 * amp + idleBreath * 0.018;

      // Left arm keeps halberd steady & upright with soft rhythmic cadence
      this.bones[BONE_L_SHOULDER].rotation.x = -stride * 0.08 - 0.03 * amp;
      this.bones[BONE_L_ELBOW].rotation.x = -swingR * 0.05 - 0.04 * (1 - amp);
      this.bones[BONE_L_WRIST].rotation.x = stride * 0.04;

      // Right arm swings smoothly counter to right leg, rests softly when paused
      this.bones[BONE_R_SHOULDER].rotation.x = stride * 0.24 + idleBreath * 0.025;
      this.bones[BONE_R_ELBOW].rotation.x = -0.14 * amp - swingL * 0.10 - 0.06 * (1 - amp);
      this.bones[BONE_R_WRIST].rotation.x = 0;

      // Slow natural sentry head scan (wider when pausing to look around)
      const headScanAmp = THREE.MathUtils.lerp(0.24, 0.12, amp);
      this.bones[BONE_HEAD].rotation.y = Math.sin(this.idleScanTimer * 0.72) * headScanAmp;
      this.modelHolder.updateMatrixWorld(true);
    }
  }

  public dispose(): void {
    this.unsubReady?.();
    this.unsubReady = null;
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
  }
}
