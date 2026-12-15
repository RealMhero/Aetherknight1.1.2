import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type AssetFetchMeta,
  fetchArrayBufferWithProgress,
  getKnownModelBytes,
  parseGlbArrayBuffer,
} from '../assetDownloader';
import {
  ARMOR_BODY_SLOTS,
  ARMOR_SET_ORDER,
  type ArmorSetTier,
  type EquippedGearMap,
} from '../progression';
import type { CharacterClass } from '../mapData';
import type { CharacterRig } from './types';

export type ArmorBodySlot = 'helm' | 'armor' | 'arms' | 'boots';

interface CachedSubMesh {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

interface CachedCharacterAssetSet {
  hero: CachedSubMesh | null;
  sets: Record<ArmorSetTier, CachedSubMesh | null>;
  auraBody: CachedSubMesh | null;
  wings: {
    left: CachedSubMesh | null;
    right: CachedSubMesh | null;
  };
  swordAura: CachedSubMesh | null;
  bowAura: CachedSubMesh | null;
  equippedSwords: Record<ArmorSetTier, CachedSubMesh[]>;
  elfHeroParts: CachedSubMesh[];
  elfSets: Record<ArmorSetTier, CachedSubMesh[]>;
  effAuraParts: CachedSubMesh[];
  elfWings: {
    left: CachedSubMesh | null;
    right: CachedSubMesh | null;
  };
  elfBowAuraParts: CachedSubMesh[];
  equippedBows: Record<ArmorSetTier, CachedSubMesh[]>;
  mageHeroParts: CachedSubMesh[];
  mageSets: Record<ArmorSetTier, CachedSubMesh[]>;
  mageAuraParts: CachedSubMesh[];
  mageWings: {
    left: CachedSubMesh | null;
    right: CachedSubMesh | null;
  };
  mageOrbAuraParts: CachedSubMesh[];
  equippedOrbs: Record<ArmorSetTier, CachedSubMesh[]>;
  bowKillSkillParts: CachedSubMesh[];
  swordAuraSkillParts: CachedSubMesh[];
}

// 26-bone hierarchy mirroring CharacterRig exactly (rigid lengths, unit scale at rest)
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
const BONE_L_WING_ROOT = 17;
const BONE_L_WING_MID = 18;
const BONE_L_WING_TIP = 19;
const BONE_R_WING_ROOT = 20;
const BONE_R_WING_MID = 21;
const BONE_R_WING_TIP = 22;
const BONE_CAPE_UPPER = 23;
const BONE_CAPE_MID = 24;
const BONE_CAPE_LOWER = 25;

const WING_MOUNT_X = 0.042;
const WING_MOUNT_Y_CHEST = 0.035; // 1.29 + 0.035 = 1.325m world height (flush on upper-mid back)
const WING_MOUNT_Z = -0.105;
const ELF_WING_MOUNT_X = 0.032;
const ELF_WING_MOUNT_Y_CHEST = 0.175; // 0.94 + 0.14 + 0.2 + 0.175 = 1.455m (upper back / shoulder blades of effaura-v1)
const ELF_WING_MOUNT_Z = -0.088;
const WING_MID_DX = 0.34;
const WING_MID_DY = 0.16;
const WING_MID_DZ = -0.01;
const WING_TIP_DX = 0.35;
const WING_TIP_DY = 0.06;

const ARMOR_SET_TIER_RANK: Record<ArmorSetTier, number> = {
  lv1: 1,
  lv10: 2,
  lv20: 3,
  lv30: 4,
  lv40: 5,
  lv50: 6,
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface WeldedGraph {
  canon: Int32Array;
  canonList: number[];
  rowStart: Int32Array;
  neighbors: Int32Array;
}

/**
 * Builds a welded topological vertex adjacency graph (CSR format, zero per-vertex allocations)
 * so UV seams stay seamlessly connected during BFS isolation and harmonic Laplacian weight relaxation.
 */
function buildWeldedGraph(posAttr: THREE.BufferAttribute, indexAttr: THREE.BufferAttribute): WeldedGraph {
  const n = posAttr.count;
  const keyMap = new Map<number, number>();
  const canon = new Int32Array(n);
  const canonList: number[] = [];

  for (let i = 0; i < n; i++) {
    const qx = Math.round(posAttr.getX(i) * 1e4) + 32768;
    const qy = Math.round(posAttr.getY(i) * 1e4) + 32768;
    const qz = Math.round(posAttr.getZ(i) * 1e4) + 32768;
    const key = (qx * 65536 + qy) * 65536 + qz;
    let c = keyMap.get(key);
    if (c === undefined) {
      c = i;
      keyMap.set(key, i);
      canonList.push(i);
    }
    canon[i] = c;
  }

  const triCount = Math.floor(indexAttr.count / 3);
  const idxArr = indexAttr.array;
  const deg = new Int32Array(n);

  for (let t = 0; t < triCount; t++) {
    const a = canon[idxArr[t * 3]];
    const b = canon[idxArr[t * 3 + 1]];
    const c = canon[idxArr[t * 3 + 2]];
    if (a !== b) {
      deg[a]++;
      deg[b]++;
    }
    if (b !== c) {
      deg[b]++;
      deg[c]++;
    }
    if (c !== a) {
      deg[c]++;
      deg[a]++;
    }
  }

  const rowStart = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    rowStart[i + 1] = rowStart[i] + deg[i];
  }
  const rawNbrs = new Int32Array(rowStart[n]);
  const writePtr = new Int32Array(rowStart);

  for (let t = 0; t < triCount; t++) {
    const a = canon[idxArr[t * 3]];
    const b = canon[idxArr[t * 3 + 1]];
    const c = canon[idxArr[t * 3 + 2]];
    if (a !== b) {
      rawNbrs[writePtr[a]++] = b;
      rawNbrs[writePtr[b]++] = a;
    }
    if (b !== c) {
      rawNbrs[writePtr[b]++] = c;
      rawNbrs[writePtr[c]++] = b;
    }
    if (c !== a) {
      rawNbrs[writePtr[c]++] = a;
      rawNbrs[writePtr[a]++] = c;
    }
  }

  // Deduplicate 1-ring neighbor lists cleanly in-place
  const seenStamp = new Int32Array(n);
  let stamp = 0;
  const cleanRowStart = new Int32Array(n + 1);
  const cleanNbrs = new Int32Array(rawNbrs.length);
  let outCursor = 0;

  for (let i = 0; i < n; i++) {
    cleanRowStart[i] = outCursor;
    const s = rowStart[i];
    const e = rowStart[i + 1];
    if (e > s) {
      stamp++;
      for (let p = s; p < e; p++) {
        const nb = rawNbrs[p];
        if (nb !== i && seenStamp[nb] !== stamp) {
          seenStamp[nb] = stamp;
          cleanNbrs[outCursor++] = nb;
        }
      }
    }
  }
  cleanRowStart[n] = outCursor;

  return {
    canon,
    canonList,
    rowStart: cleanRowStart,
    neighbors: cleanNbrs.subarray(0, outCursor),
  };
}

function relaxScalarField(
  graph: WeldedGraph,
  field: Float32Array,
  pinned: Uint8Array,
  passes: number,
): void {
  const { canonList, rowStart, neighbors } = graph;
  const next = new Float32Array(field);
  for (let p = 0; p < passes; p++) {
    for (let ci = 0; ci < canonList.length; ci++) {
      const u = canonList[ci];
      if (pinned[u]) continue;
      const s = rowStart[u];
      const e = rowStart[u + 1];
      if (e <= s) continue;
      let sum = 0;
      for (let k = s; k < e; k++) {
        sum += field[neighbors[k]];
      }
      next[u] = sum / (e - s);
    }
    field.set(next);
  }
}

interface PreparedHeroMasks {
  armWeights: Float32Array;
  legWeights: Float32Array;
  graph: WeldedGraph;
}

/**
 * Computes exact topological arm separation below y = 1.24 for `hero-v2.glb`
 * plus harmonic shoulder & tunic-leg transitions so limbs never drag torso/hips.
 */
function computeHeroHarmonicMasks(geometry: THREE.BufferGeometry): PreparedHeroMasks | null {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const indexAttr = geometry.getIndex();
  if (!indexAttr) return null;

  const count = posAttr.count;
  const graph = buildWeldedGraph(posAttr, indexAttr);
  const { canon, canonList, rowStart, neighbors } = graph;

  const armMask = new Float32Array(count);
  const pinArm = new Uint8Array(count);
  const vis = new Uint8Array(count);
  const queue = new Int32Array(canonList.length);
  let qHead = 0;
  let qTail = 0;

  for (let i = 0; i < count; i++) {
    const ax = Math.abs(posAttr.getX(i));
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    if (ax > 0.27 && y >= 0.78 && y <= 0.92 && z > -0.065) {
      const c = canon[i];
      if (!vis[c]) {
        vis[c] = 1;
        queue[qTail++] = c;
      }
    }
  }

  while (qHead < qTail) {
    const u = queue[qHead++];
    armMask[u] = 1.0;
    const s = rowStart[u];
    const e = rowStart[u + 1];
    for (let k = s; k < e; k++) {
      const v = neighbors[k];
      if (
        !vis[v] &&
        posAttr.getY(v) < 1.24 &&
        posAttr.getZ(v) > -0.145 &&
        Math.abs(posAttr.getX(v)) >= 0.205
      ) {
        vis[v] = 1;
        queue[qTail++] = v;
      }
    }
  }

  const centerBridgeVert = new Uint8Array(count);
  const triCount = Math.floor(indexAttr.count / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr.getX(t * 3);
    const i1 = indexAttr.getX(t * 3 + 1);
    const i2 = indexAttr.getX(t * 3 + 2);
    if (armMask[canon[i0]] > 0.35 || armMask[canon[i1]] > 0.35 || armMask[canon[i2]] > 0.35) continue;
    const minX = Math.min(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
    const maxX = Math.max(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
    const minY = Math.min(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2));
    if (minY < 0.91 && minX <= 0.004 && maxX >= -0.004) {
      centerBridgeVert[canon[i0]] = 1;
      centerBridgeVert[canon[i1]] = 1;
      centerBridgeVert[canon[i2]] = 1;
    }
  }

  const legMask = new Float32Array(count);
  const pinLeg = new Uint8Array(count);

  for (let ci = 0; ci < canonList.length; ci++) {
    const u = canonList[ci];
    const y = posAttr.getY(u);
    const z = posAttr.getZ(u);
    const ax = Math.abs(posAttr.getX(u));

    if (y < 1.18 || z <= -0.165) {
      pinArm[u] = 1;
    } else if (y < 1.24 && armMask[u] < 0.5) {
      armMask[u] = 0;
      pinArm[u] = 1;
    } else if (ax <= 0.165 || y >= 1.56) {
      armMask[u] = 0;
      pinArm[u] = 1;
    } else if (ax >= 0.248 && y < 1.44 && z > -0.12) {
      armMask[u] = 1;
      pinArm[u] = 1;
    } else if (y >= 1.24) {
      const zGuard = smoothstep(-0.165, -0.055, z);
      armMask[u] = smoothstep(0.180, 0.242, ax) * (1 - smoothstep(1.42, 1.56, y)) * zGuard;
    }

    if (
      y >= 0.88 ||
      centerBridgeVert[u] ||
      armMask[u] > 0.35 ||
      (y >= 0.52 && (ax >= 0.265 || z <= -0.175))
    ) {
      legMask[u] = 0;
      pinLeg[u] = 1;
    } else if (y <= 0.56 && ax >= 0.010 && ax <= 0.255 && z >= -0.19) {
      legMask[u] = 1;
      pinLeg[u] = 1;
    } else {
      const wCenter = (1 - smoothstep(0.018, 0.068, ax)) * smoothstep(0.54, 0.72, y);
      const wOuterSkirt = smoothstep(0.215, 0.265, ax) * smoothstep(0.52, 0.68, y);
      const wRearHip = smoothstep(-0.12, -0.175, z) * smoothstep(0.52, 0.72, y);
      const wPel = Math.max(wCenter, smoothstep(0.68, 0.88, y), wOuterSkirt, wRearHip);
      legMask[u] = Math.max(0, 1 - wPel);
    }
  }

  relaxScalarField(graph, armMask, pinArm, 24);
  relaxScalarField(graph, legMask, pinLeg, 26);

  const armWeights = new Float32Array(count);
  const legWeights = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const c = canon[i];
    armWeights[i] = armMask[c];
    legWeights[i] = legMask[c];
  }

  return { armWeights, legWeights, graph };
}

/**
 * Curls the open T-pose fingers of `setlv1..50-v1.glb` forward (`+Z`) around the Y knuckle axis
 * into a natural weapon grip (with smooth X-root entry fade so thumbs never shear), then smoothly
 * pronates forearm/wrist (`+84°` around X) so palms face inward (`∓X`) with thumbs forward (`+Z`).
 */
function curlTPoseArmorFists(geometry: THREE.BufferGeometry): {
  wristY: number;
  wristZ: number;
} {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const count = posAttr.count;

  let globalWristYSum = 0;
  let globalWristZSum = 0;
  let globalWristCnt = 0;

  for (const sign of [-1, 1] as const) {
    let absXMax = 0;
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      if (x * sign <= 0.72) continue;
      const ax = Math.abs(x);
      if (ax > absXMax) absXMax = ax;
    }
    if (absXMax < 0.84) continue;

    let wristYSum = 0;
    let wristZSum = 0;
    let wristCnt = 0;
    for (let i = 0; i < count; i++) {
      const ax = posAttr.getX(i) * sign;
      if (ax >= absXMax - 0.24 && ax <= absXMax - 0.145) {
        wristYSum += posAttr.getY(i);
        wristZSum += posAttr.getZ(i);
        wristCnt++;
      }
    }
    if (wristCnt === 0) continue;

    const wristY = wristYSum / wristCnt;
    const wristZ = wristZSum / wristCnt;
    globalWristYSum += wristY;
    globalWristZSum += wristZ;
    globalWristCnt++;

    const knuckleX = absXMax - 0.095;
    let palmYSum = 0;
    let palmZSum = 0;
    let palmCnt = 0;
    for (let i = 0; i < count; i++) {
      const ax = posAttr.getX(i) * sign;
      if (ax >= knuckleX - 0.05 && ax <= knuckleX + 0.005) {
        palmYSum += posAttr.getY(i);
        palmZSum += posAttr.getZ(i);
        palmCnt++;
      }
    }
    const palmY = palmCnt > 0 ? palmYSum / palmCnt : wristY;
    const palmZ = palmCnt > 0 ? palmZSum / palmCnt : wristZ;

    // Step 1: Smooth blended thumb tuck & finger Y-curl toward +Z palm side (zero hard seam cliffs)
    const pivotX = sign * knuckleX;
    const pivotZ = palmZ + 0.018;
    for (let i = 0; i < count; i++) {
      const x0 = posAttr.getX(i);
      const ax = x0 * sign;
      if (ax <= knuckleX - 0.048) continue;

      let x = x0;
      let y = posAttr.getY(i);
      let z = posAttr.getZ(i);
      let nx = normAttr ? normAttr.getX(i) : 0;
      let ny = normAttr ? normAttr.getY(i) : 0;
      let nz = normAttr ? normAttr.getZ(i) : 1;

      const xEntryFade = smoothstep(knuckleX - 0.048, knuckleX - 0.012, ax);
      const tMask =
        smoothstep(palmY + 0.012, palmY + 0.042, y) *
        (1 - smoothstep(knuckleX + 0.004, knuckleX + 0.040, ax));
      const fMask = 1 - tMask;

      const thCurl = tMask * xEntryFade * smoothstep(palmY + 0.016, palmY + 0.056, y);
      if (thCurl > 0.0005) {
        y -= 0.014 * thCurl;
        z += 0.012 * thCurl;
        x -= sign * 0.005 * thCurl;
      }

      const curlU = fMask * smoothstep(knuckleX - 0.032, absXMax, ax);
      if (curlU > 0.0005) {
        const angleY = -sign * curlU * 1.48;
        const cosB = Math.cos(angleY);
        const sinB = Math.sin(angleY);
        const dx = x - pivotX;
        const dz = z - pivotZ;
        x = pivotX + dx * cosB + dz * sinB;
        z = pivotZ - dx * sinB + dz * cosB;
        y += (palmY - y) * 0.08 * curlU;

        if (normAttr) {
          const rnx = nx * cosB + nz * sinB;
          const rnz = -nx * sinB + nz * cosB;
          const nLen = Math.hypot(rnx, ny, rnz) || 1;
          nx = rnx / nLen;
          ny = ny / nLen;
          nz = rnz / nLen;
        }
      }

      posAttr.setXYZ(i, x, y, z);
      if (normAttr) normAttr.setXYZ(i, nx, ny, nz);
    }

    // Step 2: Pronate forearm/wrist by +84 deg around X-axis so palms face inward (∓X) after arm lowering
    const pronAngle = (84 * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const ax = x * sign;
      if (ax <= 0.48) continue;

      const pronT = smoothstep(0.48, 0.72, ax);
      if (pronT <= 0.0005) continue;

      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const thetaX = pronAngle * pronT;
      const cosX = Math.cos(thetaX);
      const sinX = Math.sin(thetaX);
      const dy = y - wristY;
      const dz = z - wristZ;
      posAttr.setXYZ(i, x, wristY + dy * cosX - dz * sinX, wristZ + dy * sinX + dz * cosX);

      if (normAttr) {
        const nx = normAttr.getX(i);
        const ny = normAttr.getY(i);
        const nz = normAttr.getZ(i);
        const rny = ny * cosX - nz * sinX;
        const rnz = ny * sinX + nz * cosX;
        const nLen = Math.hypot(nx, rny, rnz) || 1;
        normAttr.setXYZ(i, nx / nLen, rny / nLen, rnz / nLen);
      }
    }
  }

  return {
    wristY: globalWristCnt > 0 ? globalWristYSum / globalWristCnt : 1.46,
    wristZ: globalWristCnt > 0 ? globalWristZSum / globalWristCnt : 0.0,
  };
}

/**
 * Normalizes `hero-v2.glb` hanging arms & open forward-facing palms using the exact
 * topological arm weights so zero tunic/hip vertices are ever stretched or twisted.
 */
function curlStandingHeroFists(geometry: THREE.BufferGeometry, armWeights: Float32Array): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const count = posAttr.count;

  const shPivotX = 0.24;
  const shPivotY = 1.46;
  const adductRad = (3.4 * Math.PI) / 180;

  // Pass 1: Gently tuck hero-v2's hanging arms INWARD (`-sign`) around shoulder pivots so palms center at |x| ~ 0.244
  for (let i = 0; i < count; i++) {
    const armBlend = armWeights[i];
    if (armBlend <= 0.0005) continue;

    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const sign = x >= 0 ? 1 : -1;
    const upperFade = y > 1.24 ? smoothstep(1.50, 1.24, y) : 1.0;
    const thetaZ = -sign * adductRad * armBlend * upperFade;
    const cosZ = Math.cos(thetaZ);
    const sinZ = Math.sin(thetaZ);
    const px = sign * shPivotX;
    const dx = x - px;
    const dy = y - shPivotY;
    posAttr.setXYZ(i, px + dx * cosZ - dy * sinZ, shPivotY + dx * sinZ + dy * cosZ, z);

    if (normAttr) {
      const nx = normAttr.getX(i);
      const ny = normAttr.getY(i);
      const nz = normAttr.getZ(i);
      const rnx = nx * cosZ - ny * sinZ;
      const rny = nx * sinZ + ny * cosZ;
      const nLen = Math.hypot(rnx, rny, nz) || 1;
      normAttr.setXYZ(i, rnx / nLen, rny / nLen, nz / nLen);
    }
  }

  // Pass 2: hero-v2 already has inward-facing palms (∓X) and forward thumbs (+Z); gently curl only lower fingertips around the sword hilt
  for (const sign of [-1, 1] as const) {
    const pivotX = sign * 0.244;
    const pivotY = 0.850;

    for (let i = 0; i < count; i++) {
      const armBlend = armWeights[i];
      if (armBlend <= 0.005) continue;

      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (x * sign <= 0 || y < 0.785 || y >= pivotY || z > 0.052) continue;

      const zMask = 1 - smoothstep(0.036, 0.052, z);
      const curlU = smoothstep(pivotY, 0.796, y) * armBlend * zMask;
      if (curlU <= 0.001) continue;

      const angle = -sign * curlU * 0.44;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const dx = x - pivotX;
      const dy = y - pivotY;
      posAttr.setXYZ(i, pivotX + dx * cosA - dy * sinA, pivotY + dx * sinA + dy * cosA, z);

      if (normAttr) {
        const nx = normAttr.getX(i);
        const ny = normAttr.getY(i);
        const nz = normAttr.getZ(i);
        const rnx = nx * cosA - ny * sinA;
        const rny = nx * sinA + ny * cosA;
        const nLen = Math.hypot(rnx, rny, nz) || 1;
        normAttr.setXYZ(i, rnx / nLen, rny / nLen, nz / nLen);
      }
    }
  }
}

/**
 * Separates the ~100 geodesic min-cut contact triangles where `aura-v1.glb`'s sculpted hands graze
 * the hip/coat hem below y = 1.22 (so arms/wrists can flex freely without pulling belt/coat 15+ cm),
 * and gently curls fingertips into closed weapon-gripping fists.
 */
function prepareAuraBodyGeometry(geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const indexAttr = geometry.getIndex();
  const count = posAttr.count;

  if (indexAttr) {
    const graph = buildWeldedGraph(posAttr, indexAttr);
    const { canon, rowStart, neighbors } = graph;
    const label = new Int8Array(count); // 1 = arm core, 2 = torso/coat core
    const queue = new Int32Array(count);
    let qHead = 0;
    let qTail = 0;

    for (let i = 0; i < count; i++) {
      const c = canon[i];
      if (label[c] !== 0) continue;
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const ax = Math.abs(x);
      if (y >= 0.82 && y <= 1.38 && ax >= 0.265 && z >= (y < 0.94 ? 0.04 : -0.05)) {
        label[c] = 1;
        queue[qTail++] = c;
      } else if (y < 1.22 && (ax <= 0.185 || y <= 0.76 || (y < 0.94 && z <= 0.01))) {
        label[c] = 2;
        queue[qTail++] = c;
      }
    }

    while (qHead < qTail) {
      const u = queue[qHead++];
      const lu = label[u];
      const s = rowStart[u];
      const e = rowStart[u + 1];
      for (let k = s; k < e; k++) {
        const v = neighbors[k];
        if (label[v] === 0 && posAttr.getY(v) < 1.22) {
          label[v] = lu;
          queue[qTail++] = v;
        }
      }
    }

    const triCount = Math.floor(indexAttr.count / 3);
    const srcIdx = indexAttr.array;
    const kept: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const a = srcIdx[t * 3];
      const b = srcIdx[t * 3 + 1];
      const c = srcIdx[t * 3 + 2];
      const maxY = Math.max(posAttr.getY(a), posAttr.getY(b), posAttr.getY(c));
      if (maxY < 1.22) {
        const la = label[canon[a]];
        const lb = label[canon[b]];
        const lc = label[canon[c]];
        const hasArm = la === 1 || lb === 1 || lc === 1;
        const hasTorso = la === 2 || lb === 2 || lc === 2;
        if (hasArm && hasTorso) {
          continue;
        }
      }
      kept.push(a, b, c);
    }

    if (kept.length !== srcIdx.length) {
      geometry.setIndex(kept);
    }
  }

  for (const sign of [-1, 1] as const) {
    let handXSum = 0;
    let handZSum = 0;
    let handCnt = 0;
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (x * sign >= 0.195 && y >= 0.835 && y <= 0.885 && z >= 0.045) {
        handXSum += x;
        handZSum += z;
        handCnt++;
      }
    }
    if (handCnt === 0) continue;

    const pivotX = handXSum / handCnt + sign * 0.006;
    const pivotY = 0.854;
    const meanZ = handZSum / handCnt;

    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (x * sign < 0.192 || y < 0.780 || y >= 0.854 || z < 0.042) continue;
      if (z > meanZ + 0.036) continue;

      const xMask = smoothstep(0.192, 0.210, x * sign);
      const zMask = smoothstep(0.040, 0.056, z);
      const curlU = smoothstep(0.854, 0.790, y) * xMask * zMask;
      if (curlU <= 0.001) continue;

      const angle = -sign * curlU * 1.18;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const dx = x - pivotX;
      const dy = y - pivotY;
      let cx = pivotX + dx * cosA - dy * sinA;
      const cy = pivotY + dx * sinA + dy * cosA;
      if (cx * sign < 0.196) cx = sign * 0.196;
      posAttr.setXYZ(i, cx, cy, z);

      if (normAttr) {
        const nx = normAttr.getX(i);
        const ny = normAttr.getY(i);
        const nz = normAttr.getZ(i);
        const rnx = nx * cosA - ny * sinA;
        const rny = nx * sinA + ny * cosA;
        const nLen = Math.hypot(rnx, rny, nz) || 1;
        normAttr.setXYZ(i, rnx / nLen, rny / nLen, nz / nLen);
      }
    }
  }

  posAttr.needsUpdate = true;
  if (normAttr) normAttr.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

interface PreparedArmorData {
  armMask: Uint8Array;
  armWeights: Float32Array;
}

/**
 * Normalizes hero-v2 & T-pose setlv*-v1 full-body GLBs into canonical standing pose:
 *  - Normalizes height uniformly to 1.903m with soles flush at y = 0 (never stretches proportions)
 *  - Pronates & curls extended open hands into closed weapon-gripping fists
 *  - Uses topological BFS + harmonic Laplacian shoulder diffusion + per-side dynamic wrist rotation
 *    so pauldrons, capes, and wide sleeves lower smoothly with zero shoulder/cloth tearing or stretching.
 */
function prepareFullBodyGeometry(
  geometry: THREE.BufferGeometry,
  rotateTPoseArms: boolean,
): { heroMasks?: PreparedHeroMasks; armorData?: PreparedArmorData } {
  geometry.computeBoundingBox();
  const rawBox = geometry.boundingBox;
  if (rawBox && !rawBox.isEmpty()) {
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);
    const heightDiff = Math.abs(rawSize.y - 1.903);
    const minYDiff = Math.abs(rawBox.min.y + 0.952);
    if (heightDiff > 0.035 || minYDiff > 0.035 || Math.abs(rawCenter.x) > 0.02) {
      const uniformScale = Math.abs(rawSize.y - 1.903) > 0.035 ? 1.903 / Math.max(0.25, rawSize.y) : 1.0;
      const normMat = new THREE.Matrix4()
        .makeTranslation(-rawCenter.x * uniformScale, -rawBox.min.y * uniformScale, -rawCenter.z * uniformScale)
        .multiply(new THREE.Matrix4().makeScale(uniformScale, uniformScale, uniformScale));
      geometry.applyMatrix4(normMat);
    } else {
      geometry.translate(0, 0.952, 0);
    }
  } else {
    geometry.translate(0, 0.952, 0);
  }

  if (!rotateTPoseArms) {
    const heroMasks = computeHeroHarmonicMasks(geometry) ?? undefined;
    if (heroMasks) {
      curlStandingHeroFists(geometry, heroMasks.armWeights);
    }
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    posAttr.needsUpdate = true;
    if (normAttr) normAttr.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { heroMasks };
  }

  const { wristY, wristZ } = curlTPoseArmorFists(geometry);

  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const indexAttr = geometry.getIndex();
  const count = posAttr.count;
  const armMask = new Uint8Array(count);
  const armWeights = new Float32Array(count);

  if (indexAttr) {
    const graph = buildWeldedGraph(posAttr, indexAttr);
    const { canon, canonList, rowStart, neighbors } = graph;

    const isTopoArm = new Uint8Array(count);
    const queue = new Int32Array(canonList.length);
    let qHead = 0;
    let qTail = 0;

    for (let i = 0; i < count; i++) {
      const ax = Math.abs(posAttr.getX(i));
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (ax > 0.62 && y >= 1.16 && y <= 1.58 && z > -0.18) {
        const c = canon[i];
        if (!isTopoArm[c]) {
          isTopoArm[c] = 1;
          queue[qTail++] = c;
        }
      }
    }

    while (qHead < qTail) {
      const u = queue[qHead++];
      const s = rowStart[u];
      const e = rowStart[u + 1];
      for (let k = s; k < e; k++) {
        const v = neighbors[k];
        if (
          !isTopoArm[v] &&
          Math.abs(posAttr.getX(v)) >= 0.305 &&
          posAttr.getY(v) >= 1.16 &&
          posAttr.getZ(v) > -0.17
        ) {
          isTopoArm[v] = 1;
          queue[qTail++] = v;
        }
      }
    }

    const field = new Float32Array(count);
    const pinned = new Uint8Array(count);
    for (let ci = 0; ci < canonList.length; ci++) {
      const u = canonList[ci];
      const ax = Math.abs(posAttr.getX(u));
      const y = posAttr.getY(u);
      const z = posAttr.getZ(u);
      if (ax <= 0.175 || y <= 1.12 || z <= -0.17) {
        field[u] = 0;
        pinned[u] = 1;
      } else if (isTopoArm[u] && ax >= 0.355 && y <= 1.54) {
        field[u] = 1;
        pinned[u] = 1;
      } else if (isTopoArm[u]) {
        field[u] = smoothstep(0.18, 0.35, ax);
      } else {
        field[u] = 0;
      }
    }

    relaxScalarField(graph, field, pinned, 36);
    for (let i = 0; i < count; i++) {
      const w = field[canon[i]];
      armWeights[i] = w;
      if (w >= 0.45) armMask[i] = 1;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const ax = Math.abs(posAttr.getX(i));
      const y = posAttr.getY(i);
      const w = smoothstep(0.18, 0.34, ax) * smoothstep(1.18, 1.32, y);
      armWeights[i] = w;
      if (w >= 0.45) armMask[i] = 1;
    }
  }

  // Per-side rigid isometric arm drop measured from actual wrist centroid (eliminates shoulder/sleeve Y-stretching)
  const pivotAbsX = 0.236;
  const pivotY = 1.458;
  const targetOutwardRad = 0.055;
  const fallbackDropRad = (87.5 * Math.PI) / 180;

  for (const sign of [-1, 1] as const) {
    let sideMaxAbsX = 0;
    for (let i = 0; i < count; i++) {
      if (armWeights[i] < 0.72) continue;
      const xs = posAttr.getX(i) * sign;
      if (xs > sideMaxAbsX) sideMaxAbsX = xs;
    }
    if (sideMaxAbsX < 0.44) continue;

    let wXSum = 0;
    let wYSum = 0;
    let wZSum = 0;
    let wCnt = 0;
    const bandLo = sideMaxAbsX - 0.16;
    const bandHi = sideMaxAbsX - 0.04;
    for (let i = 0; i < count; i++) {
      if (armWeights[i] < 0.78) continue;
      const xs = posAttr.getX(i) * sign;
      if (xs >= bandLo && xs <= bandHi) {
        wXSum += posAttr.getX(i);
        wYSum += posAttr.getY(i);
        wZSum += posAttr.getZ(i);
        wCnt++;
      }
    }

    const px = sign * pivotAbsX;
    let dropAngle = fallbackDropRad;
    let measuredWristZ = wristZ;
    if (wCnt > 0) {
      const wx = wXSum / wCnt;
      const wy = wYSum / wCnt;
      measuredWristZ = wZSum / wCnt;
      const vx = Math.max(0.01, (wx - px) * sign);
      const vy = wy - pivotY;
      const thetaOut = Math.atan2(vx, Math.max(0.05, -vy));
      dropAngle = THREE.MathUtils.clamp(thetaOut - targetOutwardRad, 0.05, (92 * Math.PI) / 180);
    }

    const signedRotZ = -sign * dropAngle;
    const cosFull = Math.cos(signedRotZ);
    const sinFull = Math.sin(signedRotZ);
    const shiftZ = 0.018 - measuredWristZ;

    for (let i = 0; i < count; i++) {
      const blend = armWeights[i];
      if (blend <= 0.0005) continue;
      const x = posAttr.getX(i);
      if (x * sign <= 0.05) continue;
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);

      const angle = signedRotZ * blend;
      const cosA = blend > 0.999 ? cosFull : Math.cos(angle);
      const sinA = blend > 0.999 ? sinFull : Math.sin(angle);

      const dx = x - px;
      const dy = y - pivotY;
      const distArm = Math.hypot(dx, dy);
      const alignT = smoothstep(0.24, 0.62, distArm) * blend;
      posAttr.setXYZ(i, px + dx * cosA - dy * sinA, pivotY + dx * sinA + dy * cosA, z + shiftZ * alignT);

      if (normAttr) {
        const nx = normAttr.getX(i);
        const ny = normAttr.getY(i);
        const nz = normAttr.getZ(i);
        const rnx = nx * cosA - ny * sinA;
        const rny = nx * sinA + ny * cosA;
        const nLen = Math.hypot(rnx, rny, nz) || 1;
        normAttr.setXYZ(i, rnx / nLen, rny / nLen, nz / nLen);
      }
    }
  }

  posAttr.needsUpdate = true;
  if (normAttr) normAttr.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { armorData: { armMask, armWeights } };
}

/**
 * Computes clean anatomical skinIndices & skinWeights in canonical rest pose
 * (`y: 0..1.92m`, facing `+Z`). Uses topological BFS + harmonic Laplacian weights
 * across hero-v2, setlv1..50-v1, and aura-v1 so arms, tunic, coat, and legs bend smoothly.
 */
function bakeCharacterSkinAttributes(
  geometry: THREE.BufferGeometry,
  partHint: string,
  armorData?: PreparedArmorData,
  heroMasks?: PreparedHeroMasks,
  isMage = false,
): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const isArmMesh = partHint === 'arms';
  const isLegMesh = partHint === 'boots';
  const isHelmMesh = partHint === 'helm';
  const isArmorMesh = partHint === 'armor';
  const isHeroBody = partHint === 'hero';
  const isAuraBody = partHint === 'aura';
  const isUnifiedBody = partHint === 'body' || isHeroBody;

  if (isAuraBody) {
    bakeAuraCharacterSkinAttributes(geometry);
    return;
  }

  const armMask = armorData?.armMask;
  const armorArmWeights = armorData?.armWeights;

  const indexAttr = geometry.getIndex();
  const centerBridgeVert = new Uint8Array(count);
  const centerBridgeRing1 = new Uint8Array(count);
  const centerBridgeRing2 = new Uint8Array(count);
  if (indexAttr && !isArmMesh && !isHelmMesh) {
    const triCount = Math.floor(indexAttr.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr.getX(t * 3);
      const i1 = indexAttr.getX(t * 3 + 1);
      const i2 = indexAttr.getX(t * 3 + 2);
      if (armMask && (armMask[i0] || armMask[i1] || armMask[i2])) continue;
      if (heroMasks && (heroMasks.armWeights[i0] > 0.35 || heroMasks.armWeights[i1] > 0.35 || heroMasks.armWeights[i2] > 0.35)) continue;
      const minX = Math.min(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const maxX = Math.max(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const minY = Math.min(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2));
      if (minY < 0.91 && minX <= 0.004 && maxX >= -0.004) {
        centerBridgeVert[i0] = 1;
        centerBridgeVert[i1] = 1;
        centerBridgeVert[i2] = 1;
      }
    }
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr.getX(t * 3);
      const i1 = indexAttr.getX(t * 3 + 1);
      const i2 = indexAttr.getX(t * 3 + 2);
      if (centerBridgeVert[i0] || centerBridgeVert[i1] || centerBridgeVert[i2]) {
        centerBridgeRing1[i0] = 1;
        centerBridgeRing1[i1] = 1;
        centerBridgeRing1[i2] = 1;
      }
    }
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr.getX(t * 3);
      const i1 = indexAttr.getX(t * 3 + 1);
      const i2 = indexAttr.getX(t * 3 + 2);
      if (centerBridgeRing1[i0] || centerBridgeRing1[i1] || centerBridgeRing1[i2]) {
        centerBridgeRing2[i0] = 1;
        centerBridgeRing2[i1] = 1;
        centerBridgeRing2[i2] = 1;
      }
    }
  }

  // Build harmonic leg weights for unified bodies so boots/calves follow legs cleanly while tunic/skirt hems stay anchored
  let bodyLegWeights = heroMasks?.legWeights;
  if (!bodyLegWeights && isUnifiedBody && indexAttr) {
    const graph = buildWeldedGraph(posAttr, indexAttr);
    const legMask = new Float32Array(count);
    const pinLeg = new Uint8Array(count);
    for (let ci = 0; ci < graph.canonList.length; ci++) {
      const u = graph.canonList[ci];
      const x = posAttr.getX(u);
      const y = posAttr.getY(u);
      const z = posAttr.getZ(u);
      const ax = Math.abs(x);
      if (isMage) {
        if (
          y >= 0.78 ||
          centerBridgeVert[u] ||
          (armMask && armMask[u]) ||
          (y >= 0.18 && (ax >= 0.240 || z <= -0.140))
        ) {
          legMask[u] = 0;
          pinLeg[u] = 1;
        } else if (y <= 0.16 && ax >= 0.008 && ax <= 0.238 && z >= -0.185 && !centerBridgeRing1[u]) {
          // Boots/feet below robe hem follow ankle cleanly without inner-boot pelvis tearing
          legMask[u] = 1;
          pinLeg[u] = 1;
        } else if (y <= 0.25 && ax >= 0.018 && ax <= 0.215 && z > -0.135 && !centerBridgeRing1[u]) {
          legMask[u] = 1;
          pinLeg[u] = 1;
        } else {
          const wCenter = (1 - smoothstep(0.020, 0.085, ax)) * smoothstep(0.18, 0.36, y);
          const wRobeHeight = smoothstep(0.28, 0.62, y);
          const wOuterSkirt = smoothstep(0.175, 0.238, ax);
          const wRearCoat = smoothstep(-0.08, -0.140, z) * smoothstep(0.18, 0.34, y);
          const wPel = Math.max(wCenter, wRobeHeight, wOuterSkirt, wRearCoat);
          legMask[u] = Math.max(0, 1 - wPel);
        }
      } else {
        if (
          y >= 0.84 ||
          centerBridgeVert[u] ||
          (armMask && armMask[u]) ||
          (y >= 0.24 && (ax >= 0.255 || z <= -0.155))
        ) {
          legMask[u] = 0;
          pinLeg[u] = 1;
        } else if (y <= 0.22 && ax >= 0.008 && ax <= 0.265 && z >= -0.19) {
          // Complete foot/heel/toe/ankle cylinder follows ankle bone rigidly
          legMask[u] = 1;
          pinLeg[u] = 1;
        } else if (y <= 0.50 && ax >= 0.012 && ax <= 0.240 && z > -0.145) {
          // Shin/calf/lower knee cylinder follows knee/hip without rear-calf or inner-calf pinning
          legMask[u] = 1;
          pinLeg[u] = 1;
        } else {
          const wCenter = (1 - smoothstep(0.018, 0.072, ax)) * smoothstep(0.50, 0.70, y);
          const wOuterSkirt = smoothstep(0.20, 0.255, ax) * smoothstep(0.24, 0.45, y);
          const wRearCoat = smoothstep(-0.115, -0.155, z) * smoothstep(0.24, 0.44, y);
          const wPel = Math.max(wCenter, smoothstep(0.64, 0.84, y), wOuterSkirt, wRearCoat);
          legMask[u] = Math.max(0, 1 - wPel);
        }
      }
    }
    relaxScalarField(graph, legMask, pinLeg, isMage ? 30 : 24);
    bodyLegWeights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      bodyLegWeights[i] = legMask[graph.canon[i]];
    }
  }

  const bones = [0, 0, 0, 0];
  const weights = [0, 0, 0, 0];

  const addWeight = (slotCount: { n: number }, boneIdx: number, w: number) => {
    if (w <= 0.0005) return;
    for (let k = 0; k < slotCount.n; k++) {
      if (bones[k] === boneIdx) {
        weights[k] += w;
        return;
      }
    }
    if (slotCount.n < 4) {
      bones[slotCount.n] = boneIdx;
      weights[slotCount.n] = w;
      slotCount.n += 1;
      return;
    }
    // Replace lowest weight slot if stronger
    let minIdx = 0;
    for (let k = 1; k < 4; k++) {
      if (weights[k] < weights[minIdx]) minIdx = k;
    }
    if (w > weights[minIdx]) {
      bones[minIdx] = boneIdx;
      weights[minIdx] = w;
    }
  };

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const absX = Math.abs(x);

    bones.fill(0);
    weights.fill(0);
    const s = { n: 0 };

    const armBlendRaw = isHeroBody
      ? (heroMasks?.armWeights[i] ?? 0)
      : armorArmWeights
        ? armorArmWeights[i]
        : 0;
    // Ignore tiny harmonic bleed (< 0.035) so waist/ribs stay 100% anchored to spine
    const hasHarmonicArm = armBlendRaw > 0.035;
    const isGenericArm =
      !armMask &&
      !heroMasks &&
      isUnifiedBody &&
      y >= 0.76 &&
      y <= 1.61 &&
      ((y < 0.90 && absX >= 0.220 && z > -0.055) ||
        (y >= 0.90 && y < 1.22 && absX >= 0.210 && z > -0.085) ||
        (y >= 1.22 && absX >= 0.180 && z > -0.13));

    let wArmSocket = 0;
    if (isArmMesh) {
      const wUpperChestBlend = smoothstep(0.180, 0.245, absX);
      const wForearmMask = 1 - smoothstep(1.12, 1.34, y);
      wArmSocket = wUpperChestBlend + (1 - wUpperChestBlend) * wForearmMask;
    } else if (hasHarmonicArm) {
      wArmSocket = THREE.MathUtils.clamp((armBlendRaw - 0.035) / 0.965, 0, 1);
    } else if (isGenericArm) {
      wArmSocket =
        Math.max(smoothstep(0.180, 0.240, absX), 1 - smoothstep(1.10, 1.24, y)) *
        smoothstep(0.175, 0.230, absX);
    }

    const wNonArm = Math.max(0, 1 - wArmSocket);

    // Push smooth arm weights first if present
    if (wArmSocket > 0.001) {
      const isLeft = x < 0;
      const bSh = isLeft ? BONE_L_SHOULDER : BONE_R_SHOULDER;
      const bEl = isLeft ? BONE_L_ELBOW : BONE_R_ELBOW;
      const bWr = isLeft ? BONE_L_WRIST : BONE_R_WRIST;

      const wWrist = 1 - smoothstep(0.886, 0.935, y);
      const wBelowElbow = 1 - smoothstep(1.13, 1.26, y);
      const wElbow = Math.max(0, wBelowElbow - wWrist);
      const wShoulder = Math.max(0, 1 - wBelowElbow);

      addWeight(s, bSh, wArmSocket * wShoulder);
      addWeight(s, bEl, wArmSocket * wElbow);
      addWeight(s, bWr, wArmSocket * wWrist);
    }

    // Distribute non-arm remainder continuously across head / torso / legs / robe (never snapping at y = 1.08)
    if (wNonArm > 0.001) {
      // 1. Head / Helmet region
      if (isHelmMesh || y >= 1.66) {
        const wMantleChest = isHelmMesh
          ? smoothstep(0.115, 0.165, absX) * (1 - smoothstep(1.66, 1.73, y))
          : 0;
        const wSkullHeadMask = isHelmMesh ? 1.0 : 1 - smoothstep(0.140, 0.195, absX);
        if (y >= 1.72 || (!isHelmMesh && y >= 1.66)) {
          const wHead = wSkullHeadMask;
          addWeight(s, BONE_HEAD, wNonArm * wHead);
          addWeight(s, BONE_CHEST, wNonArm * (1 - wHead));
        } else {
          const wHeadRaw = smoothstep(1.585, 1.655, y) * wSkullHeadMask;
          const wHead = wHeadRaw * (1 - wMantleChest);
          const wNeck = (1 - wHeadRaw) * smoothstep(1.52, 1.59, y) * wSkullHeadMask * (1 - wMantleChest * 0.72);
          const wChest = Math.max(0, 1 - wHead - wNeck);
          addWeight(s, BONE_HEAD, wNonArm * wHead);
          addWeight(s, BONE_NECK, wNonArm * wNeck);
          addWeight(s, BONE_CHEST, wNonArm * wChest);
        }
      }
      // 2. Dedicated Armor Belt, Coat & Cape below y = 0.92
      else if (isArmorMesh && y < 0.92) {
        const wRear = smoothstep(-0.04, -0.22, z);
        const wSideTail = smoothstep(0.24, 0.38, absX) * (1 - smoothstep(-0.02, 0.08, z));
        const wCoatFlow = Math.max(wRear, wSideTail * 0.72);
        const wCapeDepth = smoothstep(0.90, 0.48, y) * wCoatFlow * 0.74;
        const wPelvis = Math.max(0, 1 - wCapeDepth);

        const wToMid = 1 - smoothstep(0.46, 0.76, y);
        const wToLow = 1 - smoothstep(0.22, 0.46, y);
        const wUpper = wCapeDepth * (1 - wToMid);
        const wMid = wCapeDepth * Math.max(0, wToMid - wToLow);
        const wLower = wCapeDepth * wToLow;

        addWeight(s, BONE_PELVIS, wNonArm * wPelvis);
        addWeight(s, BONE_CAPE_UPPER, wNonArm * wUpper);
        addWeight(s, BONE_CAPE_MID, wNonArm * wMid);
        addWeight(s, BONE_CAPE_LOWER, wNonArm * wLower);
      }
      // 3. Legs, boots & harmonically blended tunic hems (with smooth medial x=0 pelvis bridge)
      else if (isLegMesh || y < 0.92) {
        let wLeg: number;
        if (bodyLegWeights) {
          wLeg = bodyLegWeights[i];
        } else {
          const isCenterApronBand =
            isLegMesh && y >= 0.36 && absX < 0.135
              ? (1 - smoothstep(0.055, 0.135, absX)) * smoothstep(0.35, 0.48, y)
              : 0;
          const isCenterSpineStrip =
            y >= 0.20 && absX < 0.065
              ? (1 - smoothstep(0.025, 0.065, absX)) * smoothstep(0.19, 0.32, y)
              : 0;
          const wBridge = centerBridgeVert[i]
            ? 1.0
            : centerBridgeRing1[i]
              ? 0.58
              : centerBridgeRing2[i]
                ? 0.25
                : 0;
          const wPelvisY = smoothstep(0.64, 0.82, y);
          const wPel = THREE.MathUtils.clamp(
            Math.max(wBridge, isCenterApronBand, isCenterSpineStrip, wPelvisY),
            0,
            1,
          );
          wLeg = Math.max(0, 1 - wPel);
        }

        // Prevent ONLY actual centerline bridge triangles (or upper crotch/robe midline) from splitting L/R hips,
        // while keeping separated boots/ankles/calves 100% attached to leg bones
        const medialCutoffY = isMage ? 0.22 : 0.48;
        if (centerBridgeVert[i]) {
          wLeg = 0;
        } else if (centerBridgeRing1[i]) {
          wLeg *= y >= medialCutoffY ? 0.18 : 0.42;
        } else if (centerBridgeRing2[i] && y >= medialCutoffY) {
          wLeg *= 0.55;
        }
        if (y >= medialCutoffY) {
          wLeg *= smoothstep(0.012, 0.048, absX);
        }
        const wPelvisTotal = Math.max(0, 1 - wLeg);

        const isLeft = x < 0;
        const bHip = isLeft ? BONE_L_HIP : BONE_R_HIP;
        const bKnee = isLeft ? BONE_L_KNEE : BONE_R_KNEE;
        const bAnkle = isLeft ? BONE_L_ANKLE : BONE_R_ANKLE;

        const wAnkle = 1 - smoothstep(0.06, 0.16, y);
        const wBelowKnee = 1 - smoothstep(0.41, 0.54, y);
        const wKnee = Math.max(0, wBelowKnee - wAnkle);
        const wHip = Math.max(0, 1 - wBelowKnee);

        // Gently flow rear Mage robe hems onto cape bones so hems trail behind cleanly
        const wMageRearCape =
          isMage && wPelvisTotal > 0.25
            ? smoothstep(-0.075, -0.22, z) * smoothstep(0.88, 0.35, y) * 0.42 * wPelvisTotal
            : 0;
        addWeight(s, BONE_PELVIS, wNonArm * Math.max(0, wPelvisTotal - wMageRearCape));
        if (wMageRearCape > 0.002) {
          const wLow = 1 - smoothstep(0.30, 0.62, y);
          addWeight(s, BONE_CAPE_UPPER, wNonArm * wMageRearCape * (1 - wLow));
          addWeight(s, BONE_CAPE_MID, wNonArm * wMageRearCape * wLow);
        }
        addWeight(s, bHip, wNonArm * wLeg * wHip);
        addWeight(s, bKnee, wNonArm * wLeg * wKnee);
        addWeight(s, bAnkle, wNonArm * wLeg * wAnkle);
      }
      // 4. Spine / Torso (continuous pelvis -> waist -> chest -> neck -> head)
      else {
        if (y < 1.12) {
          const wWaist = smoothstep(0.90, 1.12, y);
          addWeight(s, BONE_PELVIS, wNonArm * (1 - wWaist));
          addWeight(s, BONE_WAIST, wNonArm * wWaist);
        } else if (y < 1.32) {
          const wChest = smoothstep(1.12, 1.32, y);
          addWeight(s, BONE_WAIST, wNonArm * (1 - wChest));
          addWeight(s, BONE_CHEST, wNonArm * wChest);
        } else if (y < 1.52) {
          addWeight(s, BONE_CHEST, wNonArm);
        } else {
          const wHeadMask = 1 - smoothstep(0.095, 0.145, absX);
          const wNeckMask = 1 - smoothstep(0.115, 0.165, absX);
          const wHead = wHeadMask * smoothstep(1.585, 1.655, y);
          const wNeck = (1 - wHead) * wNeckMask * smoothstep(1.52, 1.59, y);
          const wChest = Math.max(0, 1 - wHead - wNeck);
          addWeight(s, BONE_CHEST, wNonArm * wChest);
          addWeight(s, BONE_NECK, wNonArm * wNeck);
          addWeight(s, BONE_HEAD, wNonArm * wHead);
        }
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

/**
 * Dedicated topological + Dirichlet harmonic skinning for `aura-v1.glb`.
 * Flood-fills the detached arm/hand geometry below y = 1.22 cleanly and solves harmonic
 * transitions across shoulder sockets and thigh-coat seams so zero edges tear in idle/hover/combat.
 */
function bakeAuraCharacterSkinAttributes(geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const indexAttr = geometry.getIndex();
  const count = posAttr.count;

  const armMask = new Float32Array(count);
  const legMask = new Float32Array(count);

  if (indexAttr) {
    const graph = buildWeldedGraph(posAttr, indexAttr);
    const { canon, canonList, rowStart, neighbors } = graph;

    const bfsArm = new Uint8Array(count);
    const queue = new Int32Array(canonList.length);
    let qHead = 0;
    let qTail = 0;

    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (y >= 0.82 && y < 1.22 && Math.abs(x) >= 0.265 && z >= (y < 0.94 ? 0.04 : -0.05)) {
        const c = canon[i];
        if (!bfsArm[c]) {
          bfsArm[c] = 1;
          queue[qTail++] = c;
        }
      }
    }

    while (qHead < qTail) {
      const u = queue[qHead++];
      const s = rowStart[u];
      const e = rowStart[u + 1];
      for (let k = s; k < e; k++) {
        const v = neighbors[k];
        if (!bfsArm[v] && posAttr.getY(v) < 1.22) {
          bfsArm[v] = 1;
          queue[qTail++] = v;
        }
      }
    }

    const centerBridgeVert = new Uint8Array(count);
    const triCount = Math.floor(indexAttr.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr.getX(t * 3);
      const i1 = indexAttr.getX(t * 3 + 1);
      const i2 = indexAttr.getX(t * 3 + 2);
      if (bfsArm[canon[i0]] || bfsArm[canon[i1]] || bfsArm[canon[i2]]) continue;
      const minX = Math.min(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const maxX = Math.max(posAttr.getX(i0), posAttr.getX(i1), posAttr.getX(i2));
      const minY = Math.min(posAttr.getY(i0), posAttr.getY(i1), posAttr.getY(i2));
      if (minY < 0.86 && minX <= 0.004 && maxX >= -0.004) {
        centerBridgeVert[canon[i0]] = 1;
        centerBridgeVert[canon[i1]] = 1;
        centerBridgeVert[canon[i2]] = 1;
      }
    }

    const pinArm = new Uint8Array(count);
    const pinLeg = new Uint8Array(count);

    for (let ci = 0; ci < canonList.length; ci++) {
      const u = canonList[ci];
      const x = posAttr.getX(u);
      const y = posAttr.getY(u);
      const z = posAttr.getZ(u);
      const ax = Math.abs(x);

      if (y < 1.18) {
        armMask[u] = bfsArm[u] ? 1 : 0;
        pinArm[u] = 1;
      } else if (y < 1.22 && !bfsArm[u]) {
        armMask[u] = 0;
        pinArm[u] = 1;
      } else if (ax <= 0.165 || y >= 1.62) {
        armMask[u] = 0;
        pinArm[u] = 1;
      } else if (ax >= 0.255 && y < 1.44 && z >= -0.08) {
        armMask[u] = 1;
        pinArm[u] = 1;
      } else {
        armMask[u] = bfsArm[u]
          ? 1
          : smoothstep(0.175, 0.245, ax) * (1 - smoothstep(1.46, 1.62, y));
      }

      const tBoot = 1 - smoothstep(0.14, 0.34, y);
      const cx = x < 0 ? THREE.MathUtils.lerp(-0.185, -0.225, tBoot) : THREE.MathUtils.lerp(0.185, 0.275, tBoot);
      const cz = x < 0 ? THREE.MathUtils.lerp(0.015, -0.028, tBoot) : THREE.MathUtils.lerp(0.010, -0.032, tBoot);
      const rDist = Math.hypot(x - cx, z - cz);

      if (
        y >= 0.82 ||
        centerBridgeVert[u] ||
        bfsArm[u] ||
        (y >= 0.24 && (ax >= 0.32 || z <= -0.165))
      ) {
        legMask[u] = 0;
        pinLeg[u] = 1;
      } else if (
        (y <= 0.20 && ax >= 0.008 && ax <= 0.32 && z >= -0.19) ||
        (y <= 0.54 && rDist < 0.105 && z > -0.14 && ax >= 0.012 && ax < 0.285)
      ) {
        legMask[u] = 1;
        pinLeg[u] = 1;
      } else {
        legMask[u] =
          (1 - smoothstep(0.10, 0.21, rDist)) *
          smoothstep(0.020, 0.068, ax) *
          smoothstep(-0.165, -0.10, z) *
          (1 - smoothstep(0.60, 0.78, y));
      }
    }

    relaxScalarField(graph, armMask, pinArm, 36);
    relaxScalarField(graph, legMask, pinLeg, 36);

    for (let i = 0; i < count; i++) {
      const c = canon[i];
      armMask[i] = armMask[c];
      legMask[i] = legMask[c];
    }
  }

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  const bones = [0, 0, 0, 0];
  const weights = [0, 0, 0, 0];

  const pushWeight = (slotCount: { n: number }, boneIdx: number, w: number) => {
    if (w <= 0.0008 || slotCount.n >= 4) return;
    bones[slotCount.n] = boneIdx;
    weights[slotCount.n] = w;
    slotCount.n += 1;
  };

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const absX = Math.abs(x);
    const isLeft = x < 0;
    const bSh = isLeft ? BONE_L_SHOULDER : BONE_R_SHOULDER;
    const bEl = isLeft ? BONE_L_ELBOW : BONE_R_ELBOW;
    const bWr = isLeft ? BONE_L_WRIST : BONE_R_WRIST;
    const bHip = isLeft ? BONE_L_HIP : BONE_R_HIP;
    const bKnee = isLeft ? BONE_L_KNEE : BONE_R_KNEE;
    const bAnk = isLeft ? BONE_L_ANKLE : BONE_R_ANKLE;

    bones.fill(0);
    weights.fill(0);
    const s = { n: 0 };

    const wSkullMask = 1 - smoothstep(0.140, 0.195, absX);
    if (y >= 1.66 && wSkullMask >= 0.999) {
      skinIndices[i * 4] = BONE_HEAD;
      skinWeights[i * 4] = 1.0;
      continue;
    }

    const wHeadMask =
      (y >= 1.66
        ? 1.0
        : Math.max(1 - smoothstep(0.095, 0.15, absX), smoothstep(1.635, 1.66, y))) * wSkullMask;
    const wNeckMask = (1 - smoothstep(0.11, 0.16, absX)) * wSkullMask;
    const wHead = wHeadMask * (y >= 1.66 ? 1.0 : smoothstep(1.59, 1.655, y));
    const wNeck = y >= 1.66 ? 0 : (1 - wHead) * wNeckMask * smoothstep(1.52, 1.59, y);
    const wNonHead = Math.max(0, 1 - wHead - wNeck);

    const rawArmMask = armMask[i] > 0.03 ? (armMask[i] - 0.03) / 0.97 : 0;
    const effArm = Math.min(wNonHead, rawArmMask * wNonHead);
    const wBody = Math.max(0, wNonHead - effArm);

    pushWeight(s, BONE_HEAD, wHead);
    pushWeight(s, BONE_NECK, wNeck);

    if (effArm > 0.001) {
      const wWr = 1 - smoothstep(0.865, 0.935, y);
      const wBelowEl = 1 - smoothstep(1.13, 1.26, y);
      const wEl = Math.max(0, wBelowEl - wWr);
      const wSh = Math.max(0, 1 - wBelowEl);
      pushWeight(s, bSh, effArm * wSh);
      pushWeight(s, bEl, effArm * wEl);
      pushWeight(s, bWr, effArm * wWr);
    }

    if (wBody > 0.001) {
      if (y < 0.90) {
        const wLeg = wBody * legMask[i];
        const wPelv = wBody - wLeg;
        const wAnk = 1 - smoothstep(0.06, 0.16, y);
        const wBelowK = 1 - smoothstep(0.41, 0.53, y);
        const wK = Math.max(0, wBelowK - wAnk);
        const wH = Math.max(0, 1 - wBelowK);
        pushWeight(s, BONE_PELVIS, wPelv);
        pushWeight(s, bHip, wLeg * wH);
        pushWeight(s, bKnee, wLeg * wK);
        pushWeight(s, bAnk, wLeg * wAnk);
      } else if (y < 1.12) {
        const wWst = smoothstep(0.90, 1.12, y);
        pushWeight(s, BONE_PELVIS, wBody * (1 - wWst));
        pushWeight(s, BONE_WAIST, wBody * wWst);
      } else if (y < 1.32) {
        const wCh = smoothstep(1.12, 1.32, y);
        pushWeight(s, BONE_WAIST, wBody * (1 - wCh));
        pushWeight(s, BONE_CHEST, wBody * wCh);
      } else {
        pushWeight(s, BONE_CHEST, wBody);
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

function bakeWingSkinAttributes(geometry: THREE.BufferGeometry, isLeft: boolean): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  let minAbsX = Infinity;
  let maxAbsX = 0;
  for (let i = 0; i < count; i++) {
    const ax = Math.abs(posAttr.getX(i));
    if (ax < minAbsX) minAbsX = ax;
    if (ax > maxAbsX) maxAbsX = ax;
  }
  const startX = Number.isFinite(minAbsX) ? minAbsX : 0.02;
  const wingSpan = Math.max(0.35, maxAbsX - startX);

  const bRoot = isLeft ? BONE_L_WING_ROOT : BONE_R_WING_ROOT;
  const bMid = isLeft ? BONE_L_WING_MID : BONE_R_WING_MID;
  const bTip = isLeft ? BONE_L_WING_TIP : BONE_R_WING_TIP;

  for (let i = 0; i < count; i++) {
    const absX = Math.abs(posAttr.getX(i));
    const u = THREE.MathUtils.clamp((absX - startX) / wingSpan, 0, 1);

    const wMidBlend = smoothstep(0.16, 0.5, u);
    const wTipBlend = smoothstep(0.52, 0.86, u);

    const wRoot = 1 - wMidBlend;
    const wTip = Math.min(wMidBlend, wTipBlend);
    const wMid = Math.max(0, wMidBlend - wTip);

    const idx = i * 4;
    skinIndices[idx] = bRoot;
    skinIndices[idx + 1] = bMid;
    skinIndices[idx + 2] = bTip;
    skinIndices[idx + 3] = 0;

    const sum = wRoot + wMid + wTip || 1;
    skinWeights[idx] = wRoot / sum;
    skinWeights[idx + 1] = wMid / sum;
    skinWeights[idx + 2] = wTip / sum;
    skinWeights[idx + 3] = 0;
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

type MaterialProfileTier = 'hero' | ArmorSetTier | 'aura' | 'wing';

function resolvePbrProfile(
  tier: MaterialProfileTier,
): { metalness: number; roughness: number; envMapIntensity: number } {
  switch (tier) {
    case 'hero':
      return { metalness: 0.14, roughness: 0.64, envMapIntensity: 0.85 };
    case 'lv1':
      return { metalness: 0.34, roughness: 0.48, envMapIntensity: 0.98 };
    case 'lv10':
      return { metalness: 0.4, roughness: 0.44, envMapIntensity: 1.04 };
    case 'lv20':
      return { metalness: 0.48, roughness: 0.4, envMapIntensity: 1.1 };
    case 'lv30':
      return { metalness: 0.54, roughness: 0.36, envMapIntensity: 1.16 };
    case 'lv40':
      return { metalness: 0.6, roughness: 0.32, envMapIntensity: 1.22 };
    case 'lv50':
      return { metalness: 0.66, roughness: 0.28, envMapIntensity: 1.28 };
    case 'wing':
      return { metalness: 0.16, roughness: 0.5, envMapIntensity: 0.95 };
    default:
      return { metalness: 0.22, roughness: 0.48, envMapIntensity: 0.95 };
  }
}

function extractSubMeshes(
  sceneRoot: THREE.Object3D,
  mode: 'character' | 'wing',
  tier: MaterialProfileTier,
  fullBodyMode?: 'hero' | 'armor_tpose',
): Record<string, CachedSubMesh> {
  const out: Record<string, CachedSubMesh> = {};
  const pbr = resolvePbrProfile(tier);

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const key = (mesh.name || 'body').replace(/\s+/g, '');
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;

    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: pbr.metalness,
      roughness: pbr.roughness,
      envMapIntensity: pbr.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    sceneRoot.updateMatrixWorld(true);
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    if (!geo.getAttribute('skinIndex')) {
      if (mode === 'wing') {
        bakeWingSkinAttributes(geo, key === 'leftWing');
      } else if (fullBodyMode === 'hero') {
        const { heroMasks } = prepareFullBodyGeometry(geo, false);
        bakeCharacterSkinAttributes(geo, 'hero', undefined, heroMasks);
      } else if (fullBodyMode === 'armor_tpose') {
        const { armorData } = prepareFullBodyGeometry(geo, true);
        bakeCharacterSkinAttributes(geo, 'body', armorData);
      } else {
        if (tier === 'aura') {
          prepareAuraBodyGeometry(geo);
        }
        bakeCharacterSkinAttributes(geo, tier === 'aura' ? 'aura' : key);
      }
    }
    geo.computeBoundingSphere();
    out[key] = { geometry: geo, material: mat };
  });
  return out;
}

function extractSingleBodySubMesh(
  sceneRoot: THREE.Object3D,
  tier: MaterialProfileTier,
  fullBodyMode: 'hero' | 'armor_tpose',
): CachedSubMesh | null {
  const parts = extractSubMeshes(sceneRoot, 'character', tier, fullBodyMode);
  return parts.body ?? Object.values(parts)[0] ?? null;
}

function extractEquippedSwordParts(sceneRoot: THREE.Object3D, tier?: string): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: Array<{ geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }> = [];
  const totalBox = new THREE.Box3();
  const meshBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: Math.max(0.55, srcMat?.metalness ?? 0.65),
      roughness: Math.min(0.42, srcMat?.roughness ?? 0.28),
      envMapIntensity: 1.25,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      meshBox.copy(geo.boundingBox);
      totalBox.union(meshBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  const size = new THREE.Vector3();
  totalBox.getSize(size);

  // Rotate longest axis to +Y so any GLB sword orientation aligns uniformly
  const alignMat = new THREE.Matrix4();
  if (size.x >= size.y && size.x >= size.z) {
    alignMat.makeRotationZ(Math.PI * 0.5);
  } else if (size.z >= size.y && size.z >= size.x) {
    alignMat.makeRotationX(Math.PI * 0.5);
  }

  const alignedBox = new THREE.Box3();
  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(alignMat);
    part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) {
      alignedBox.union(part.geometry.boundingBox);
    }
  }

  // Verify which end along Y is narrower (blade tip) vs wider (guard/hilt)
  const yMin = alignedBox.min.y;
  const yMax = alignedBox.max.y;
  const yMid = (yMin + yMax) * 0.5;
  const ySpan = Math.max(0.01, yMax - yMin);
  let upperRadiusSum = 0;
  let upperCount = 0;
  let lowerRadiusSum = 0;
  let lowerCount = 0;

  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 240));
    for (let i = 0; i < pos.count; i += step) {
      const py = pos.getY(i);
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (py > yMid + ySpan * 0.15) {
        upperRadiusSum += r;
        upperCount++;
      } else if (py < yMid - ySpan * 0.15) {
        lowerRadiusSum += r;
        lowerCount++;
      }
    }
  }

  const avgUpper = upperCount > 0 ? upperRadiusSum / upperCount : 0;
  const avgLower = lowerCount > 0 ? lowerRadiusSum / lowerCount : 0;
  if (avgLower > 0 && avgUpper > avgLower * 1.15) {
    const flipMat = new THREE.Matrix4().makeRotationZ(Math.PI);
    alignedBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(flipMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) {
        alignedBox.union(part.geometry.boundingBox);
      }
    }
  }

  const preRotSize = new THREE.Vector3();
  alignedBox.getSize(preRotSize);
  // Rotate crossguard / blade edge plane to Z (flat facing ±X) to match hand-grip orientation
  if (preRotSize.x > preRotSize.z * 1.35) {
    const yawMat = new THREE.Matrix4().makeRotationY(Math.PI * 0.5);
    alignedBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(yawMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) {
        alignedBox.union(part.geometry.boundingBox);
      }
    }
  }

  const finalSize = new THREE.Vector3();
  const finalCenter = new THREE.Vector3();
  alignedBox.getSize(finalSize);
  alignedBox.getCenter(finalCenter);

  const scale = 1.12 / Math.max(0.05, finalSize.y);

  // Locate lower crossguard collar above the pommel so the fist rests snugly right under the guard
  const hiltSearchMaxY = alignedBox.min.y + finalSize.y * 0.45;
  let guardRawY = alignedBox.min.y + finalSize.y * 0.22;
  let guardCollarRawY = -1;
  let widestSpan = 0;
  const sliceCount = 28;
  for (let s = 0; s < sliceCount; s++) {
    const sliceLo = alignedBox.min.y + ((hiltSearchMaxY - alignedBox.min.y) * s) / sliceCount;
    const sliceHi = alignedBox.min.y + ((hiltSearchMaxY - alignedBox.min.y) * (s + 1)) / sliceCount;
    let minS = Infinity;
    let maxS = -Infinity;
    for (const part of rawMeshes) {
      const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) {
        const py = pos.getY(i);
        if (py >= sliceLo && py <= sliceHi) {
          const pz = pos.getZ(i);
          if (pz < minS) minS = pz;
          if (pz > maxS) maxS = pz;
        }
      }
    }
    const span = maxS > minS ? (maxS - minS) * scale : 0;
    const sliceMidScaled = ((sliceLo + sliceHi) * 0.5 - alignedBox.min.y) * scale;
    if (guardCollarRawY < 0 && sliceMidScaled > 0.145 && span >= 0.155) {
      guardCollarRawY = sliceLo;
    }
    if (span > widestSpan) {
      widestSpan = span;
      guardRawY = (sliceLo + sliceHi) * 0.5;
    }
  }

  const scaledGuardFromMin = (guardRawY - alignedBox.min.y) * scale;
  const scaledCollarFromMin =
    guardCollarRawY >= 0 ? (guardCollarRawY - alignedBox.min.y) * scale : scaledGuardFromMin;
  const desiredGripFromMin = Math.max(
    0.095,
    Math.min(scaledCollarFromMin - 0.044, scaledGuardFromMin - 0.050),
  );
  const offsetX = -finalCenter.x * scale;
  const offsetY = -alignedBox.min.y * scale - desiredGripFromMin;
  const offsetZ = -finalCenter.z * scale;
  const normMat = new THREE.Matrix4()
    .makeTranslation(offsetX, offsetY, offsetZ)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  if (tier === 'lv50') {
    const fixMat = new THREE.Matrix4().makeTranslation(0, 0.05, 0);
    normMat.premultiply(fixMat);
  }

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }

  return rawMeshes;
}

function extractSplitWingGeometry(
  srcGeo: THREE.BufferGeometry,
  keepLeft: boolean,
): THREE.BufferGeometry | null {
  const posAttr = srcGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return null;
  const normAttr = srcGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = srcGeo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const indexAttr = srcGeo.getIndex();

  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  const newIndices: number[] = [];
  const remap = new Map<number, number>();
  const posOut: number[] = [];
  const normOut: number[] = [];
  const uvOut: number[] = [];

  const emitVertex = (oldIdx: number): number => {
    const existing = remap.get(oldIdx);
    if (existing !== undefined) return existing;
    const nextIdx = posOut.length / 3;
    remap.set(oldIdx, nextIdx);
    posOut.push(posAttr.getX(oldIdx), posAttr.getY(oldIdx), posAttr.getZ(oldIdx));
    if (normAttr) {
      normOut.push(normAttr.getX(oldIdx), normAttr.getY(oldIdx), normAttr.getZ(oldIdx));
    }
    if (uvAttr) {
      uvOut.push(uvAttr.getX(oldIdx), uvAttr.getY(oldIdx));
    }
    return nextIdx;
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    const cx = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3;
    if (keepLeft ? cx <= 0.002 : cx >= -0.002) {
      newIndices.push(emitVertex(i0), emitVertex(i1), emitVertex(i2));
    }
  }

  if (newIndices.length === 0) return null;

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(posOut, 3));
  if (normAttr && normOut.length === posOut.length) {
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normOut, 3));
  }
  if (uvAttr && uvOut.length > 0) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvOut, 2));
  }
  out.setIndex(newIndices);
  if (!out.getAttribute('normal')) {
    out.computeVertexNormals();
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function extractElfWingParts(sceneRoot: THREE.Object3D): {
  left: CachedSubMesh | null;
  right: CachedSubMesh | null;
} {
  sceneRoot.updateMatrixWorld(true);
  const pbr = resolvePbrProfile('wing');
  const meshes: THREE.Mesh[] = [];

  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      meshes.push(obj as THREE.Mesh);
    }
  });

  if (meshes.length === 0) {
    return { left: null, right: null };
  }

  const cloneStdMat = (mesh: THREE.Mesh): THREE.MeshStandardMaterial => {
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: pbr.metalness,
      roughness: pbr.roughness,
      envMapIntensity: pbr.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }
    return mat;
  };

  const finalizeSingleWingGeo = (geo: THREE.BufferGeometry, isLeft: boolean): void => {
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (bb) {
      const spanX = Math.max(0.1, bb.max.x - bb.min.x);
      const targetWingSpan = 1.04;
      const scale = spanX < 0.72 || spanX > 1.35 ? targetWingSpan / spanX : 1.0;
      if (scale !== 1.0) {
        geo.scale(scale, scale, scale);
        geo.computeBoundingBox();
      }
      const bb2 = geo.boundingBox!;
      const rootEdgeX = isLeft ? bb2.max.x : bb2.min.x;
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
      let innerSumY = 0;
      let innerSumZ = 0;
      let innerCount = 0;
      if (posAttr) {
        const step = Math.max(1, Math.floor(posAttr.count / 1200));
        for (let i = 0; i < posAttr.count; i += step) {
          const vx = posAttr.getX(i);
          if (Math.abs(vx - rootEdgeX) <= 0.24) {
            innerSumY += posAttr.getY(i);
            innerSumZ += posAttr.getZ(i);
            innerCount++;
          }
        }
      }
      // Align inner wing attachment core at local (y=0, z=0) & flush near ±0.02m so wings anchor cleanly on upper back
      const shiftX = isLeft ? -0.02 - bb2.max.x : 0.02 - bb2.min.x;
      const shiftY =
        innerCount > 0 ? -(innerSumY / innerCount) : -((bb2.min.y + bb2.max.y) * 0.5);
      const shiftZ =
        innerCount > 0 ? -(innerSumZ / innerCount) : -((bb2.min.z + bb2.max.z) * 0.5);
      geo.translate(shiftX, shiftY, shiftZ);
    }
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    bakeWingSkinAttributes(geo, isLeft);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  };

  // Case A: Single unified wing mesh spanning both sides (-X .. +X)
  if (meshes.length === 1) {
    const mesh = meshes[0];
    const baseGeo = mesh.geometry.clone();
    baseGeo.applyMatrix4(mesh.matrixWorld);
    baseGeo.computeBoundingBox();
    const bb = baseGeo.boundingBox;
    const mat = cloneStdMat(mesh);
    if (bb && bb.min.x < -0.2 && bb.max.x > 0.2) {
      const leftGeo = extractSplitWingGeometry(baseGeo, true);
      const rightGeo = extractSplitWingGeometry(baseGeo, false);
      baseGeo.dispose();
      if (leftGeo) finalizeSingleWingGeo(leftGeo, true);
      if (rightGeo) finalizeSingleWingGeo(rightGeo, false);
      return {
        left: leftGeo ? { geometry: leftGeo, material: mat } : null,
        right: rightGeo ? { geometry: rightGeo, material: mat.clone() } : null,
      };
    }
  }

  // Case B: Separate left/right wing meshes (or fallback detection by centroid X)
  let leftSub: CachedSubMesh | null = null;
  let rightSub: CachedSubMesh | null = null;
  for (const mesh of meshes) {
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    const center = new THREE.Vector3();
    geo.boundingBox?.getCenter(center);
    const nameLower = (mesh.name || '').toLowerCase();
    const isLeft = nameLower.includes('left') || center.x < 0;
    finalizeSingleWingGeo(geo, isLeft);
    const sub: CachedSubMesh = { geometry: geo, material: cloneStdMat(mesh) };
    if (isLeft && !leftSub) {
      leftSub = sub;
    } else if (!isLeft && !rightSub) {
      rightSub = sub;
    }
  }
  return { left: leftSub, right: rightSub };
}

/**
 * Prepares any Elf full-body GLB (hero-eff-v1, efflv1..50-v1, effaura-v1) already in canonical
 * ground-up coordinates (`y ∈ [0, 1.904]`, facing `+Z`, centered `X = 0, Z = 0`):
 *  - Isolates arms cleanly via topological BFS + harmonic Laplacian shoulder diffusion
 *  - Dynamically measures each Elf model's actual A-pose arm elevation (~42°–50° down from
 *    horizontal) and lowers ONLY the delta needed to reach a natural hanging rest pose
 *    (`x ≈ ±0.245, wrist y ≈ 0.85`), matching the 26-bone skeleton identically to Royal Knight.
 *  - Gently aligns wrists toward `+0.025 Z` and curls open fingers for bow/quiver combat.
 */
function prepareElfAPoseGeometry(
  geometry: THREE.BufferGeometry,
  isMage = false,
): PreparedArmorData {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const indexAttr = geometry.getIndex();
  const count = posAttr.count;
  const armMask = new Uint8Array(count);
  const armWeights = new Float32Array(count);

  let maxAbsX = 0;
  for (let i = 0; i < count; i++) {
    const ax = Math.abs(posAttr.getX(i));
    if (ax > maxAbsX) maxAbsX = ax;
  }

  if (indexAttr) {
    const graph = buildWeldedGraph(posAttr, indexAttr);
    const { canon, canonList, rowStart, neighbors } = graph;

    const isTopoArm = new Uint8Array(count);
    const queue = new Int32Array(canonList.length);
    let qHead = 0;
    let qTail = 0;

    // Seed arm/forearm/hand vertices cleanly; distinguish true A-pose (>0.52) from lowered arms like mageaura (<=0.52)
    const isTrueAPose = maxAbsX > 0.52;
    const seedX = maxAbsX > 0.78 ? 0.60 : !isTrueAPose ? 0.32 : isMage ? 0.47 : 0.44;
    const minSeedY = !isTrueAPose ? 0.68 : isMage ? 0.88 : 0.76;
    const maxSeedY = isMage ? 1.50 : 1.54;
    const floodMinX = !isTrueAPose ? 0.205 : isMage ? 0.22 : 0.205;
    const floodMinY = !isTrueAPose ? 0.66 : isMage ? 0.82 : 0.76;
    const floodMaxY = isMage ? 1.54 : 1.56;
    for (let i = 0; i < count; i++) {
      const ax = Math.abs(posAttr.getX(i));
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (ax > seedX && y >= minSeedY && y <= maxSeedY && (!isMage || z > -0.175)) {
        const c = canon[i];
        if (!isTopoArm[c]) {
          isTopoArm[c] = 1;
          queue[qTail++] = c;
        }
      }
    }

    while (qHead < qTail) {
      const u = queue[qHead++];
      const s = rowStart[u];
      const e = rowStart[u + 1];
      for (let k = s; k < e; k++) {
        const v = neighbors[k];
        const vax = Math.abs(posAttr.getX(v));
        const vy = posAttr.getY(v);
        const vz = posAttr.getZ(v);
        const mageRobesClear = !isMage || (vz > -0.165 && (vy >= 1.22 || vax >= 0.255));
        if (!isTopoArm[v] && vax >= floodMinX && vy >= floodMinY && vy <= floodMaxY && mageRobesClear) {
          isTopoArm[v] = 1;
          queue[qTail++] = v;
        }
      }
    }

    const field = new Float32Array(count);
    const pinned = new Uint8Array(count);
    for (let ci = 0; ci < canonList.length; ci++) {
      const u = canonList[ci];
      const ax = Math.abs(posAttr.getX(u));
      const y = posAttr.getY(u);
      const z = posAttr.getZ(u);
      const minFieldY = !isTrueAPose ? 0.66 : isMage ? 0.82 : 0.76;
      if (ax <= (isMage ? 0.175 : 0.165) || (isMage && z <= -0.165) || y <= minFieldY || y >= 1.57) {
        field[u] = 0;
        pinned[u] = 1;
      } else if (isTopoArm[u] && ax >= (isTrueAPose ? 0.335 : 0.275) && y <= 1.48) {
        field[u] = 1;
        pinned[u] = 1;
      } else if (isTopoArm[u]) {
        field[u] = smoothstep(0.18, isTrueAPose ? 0.335 : 0.275, ax);
      } else if (isMage) {
        field[u] = 0;
        if (ax <= 0.235 && y < 1.24) pinned[u] = 1;
      } else {
        field[u] = smoothstep(0.185, 0.34, ax) * smoothstep(1.22, 1.42, y) * (1 - smoothstep(1.50, 1.58, y));
      }
    }

    relaxScalarField(graph, field, pinned, 36);
    for (let i = 0; i < count; i++) {
      const w = field[canon[i]];
      armWeights[i] = w;
      if (w >= 0.45) armMask[i] = 1;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const ax = Math.abs(posAttr.getX(i));
      const y = posAttr.getY(i);
      const w =
        smoothstep(0.175, 0.30, ax) *
        smoothstep(isMage ? 0.90 : 0.84, 1.24, y) *
        (1 - smoothstep(1.52, 1.58, y));
      armWeights[i] = w;
      if (w >= 0.45) armMask[i] = 1;
    }
  }

  // Only fold arms downward if the source model is in an A-pose or T-pose (|x|max > 0.52)
  if (maxAbsX > 0.52) {
    const pivotAbsX = 0.215;
    const pivotY = 1.455;
    const targetOutwardRad = 0.055; // ~3.1 deg outward hang -> wrists settle cleanly at x ≈ ±0.248, y ≈ 0.845

    for (const sign of [-1, 1] as const) {
      let sideMaxAbsX = 0;
      for (let i = 0; i < count; i++) {
        if (armWeights[i] < 0.75) continue;
        const xSigned = posAttr.getX(i) * sign;
        if (xSigned > sideMaxAbsX) sideMaxAbsX = xSigned;
      }
      if (sideMaxAbsX < 0.44) continue;

      let wXSum = 0;
      let wYSum = 0;
      let wZSum = 0;
      let wCnt = 0;
      const bandLo = sideMaxAbsX - 0.16;
      const bandHi = sideMaxAbsX - 0.04;
      for (let i = 0; i < count; i++) {
        if (armWeights[i] < 0.8) continue;
        const xSigned = posAttr.getX(i) * sign;
        if (xSigned >= bandLo && xSigned <= bandHi) {
          wXSum += posAttr.getX(i);
          wYSum += posAttr.getY(i);
          wZSum += posAttr.getZ(i);
          wCnt++;
        }
      }
      if (wCnt === 0) continue;

      const wristX = wXSum / wCnt;
      const wristY = wYSum / wCnt;
      const wristZ = wZSum / wCnt;
      const px = sign * pivotAbsX;
      const vx = (wristX - px) * sign;
      const vy = wristY - pivotY;
      const thetaOut = Math.atan2(Math.max(0.01, vx), Math.max(0.05, -vy));
      const dropAngle = Math.max(0, thetaOut - targetOutwardRad);
      if (dropAngle <= 0.02) continue;

      // Signed rotation around Z: bring +X arm inward (-angle), -X arm inward (+angle)
      const signedRotZ = -sign * dropAngle;
      const cosA = Math.cos(signedRotZ);
      const sinA = Math.sin(signedRotZ);
      const shiftZ = 0.022 - wristZ;

      // Also curl outer fingertips slightly inward so bow/unarmed hands sit naturally in grip
      const wristRadius = Math.hypot(vx, vy);

      for (let i = 0; i < count; i++) {
        const blend = armWeights[i];
        if (blend <= 0.0005) continue;
        const x0 = posAttr.getX(i);
        if (x0 * sign <= 0.05) continue;

        const y0 = posAttr.getY(i);
        const z0 = posAttr.getZ(i);

        const localAngle = signedRotZ * blend;
        const cL = blend > 0.999 ? cosA : Math.cos(localAngle);
        const sL = blend > 0.999 ? sinA : Math.sin(localAngle);

        const dx = x0 - px;
        const dy = y0 - pivotY;
        const distArm = Math.hypot(dx, dy);

        let rx = px + dx * cL - dy * sL;
        let ry = pivotY + dx * sL + dy * cL;
        const alignT = smoothstep(0.24, Math.max(0.36, wristRadius), distArm) * blend;
        const rz = z0 + shiftZ * alignT;

        // Gentle inward finger curl below the wrist line (lighter for Mage bell sleeves)
        if (distArm > wristRadius + 0.018 && ry < 0.855) {
          const fingerT = smoothstep(wristRadius + 0.018, wristRadius + 0.095, distArm) * blend;
          rx -= sign * (isMage ? 0.008 : 0.018) * fingerT;
          ry += (isMage ? 0.006 : 0.014) * fingerT;
        }

        posAttr.setXYZ(i, rx, ry, rz);

        if (normAttr) {
          const nx = normAttr.getX(i);
          const ny = normAttr.getY(i);
          const nz = normAttr.getZ(i);
          const rnx = nx * cL - ny * sL;
          const rny = nx * sL + ny * cL;
          const nLen = Math.hypot(rnx, rny, nz) || 1;
          normAttr.setXYZ(i, rnx / nLen, rny / nLen, nz / nLen);
        }
      }
    }
  }

  posAttr.needsUpdate = true;
  if (normAttr) normAttr.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { armMask, armWeights };
}

function extractElfBodySubMeshes(
  sceneRoot: THREE.Object3D,
  tier: MaterialProfileTier,
  isMage = false,
): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const pbr = resolvePbrProfile(tier);
  const rawMeshes: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.MeshStandardMaterial;
    partKey: string;
  }> = [];
  const totalBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;

    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: pbr.metalness,
      roughness: pbr.roughness,
      envMapIntensity: pbr.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
      totalBox.union(geo.boundingBox);
    }
    rawMeshes.push({ geometry: geo, material: mat, partKey: (mesh.name || 'body').toLowerCase() });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  // Normalize full assembly into canonical Knight character bounds: height = 1.903m, soles at y = 0, centered X/Z
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  totalBox.getSize(size);
  totalBox.getCenter(center);

  const scale = Math.abs(size.y - 1.903) > 0.025 ? 1.903 / Math.max(0.2, size.y) : 1.0;
  const shiftX = -center.x * scale;
  const shiftY = -totalBox.min.y * scale;
  const shiftZ = -center.z * scale;
  const normMat = new THREE.Matrix4()
    .makeTranslation(shiftX, shiftY, shiftZ)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  const out: CachedSubMesh[] = [];
  for (const part of rawMeshes) {
    const geo = part.geometry;
    geo.applyMatrix4(normMat);

    if (!geo.getAttribute('skinIndex')) {
      const armorData = prepareElfAPoseGeometry(geo, isMage);
      bakeCharacterSkinAttributes(geo, 'body', armorData, undefined, isMage);
    }
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    out.push({ geometry: geo, material: part.material });
  }

  return out;
}

function extractEquippedCrossbowParts(sceneRoot: THREE.Object3D, targetLength = 1.35): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: CachedSubMesh[] = [];
  const totalBox = new THREE.Box3();
  const meshBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.2,
      metalness: Math.max(0.4, srcMat?.metalness ?? 0.6),
      roughness: Math.min(0.45, srcMat?.roughness ?? 0.3),
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      meshBox.copy(geo.boundingBox);
      totalBox.union(meshBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  const center = new THREE.Vector3();
  totalBox.getCenter(center);
  const size = new THREE.Vector3();
  totalBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.01);
  const scale = targetLength / maxDim;

  const centerAndScaleMat = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y - size.y * 0.1, -center.z));

  const alignedMeshes: CachedSubMesh[] = [];
  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(centerAndScaleMat);
    part.geometry.computeVertexNormals();
    part.geometry.computeBoundingBox();
    alignedMeshes.push(part);
  }
  return alignedMeshes;
}

function extractEquippedBowParts(sceneRoot: THREE.Object3D, targetHeight = 1.38): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: CachedSubMesh[] = [];
  const totalBox = new THREE.Box3();
  const meshBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: Math.max(0.35, srcMat?.metalness ?? 0.55),
      roughness: Math.min(0.48, srcMat?.roughness ?? 0.34),
      envMapIntensity: 1.2,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      meshBox.copy(geo.boundingBox);
      totalBox.union(meshBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  // Sample vertices across all parts to find true farthest-point limb-to-limb chord axis
  const samples: THREE.Vector3[] = [];
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 320));
    for (let i = 0; i < pos.count; i += step) {
      samples.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
  }
  const majorDir = new THREE.Vector3(0, 1, 0);
  if (samples.length >= 2) {
    let bestD2 = -1;
    let pA = samples[0];
    let pB = samples[1];
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      for (let j = i + 1; j < samples.length; j++) {
        const d2 = a.distanceToSquared(samples[j]);
        if (d2 > bestD2) {
          bestD2 = d2;
          pA = a;
          pB = samples[j];
        }
      }
    }
    if (bestD2 > 0.01) {
      majorDir.subVectors(pB, pA).normalize();
      if (majorDir.y < 0) majorDir.negate();
    }
  }

  // Rotate limb-to-limb major axis onto +Y (handles vertical bow1..50 and tilted/horizontal effbow-v1)
  const alignQuat = new THREE.Quaternion().setFromUnitVectors(majorDir, new THREE.Vector3(0, 1, 0));
  const alignMat = new THREE.Matrix4().makeRotationFromQuaternion(alignQuat);

  const alignedBox = new THREE.Box3();
  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(alignMat);
    part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) alignedBox.union(part.geometry.boundingBox);
  }

  // Rotate around Y so the narrow thickness axis aligns with X and bow curve lies in YZ plane
  const postSize = new THREE.Vector3();
  alignedBox.getSize(postSize);
  let bestYaw = 0;
  let minSpanX = Infinity;
  for (let deg = 0; deg < 180; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const cY = Math.cos(rad);
    const sY = Math.sin(rad);
    let lo = Infinity;
    let hi = -Infinity;
    for (const part of rawMeshes) {
      const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) continue;
      const step = Math.max(1, Math.floor(pos.count / 180));
      for (let i = 0; i < pos.count; i += step) {
        const rx = pos.getX(i) * cY + pos.getZ(i) * sY;
        if (rx < lo) lo = rx;
        if (rx > hi) hi = rx;
      }
    }
    if (hi - lo < minSpanX) {
      minSpanX = hi - lo;
      bestYaw = rad;
    }
  }
  if (bestYaw > 0.001) {
    const yawMat = new THREE.Matrix4().makeRotationY(bestYaw);
    alignedBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(yawMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) alignedBox.union(part.geometry.boundingBox);
    }
  } else if (postSize.x > postSize.z * 1.15) {
    const yawMat = new THREE.Matrix4().makeRotationY(Math.PI * 0.5);
    alignedBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(yawMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) alignedBox.union(part.geometry.boundingBox);
    }
  }

  // Verify bow arch belly (mid-Y grip) points +Z forward and limb tips sweep -Z toward string
  const yCenter = (alignedBox.min.y + alignedBox.max.y) * 0.5;
  const yHalf = Math.max(0.05, (alignedBox.max.y - alignedBox.min.y) * 0.5);
  let midZSum = 0;
  let midZCnt = 0;
  let tipZSum = 0;
  let tipZCnt = 0;
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (Math.abs(py - yCenter) < yHalf * 0.16) {
        midZSum += pz;
        midZCnt++;
      } else if (Math.abs(py - yCenter) > yHalf * 0.72) {
        tipZSum += pz;
        tipZCnt++;
      }
    }
  }
  if (midZCnt > 0 && tipZCnt > 0 && midZSum / midZCnt < tipZSum / tipZCnt) {
    const flipYMat = new THREE.Matrix4().makeRotationY(Math.PI);
    alignedBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(flipYMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) alignedBox.union(part.geometry.boundingBox);
    }
  }

  // Re-measure grip Z center so the bow handle sits inside leftArm.wrist at (0, 0, 0)
  let gripZSum = 0;
  let gripZCnt = 0;
  const finalSize = new THREE.Vector3();
  const finalCenter = new THREE.Vector3();
  alignedBox.getSize(finalSize);
  alignedBox.getCenter(finalCenter);
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      if (Math.abs(pos.getY(i) - finalCenter.y) < finalSize.y * 0.08) {
        gripZSum += pos.getZ(i);
        gripZCnt++;
      }
    }
  }
  const gripZ = gripZCnt > 0 ? gripZSum / gripZCnt : finalCenter.z;

  const scale = targetHeight / Math.max(0.1, finalSize.y);
  const normMat = new THREE.Matrix4()
    .makeTranslation(-finalCenter.x * scale, -finalCenter.y * scale, -gripZ * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }

  return rawMeshes;
}

function extractWeaponSubMesh(sceneRoot: THREE.Object3D): CachedSubMesh | null {
  let picked: CachedSubMesh | null = null;
  const pbr = resolvePbrProfile('aura');

  sceneRoot.traverse((obj) => {
    if (picked || !(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;

    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: pbr.metalness,
      roughness: pbr.roughness,
      envMapIntensity: pbr.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    geo.computeBoundingSphere();
    picked = { geometry: geo, material: mat };
  });

  return picked;
}

function collectSkillGlbMeshes(sceneRoot: THREE.Object3D | null): CachedSubMesh[] {
  if (!sceneRoot) return [];
  sceneRoot.updateMatrixWorld(true);
  const pbr = resolvePbrProfile('aura');
  const out: CachedSubMesh[] = [];

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;

    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x0ea5e9),
      emissiveIntensity: Math.max(0.65, srcMat?.emissiveIntensity ?? 0.85),
      metalness: Math.max(0.45, pbr.metalness),
      roughness: Math.min(0.42, pbr.roughness),
      envMapIntensity: pbr.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    out.push({ geometry: geo, material: mat });
  });

  return out;
}

/** Normalizes bowkill.glb so arrowhead points along +Z with total length ~1.12m centered at origin */
function extractNormalizedBowKillParts(sceneRoot: THREE.Object3D | null): CachedSubMesh[] {
  const parts = collectSkillGlbMeshes(sceneRoot);
  if (parts.length === 0) return [];

  const rotMat = new THREE.Matrix4().makeRotationX(Math.PI * 0.5); // +Y tip -> +Z
  const box = new THREE.Box3();
  for (const part of parts) {
    part.geometry.applyMatrix4(rotMat);
    part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) box.union(part.geometry.boundingBox);
  }
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = 1.12 / Math.max(0.1, size.z);
  const normMat = new THREE.Matrix4()
    .makeTranslation(-center.x * scale, -center.y * scale, -center.z * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  for (const part of parts) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }
  return parts;
}

function extractEquippedOrbParts(sceneRoot: THREE.Object3D, targetDiameter = 0.25): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: CachedSubMesh[] = [];
  const totalBox = new THREE.Box3();
  const meshBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x2e1065),
      emissiveIntensity: Math.max(0.45, srcMat?.emissiveIntensity ?? 0.65),
      metalness: Math.max(0.32, srcMat?.metalness ?? 0.45),
      roughness: Math.min(0.42, srcMat?.roughness ?? 0.28),
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      meshBox.copy(geo.boundingBox);
      totalBox.union(meshBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  totalBox.getSize(size);
  totalBox.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.01);
  const scale = targetDiameter / maxDim;

  const normMat = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }
  return rawMeshes;
}

/**
 * Normalizes Mage wizard staff GLBs (`orblv1..50.glb`) to full length (`~1.66m`) along +Y:
 *  - Verifies ornate crystal/crescent head points +Y
 *  - Centers the slender shaft grip band (~43.5% height) at hand origin `(0, 0, 0)`
 *    so the crystal tip rises ~0.94m above the fist and lower shaft extends ~0.72m below.
 */
function extractEquippedStaffParts(sceneRoot: THREE.Object3D, targetHeight = 1.66): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: CachedSubMesh[] = [];
  const totalBox = new THREE.Box3();
  const meshBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x2e1065),
      emissiveIntensity: Math.max(0.42, srcMat?.emissiveIntensity ?? 0.6),
      metalness: Math.max(0.45, srcMat?.metalness ?? 0.55),
      roughness: Math.min(0.4, srcMat?.roughness ?? 0.28),
      envMapIntensity: 1.32,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      meshBox.copy(geo.boundingBox);
      totalBox.union(meshBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  const size = new THREE.Vector3();
  totalBox.getSize(size);

  // Align longest staff axis with +Y
  if (size.x > size.y * 1.15 || size.z > size.y * 1.15) {
    const rotMat =
      size.x >= size.z
        ? new THREE.Matrix4().makeRotationZ(Math.PI * 0.5)
        : new THREE.Matrix4().makeRotationX(Math.PI * 0.5);
    totalBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(rotMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) totalBox.union(part.geometry.boundingBox);
    }
  }

  // Ensure the heavier/ornate crystal staff head points UP (+Y)
  const yMid = (totalBox.min.y + totalBox.max.y) * 0.5;
  const ySpan = Math.max(0.05, totalBox.max.y - totalBox.min.y);
  let upperR = 0;
  let upperN = 0;
  let lowerR = 0;
  let lowerN = 0;
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 240));
    for (let i = 0; i < pos.count; i += step) {
      const py = pos.getY(i);
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (py > yMid + ySpan * 0.18) {
        upperR += r;
        upperN++;
      } else if (py < yMid - ySpan * 0.18) {
        lowerR += r;
        lowerN++;
      }
    }
  }
  const avgUp = upperN > 0 ? upperR / upperN : 0;
  const avgLo = lowerN > 0 ? lowerR / lowerN : 0;
  if (avgLo > avgUp * 1.12) {
    const flipMat = new THREE.Matrix4().makeRotationZ(Math.PI);
    totalBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(flipMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) totalBox.union(part.geometry.boundingBox);
    }
  }

  // Rotate widest crescent/crystal head plane cleanly to face forward-outward
  totalBox.getSize(size);
  if (size.z > size.x * 1.25) {
    const yawMat = new THREE.Matrix4().makeRotationY(Math.PI * 0.5);
    totalBox.makeEmpty();
    for (const part of rawMeshes) {
      part.geometry.applyMatrix4(yawMat);
      part.geometry.computeBoundingBox();
      if (part.geometry.boundingBox) totalBox.union(part.geometry.boundingBox);
    }
    totalBox.getSize(size);
  }

  const gripRawY = totalBox.min.y + size.y * 0.435;
  let gripXSum = 0;
  let gripZSum = 0;
  let gripCnt = 0;
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 320));
    for (let i = 0; i < pos.count; i += step) {
      if (Math.abs(pos.getY(i) - gripRawY) < size.y * 0.08) {
        gripXSum += pos.getX(i);
        gripZSum += pos.getZ(i);
        gripCnt++;
      }
    }
  }
  const center = new THREE.Vector3();
  totalBox.getCenter(center);
  const gripX = gripCnt > 0 ? gripXSum / gripCnt : center.x;
  const gripZ = gripCnt > 0 ? gripZSum / gripCnt : center.z;

  const scale = targetHeight / Math.max(0.1, size.y);
  const normMat = new THREE.Matrix4()
    .makeTranslation(-gripX * scale, -gripRawY * scale, -gripZ * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }
  return rawMeshes;
}

function splitTriangleSubset(
  srcGeo: THREE.BufferGeometry,
  keepPredicate: (cx: number, cy: number, cz: number) => boolean,
): THREE.BufferGeometry | null {
  const posAttr = srcGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return null;
  const normAttr = srcGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = srcGeo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const indexAttr = srcGeo.getIndex();

  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  const newIndices: number[] = [];
  const remap = new Map<number, number>();
  const posOut: number[] = [];
  const normOut: number[] = [];
  const uvOut: number[] = [];

  const emitVertex = (oldIdx: number): number => {
    const existing = remap.get(oldIdx);
    if (existing !== undefined) return existing;
    const nextIdx = posOut.length / 3;
    remap.set(oldIdx, nextIdx);
    posOut.push(posAttr.getX(oldIdx), posAttr.getY(oldIdx), posAttr.getZ(oldIdx));
    if (normAttr) {
      normOut.push(normAttr.getX(oldIdx), normAttr.getY(oldIdx), normAttr.getZ(oldIdx));
    }
    if (uvAttr) {
      uvOut.push(uvAttr.getX(oldIdx), uvAttr.getY(oldIdx));
    }
    return nextIdx;
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    const cx = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3;
    const cy = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;
    const cz = (posAttr.getZ(i0) + posAttr.getZ(i1) + posAttr.getZ(i2)) / 3;
    if (keepPredicate(cx, cy, cz)) {
      newIndices.push(emitVertex(i0), emitVertex(i1), emitVertex(i2));
    }
  }

  if (newIndices.length === 0) return null;

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(posOut, 3));
  if (normAttr && normOut.length === posOut.length) {
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normOut, 3));
  }
  if (uvAttr && uvOut.length > 0) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvOut, 2));
  }
  out.setIndex(newIndices);
  if (!out.getAttribute('normal')) {
    out.computeVertexNormals();
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Extracts transformed Mage body + flapping back wings from `mageaura-v1.glb`.
 * Separates rear wing geometry so left/right wing bones animate continuous flapping while body follows 26-bone rig.
 */
function extractMageAuraAndWingParts(sceneRoot: THREE.Object3D): {
  bodyParts: CachedSubMesh[];
  wings: { left: CachedSubMesh | null; right: CachedSubMesh | null };
} {
  sceneRoot.updateMatrixWorld(true);
  const pbrAura = resolvePbrProfile('aura');
  const pbrWing = resolvePbrProfile('wing');
  const rawMeshes: Array<{
    geometry: THREE.BufferGeometry;
    srcMat: THREE.MeshStandardMaterial;
    nameLower: string;
  }> = [];
  const totalBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
      totalBox.union(geo.boundingBox);
    }
    rawMeshes.push({ geometry: geo, srcMat, nameLower: (mesh.name || '').toLowerCase() });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) {
    return { bodyParts: [], wings: { left: null, right: null } };
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  totalBox.getSize(size);
  totalBox.getCenter(center);

  // Measure central torso/head/feet column so towering wing tips don't shrink the Mage body
  let coreMinY = Infinity;
  let coreMaxY = -Infinity;
  let coreZSum = 0;
  let coreZCount = 0;
  const colHalfX = Math.max(0.16, size.x * 0.14);
  for (const part of rawMeshes) {
    const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const step = Math.max(1, Math.floor(pos.count / 1200));
    for (let i = 0; i < pos.count; i += step) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (Math.abs(px - center.x) < colHalfX && pz > center.z - size.z * 0.25) {
        if (py < coreMinY) coreMinY = py;
        if (py > coreMaxY) coreMaxY = py;
        coreZSum += pz;
        coreZCount++;
      }
    }
  }
  const bodySpanY = coreMaxY > coreMinY + 0.25 ? coreMaxY - coreMinY : size.y;
  const baseMinY = coreMaxY > coreMinY + 0.25 ? coreMinY : totalBox.min.y;
  const baseCenterZ = coreZCount > 0 ? coreZSum / coreZCount : center.z;
  const scale = Math.abs(bodySpanY - 1.903) > 0.025 ? 1.903 / Math.max(0.2, bodySpanY) : 1.0;

  const normMat = new THREE.Matrix4()
    .makeTranslation(-center.x * scale, -baseMinY * scale, -baseCenterZ * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  const cloneMat = (srcMat: THREE.MeshStandardMaterial | undefined, profile: { metalness: number; roughness: number; envMapIntensity: number }) => {
    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: srcMat?.emissiveIntensity ?? 1.0,
      metalness: profile.metalness,
      roughness: profile.roughness,
      envMapIntensity: profile.envMapIntensity,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }
    return mat;
  };

  const bodyParts: CachedSubMesh[] = [];
  const leftWingGeos: THREE.BufferGeometry[] = [];
  const rightWingGeos: THREE.BufferGeometry[] = [];
  let leftWingMat: THREE.MeshStandardMaterial | null = null;
  let rightWingMat: THREE.MeshStandardMaterial | null = null;

  const isWingTri = (cx: number, cy: number, cz: number): boolean =>
    cz < -0.145 &&
    Math.abs(cx) > 0.18 &&
    cy > 1.04 &&
    (Math.abs(cx) > 0.28 || cz < -0.22 || cy > 1.54);

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    const namedWing = /wing|feather|fly/.test(part.nameLower);
    if (namedWing) {
      const lGeo = splitTriangleSubset(part.geometry, (cx) => cx <= 0.002);
      const rGeo = splitTriangleSubset(part.geometry, (cx) => cx >= -0.002);
      part.geometry.dispose();
      if (lGeo) {
        leftWingGeos.push(lGeo);
        if (!leftWingMat) leftWingMat = cloneMat(part.srcMat, pbrWing);
      }
      if (rGeo) {
        rightWingGeos.push(rGeo);
        if (!rightWingMat) rightWingMat = cloneMat(part.srcMat, pbrWing);
      }
      continue;
    }

    const lGeo = splitTriangleSubset(part.geometry, (cx, cy, cz) => cx <= 0.002 && isWingTri(cx, cy, cz));
    const rGeo = splitTriangleSubset(part.geometry, (cx, cy, cz) => cx >= -0.002 && isWingTri(cx, cy, cz));
    const bodyGeo =
      lGeo || rGeo
        ? splitTriangleSubset(part.geometry, (cx, cy, cz) => !isWingTri(cx, cy, cz))
        : part.geometry;

    if (lGeo) {
      leftWingGeos.push(lGeo);
      if (!leftWingMat) leftWingMat = cloneMat(part.srcMat, pbrWing);
    }
    if (rGeo) {
      rightWingGeos.push(rGeo);
      if (!rightWingMat) rightWingMat = cloneMat(part.srcMat, pbrWing);
    }
    if (lGeo || rGeo) {
      part.geometry.dispose();
    }

    if (bodyGeo) {
      if (!bodyGeo.getAttribute('skinIndex')) {
        const armorData = prepareElfAPoseGeometry(bodyGeo, true);
        bakeCharacterSkinAttributes(bodyGeo, 'body', armorData, undefined, true);
      }
      if (!bodyGeo.getAttribute('normal')) {
        bodyGeo.computeVertexNormals();
      }
      bodyGeo.computeBoundingBox();
      bodyGeo.computeBoundingSphere();
      bodyParts.push({ geometry: bodyGeo, material: cloneMat(part.srcMat, pbrAura) });
    }
  }

  const buildHalfWing = (geos: THREE.BufferGeometry[], isLeft: boolean): THREE.BufferGeometry | null => {
    if (geos.length === 0) return null;
    let baseGeo: THREE.BufferGeometry;
    if (geos.length === 1) {
      baseGeo = geos[0];
    } else {
      const prepared = geos.map((g) => {
        const clone = g.index ? g.toNonIndexed() : g.clone();
        if (!clone.getAttribute('normal')) clone.computeVertexNormals();
        return clone;
      });
      baseGeo = mergeGeometries(prepared, false) ?? geos[0];
      for (const g of prepared) g.dispose();
      for (const g of geos) g.dispose();
    }
    // Translate into ELF_WING_MOUNT bone origin (x = ±0.032, y = 1.455, z = -0.088)
    const anchorX = isLeft ? -ELF_WING_MOUNT_X : ELF_WING_MOUNT_X;
    const anchorY = 0.94 + 0.14 + 0.2 + ELF_WING_MOUNT_Y_CHEST;
    const anchorZ = ELF_WING_MOUNT_Z;
    baseGeo.translate(-anchorX, -anchorY, -anchorZ);
    if (!baseGeo.getAttribute('normal')) {
      baseGeo.computeVertexNormals();
    }
    bakeWingSkinAttributes(baseGeo, isLeft);
    baseGeo.computeBoundingBox();
    baseGeo.computeBoundingSphere();
    return baseGeo;
  };

  const finalLeftWingGeo = buildHalfWing(leftWingGeos, true);
  const finalRightWingGeo = buildHalfWing(rightWingGeos, false);

  return {
    bodyParts,
    wings: {
      left: finalLeftWingGeo && leftWingMat ? { geometry: finalLeftWingGeo, material: leftWingMat } : null,
      right: finalRightWingGeo && rightWingMat ? { geometry: finalRightWingGeo, material: rightWingMat } : null,
    },
  };
}

/** Normalizes swordaura.glb so hilt bottom sits at y = 0 and blade tip points straight up (+Y, ~1.85m tall) */
function extractNormalizedSwordAuraParts(sceneRoot: THREE.Object3D | null): CachedSubMesh[] {
  const parts = collectSkillGlbMeshes(sceneRoot);
  if (parts.length === 0) return [];

  // Raw swordaura.glb has sharp tip at -Y and crossguard/hilt at +Y
  const rotMat = new THREE.Matrix4()
    .makeRotationZ(Math.PI)
    .multiply(new THREE.Matrix4().makeRotationY(Math.PI * 0.5));
  const box = new THREE.Box3();
  for (const part of parts) {
    part.geometry.applyMatrix4(rotMat);
    part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) box.union(part.geometry.boundingBox);
  }
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = 1.85 / Math.max(0.1, size.y);
  const normMat = new THREE.Matrix4()
    .makeTranslation(-center.x * scale, -box.min.y * scale, -center.z * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  for (const part of parts) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }
  return parts;
}

let cachedAssets: CachedCharacterAssetSet | null = null;
let loadPromise: Promise<CachedCharacterAssetSet> | null = null;
const readyListeners = new Set<() => void>();

export function areCharacterGlbModelsLoaded(): boolean {
  return cachedAssets !== null;
}

export function onCharacterGlbModelsReady(listener: () => void): () => void {
  if (cachedAssets) {
    listener();
    return () => {};
  }
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export async function preloadCharacterGlbModels(
  onProgress?: (pctFraction: number, label: string) => void,
  onBytes?: (url: string, loaded: number, total: number, meta?: AssetFetchMeta) => void,
): Promise<CachedCharacterAssetSet> {
  const knightUrls = [
    '/models/hero-v2.glb',
    '/models/setlv1-v1.glb',
    '/models/setlv10-v1.glb',
    '/models/setlv20-v1.glb',
    '/models/setlv30-v1.glb',
    '/models/setlv40-v1.glb',
    '/models/setlv50-v1.glb',
    '/models/aura-v1.glb',
    '/models/flyaura-v1.glb',
    '/models/swordaura.glb',
    '/models/bowaura.glb',
    '/models/sword1.glb',
    '/models/sword10.glb',
    '/models/sword20.glb',
    '/models/sword30.glb',
    '/models/sword40.glb',
    '/models/sword50.glb',
  ];
  const elfAndBowUrls = [
    '/models/hero-eff-v1.glb',
    '/models/efflv1-v1.glb',
    '/models/efflv10-v1.glb',
    '/models/efflv20-v1.glb',
    '/models/efflv30-v1.glb',
    '/models/efflv40-v1.glb',
    '/models/efflv50-v1.glb',
    '/models/effaura-v1.glb',
    '/models/effaurafly-v1.glb',
    '/models/effbow-v1.glb',
    '/models/bowkill.glb',
    '/models/bow1.glb',
    '/models/bow10.glb',
    '/models/bow20.glb',
    '/models/bow30.glb',
    '/models/bow40.glb',
    '/models/bow50.glb',
  ];
  const mageAndOrbUrls = [
    '/models/mage-hero-v1.glb',
    '/models/magelv1-v1.glb',
    '/models/magelv10-v1.glb',
    '/models/magelv20-v1.glb',
    '/models/magelv30-v1.glb',
    '/models/magelv40-v1.glb',
    '/models/magelv50-v1.glb',
    '/models/mageaura-v1.glb',
    '/models/mageorb-v1.glb',
    '/models/orblv1.glb',
    '/models/orblv10.glb',
    '/models/orblv20.glb',
    '/models/orblv30.glb',
    '/models/orblv40.glb',
    '/models/orblv50.glb',
  ];
  const allUrls = [...knightUrls, ...elfAndBowUrls, ...mageAndOrbUrls];

  if (cachedAssets) {
    void preloadOptionalOrbAuraModel();
    for (const u of allUrls) {
      const b = getKnownModelBytes(u);
      onBytes?.(u, b, b, { fromCache: true });
    }
    onProgress?.(1, 'โหลดโมเดลตัวละคร ชุดเกราะ และอาวุธทั้งหมดเรียบร้อย');
    return cachedAssets;
  }
  if (loadPromise) return loadPromise;

  void preloadOptionalOrbAuraModel();

  const loader = new GLTFLoader();
  const loadOne = async (url: string) => {
    const buffer = await fetchArrayBufferWithProgress(url, (loaded, total, meta) => {
      onBytes?.(url, loaded, total, meta);
    });
    const gltf = await parseGlbArrayBuffer(loader, buffer);
    return gltf.scene;
  };

  let completed = 0;
  const total = allUrls.length;
  const track = async (url: string, label: string) => {
    const res = await loadOne(url);
    completed += 1;
    onProgress?.(completed / total, label);
    return res;
  };
  const trackOptional = async (url: string, label: string): Promise<THREE.Object3D | null> => {
    try {
      const res = await loadOne(url);
      completed += 1;
      onProgress?.(completed / total, label);
      return res;
    } catch (err) {
      completed += 1;
      const b = getKnownModelBytes(url);
      onBytes?.(url, b, b, { fromCache: true });
      onProgress?.(completed / total, label);
      console.warn(`Optional GLB load skipped (${url}):`, err);
      return null;
    }
  };

  loadPromise = (async () => {
    const knightPromise = Promise.all([
      track('/models/hero-v2.glb', 'โหลดโมเดลฮีโร่เริ่มต้น (hero-v2)...'),
      track('/models/setlv1-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.1...'),
      track('/models/setlv10-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.10...'),
      track('/models/setlv20-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.20...'),
      track('/models/setlv30-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.30...'),
      track('/models/setlv40-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.40...'),
      track('/models/setlv50-v1.glb', 'โหลดโมเดลชุดเกราะ Lv.50...'),
      track('/models/aura-v1.glb', 'โหลดร่างแปลงพลังออร่า...'),
      track('/models/flyaura-v1.glb', 'โหลดปีกออร่าแปลงร่าง...'),
      track('/models/swordaura.glb', 'โหลดดาบแสงออร่าแปลงร่าง...'),
      track('/models/bowaura.glb', 'โหลดธนูแสงออร่าแปลงร่าง...'),
      track('/models/sword1.glb', 'โหลดดาบคู่ Lv.1...'),
      track('/models/sword10.glb', 'โหลดดาบคู่ Lv.10...'),
      track('/models/sword20.glb', 'โหลดดาบคู่ Lv.20...'),
      track('/models/sword30.glb', 'โหลดดาบคู่ Lv.30...'),
      track('/models/sword40.glb', 'โหลดดาบคู่ Lv.40...'),
      track('/models/sword50.glb', 'โหลดดาบคู่ Lv.50...'),
    ]);

    const elfPromise = Promise.all([
      trackOptional('/models/hero-eff-v1.glb', 'โหลดโมเดลเอลฟ์เริ่มต้น...'),
      trackOptional('/models/efflv1-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.1...'),
      trackOptional('/models/efflv10-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.10...'),
      trackOptional('/models/efflv20-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.20...'),
      trackOptional('/models/efflv30-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.30...'),
      trackOptional('/models/efflv40-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.40...'),
      trackOptional('/models/efflv50-v1.glb', 'โหลดชุดเกราะเอลฟ์ Lv.50...'),
      trackOptional('/models/effaura-v1.glb', 'โหลดร่างแปลงเอลฟ์...'),
      trackOptional('/models/effaurafly-v1.glb', 'โหลดปีกเอลฟ์...'),
      trackOptional('/models/effbow-v1.glb', 'โหลดธนูออร่าเอลฟ์...'),
      trackOptional('/models/bowkill.glb', 'โหลดเอฟเฟกต์ลูกศร (bowkill)...'),
      trackOptional('/models/bow1.glb', 'โหลดธนู Lv.1...'),
      trackOptional('/models/bow10.glb', 'โหลดธนู Lv.10...'),
      trackOptional('/models/bow20.glb', 'โหลดธนู Lv.20...'),
      trackOptional('/models/bow30.glb', 'โหลดธนู Lv.30...'),
      trackOptional('/models/bow40.glb', 'โหลดธนู Lv.40...'),
      trackOptional('/models/bow50.glb', 'โหลดธนู Lv.50...'),
    ]);

    const magePromise = Promise.all([
      trackOptional('/models/mage-hero-v1.glb', 'โหลดโมเดลจอมเวทเริ่มต้น...'),
      trackOptional('/models/magelv1-v1.glb', 'โหลดชุดจอมเวท Lv.1...'),
      trackOptional('/models/magelv10-v1.glb', 'โหลดชุดจอมเวท Lv.10...'),
      trackOptional('/models/magelv20-v1.glb', 'โหลดชุดจอมเวท Lv.20...'),
      trackOptional('/models/magelv30-v1.glb', 'โหลดชุดจอมเวท Lv.30...'),
      trackOptional('/models/magelv40-v1.glb', 'โหลดชุดจอมเวท Lv.40...'),
      trackOptional('/models/magelv50-v1.glb', 'โหลดชุดจอมเวท Lv.50...'),
      trackOptional('/models/mageaura-v1.glb', 'โหลดร่างแปลงจอมเวท...'),
      trackOptional('/models/mageorb-v1.glb', 'โหลดลูกแก้วเวทแปลงร่าง...'),
      trackOptional('/models/orblv1.glb', 'โหลดคฑาเวท Lv.1...'),
      trackOptional('/models/orblv10.glb', 'โหลดคฑาเวท Lv.10...'),
      trackOptional('/models/orblv20.glb', 'โหลดคฑาเวท Lv.20...'),
      trackOptional('/models/orblv30.glb', 'โหลดคฑาเวท Lv.30...'),
      trackOptional('/models/orblv40.glb', 'โหลดคฑาเวท Lv.40...'),
      trackOptional('/models/orblv50.glb', 'โหลดคฑาเวท Lv.50...'),
    ]);

    const [
      [
        heroScene,
        lv1Scene,
        lv10Scene,
        lv20Scene,
        lv30Scene,
        lv40Scene,
        lv50Scene,
        auraScene,
        wingScene,
        swordAuraScene,
        bowAuraScene,
        sword1Scene,
        sword10Scene,
        sword20Scene,
        sword30Scene,
        sword40Scene,
        sword50Scene,
      ],
      [
        elfHeroScene,
        effLv1Scene,
        effLv10Scene,
        effLv20Scene,
        effLv30Scene,
        effLv40Scene,
        effLv50Scene,
        effAuraScene,
        effWingScene,
        effBowScene,
        bowKillScene,
        bow1Scene,
        bow10Scene,
        bow20Scene,
        bow30Scene,
        bow40Scene,
        bow50Scene,
      ],
      [
        mageHeroScene,
        mageLv1Scene,
        mageLv10Scene,
        mageLv20Scene,
        mageLv30Scene,
        mageLv40Scene,
        mageLv50Scene,
        mageAuraScene,
        mageOrbScene,
        orb1Scene,
        orb10Scene,
        orb20Scene,
        orb30Scene,
        orb40Scene,
        orb50Scene,
      ],
    ] = await Promise.all([knightPromise, elfPromise, magePromise]);

    const yieldTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    const auraParts = extractSubMeshes(auraScene, 'character', 'aura');
    await yieldTick();
    const wingParts = extractSubMeshes(wingScene, 'wing', 'wing');
    await yieldTick();
    const heroSub = extractSingleBodySubMesh(heroScene, 'hero', 'hero');
    await yieldTick();
    const lv1Sub = extractSingleBodySubMesh(lv1Scene, 'lv1', 'armor_tpose');
    await yieldTick();
    const lv10Sub = extractSingleBodySubMesh(lv10Scene, 'lv10', 'armor_tpose');
    await yieldTick();
    const lv20Sub = extractSingleBodySubMesh(lv20Scene, 'lv20', 'armor_tpose');
    await yieldTick();
    const lv30Sub = extractSingleBodySubMesh(lv30Scene, 'lv30', 'armor_tpose');
    await yieldTick();
    const lv40Sub = extractSingleBodySubMesh(lv40Scene, 'lv40', 'armor_tpose');
    await yieldTick();
    const lv50Sub = extractSingleBodySubMesh(lv50Scene, 'lv50', 'armor_tpose');
    await yieldTick();

    const elfHeroParts = elfHeroScene ? extractElfBodySubMeshes(elfHeroScene, 'hero') : [];
    const effLv1Parts = effLv1Scene ? extractElfBodySubMeshes(effLv1Scene, 'lv1') : [];
    const effLv10Parts = effLv10Scene ? extractElfBodySubMeshes(effLv10Scene, 'lv10') : [];
    const effLv20Parts = effLv20Scene ? extractElfBodySubMeshes(effLv20Scene, 'lv20') : [];
    const effLv30Parts = effLv30Scene ? extractElfBodySubMeshes(effLv30Scene, 'lv30') : [];
    const effLv40Parts = effLv40Scene ? extractElfBodySubMeshes(effLv40Scene, 'lv40') : [];
    const effLv50Parts = effLv50Scene ? extractElfBodySubMeshes(effLv50Scene, 'lv50') : [];
    const effAuraParts = effAuraScene ? extractElfBodySubMeshes(effAuraScene, 'aura') : [];
    const effWingParts = effWingScene ? extractElfWingParts(effWingScene) : { left: null, right: null };

    const mageHeroParts = mageHeroScene ? extractElfBodySubMeshes(mageHeroScene, 'hero', true) : [];
    const mageLv1Parts = mageLv1Scene ? extractElfBodySubMeshes(mageLv1Scene, 'lv1', true) : [];
    const mageLv10Parts = mageLv10Scene ? extractElfBodySubMeshes(mageLv10Scene, 'lv10', true) : [];
    const mageLv20Parts = mageLv20Scene ? extractElfBodySubMeshes(mageLv20Scene, 'lv20', true) : [];
    const mageLv30Parts = mageLv30Scene ? extractElfBodySubMeshes(mageLv30Scene, 'lv30', true) : [];
    const mageLv40Parts = mageLv40Scene ? extractElfBodySubMeshes(mageLv40Scene, 'lv40', true) : [];
    const mageLv50Parts = mageLv50Scene ? extractElfBodySubMeshes(mageLv50Scene, 'lv50', true) : [];
    const mageAuraExtracted = mageAuraScene
      ? extractMageAuraAndWingParts(mageAuraScene)
      : { bodyParts: [], wings: { left: null, right: null } };

    cachedAssets = {
      hero: heroSub,
      sets: {
        lv1: lv1Sub,
        lv10: lv10Sub,
        lv20: lv20Sub,
        lv30: lv30Sub,
        lv40: lv40Sub,
        lv50: lv50Sub,
      },
      auraBody: auraParts.body ?? Object.values(auraParts)[0] ?? null,
      wings: {
        left: wingParts.leftWing ?? null,
        right: wingParts.rightWing ?? null,
      },
      swordAura: extractWeaponSubMesh(swordAuraScene),
      bowAura: extractWeaponSubMesh(bowAuraScene),
      equippedSwords: {
        lv1: extractEquippedSwordParts(sword1Scene),
        lv10: extractEquippedSwordParts(sword10Scene),
        lv20: extractEquippedSwordParts(sword20Scene),
        lv30: extractEquippedSwordParts(sword30Scene),
        lv40: extractEquippedSwordParts(sword40Scene),
        lv50: extractEquippedSwordParts(sword50Scene, 'lv50'),
      },
      elfHeroParts,
      elfSets: {
        lv1: effLv1Parts,
        lv10: effLv10Parts,
        lv20: effLv20Parts,
        lv30: effLv30Parts,
        lv40: effLv40Parts,
        lv50: effLv50Parts,
      },
      effAuraParts,
      elfWings: effWingParts,
      elfBowAuraParts: effBowScene ? extractEquippedCrossbowParts(effBowScene, 1.45) : [],
      equippedBows: {
        lv1: bow1Scene ? extractEquippedBowParts(bow1Scene) : [],
        lv10: bow10Scene ? extractEquippedBowParts(bow10Scene) : [],
        lv20: bow20Scene ? extractEquippedBowParts(bow20Scene) : [],
        lv30: bow30Scene ? extractEquippedBowParts(bow30Scene) : [],
        lv40: bow40Scene ? extractEquippedBowParts(bow40Scene) : [],
        lv50: bow50Scene ? extractEquippedBowParts(bow50Scene) : [],
      },
      mageHeroParts,
      mageSets: {
        lv1: mageLv1Parts,
        lv10: mageLv10Parts,
        lv20: mageLv20Parts,
        lv30: mageLv30Parts,
        lv40: mageLv40Parts,
        lv50: mageLv50Parts,
      },
      mageAuraParts: mageAuraExtracted.bodyParts,
      mageWings: mageAuraExtracted.wings,
      mageOrbAuraParts: mageOrbScene ? extractEquippedOrbParts(mageOrbScene, 0.28) : [],
      equippedOrbs: {
        lv1: orb1Scene ? extractEquippedStaffParts(orb1Scene, 1.58) : [],
        lv10: orb10Scene ? extractEquippedStaffParts(orb10Scene, 1.62) : [],
        lv20: orb20Scene ? extractEquippedStaffParts(orb20Scene, 1.65) : [],
        lv30: orb30Scene ? extractEquippedStaffParts(orb30Scene, 1.68) : [],
        lv40: orb40Scene ? extractEquippedStaffParts(orb40Scene, 1.70) : [],
        lv50: orb50Scene ? extractEquippedStaffParts(orb50Scene, 1.72) : [],
      },
      bowKillSkillParts: extractNormalizedBowKillParts(bowKillScene),
      swordAuraSkillParts: extractNormalizedSwordAuraParts(swordAuraScene),
    };

    for (const cb of [...readyListeners]) {
      readyListeners.delete(cb);
      cb();
    }
    return cachedAssets;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
}

export function createEquippedSwordGlbInstance(tier: ArmorSetTier): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  const parts = cachedAssets?.equippedSwords[tier];
  if (!parts || parts.length === 0) return null;

  const root = new THREE.Group();
  root.name = `EquippedSwordGlb_${tier}`;
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const mat = part.material.clone();
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    root.add(mesh);
  }

  return {
    root,
    dispose: () => {
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}

export function createEquippedOrbGlbInstance(tier: ArmorSetTier): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  const parts = cachedAssets?.equippedOrbs[tier];
  if (!parts || parts.length === 0) return null;

  const root = new THREE.Group();
  root.name = `EquippedOrbGlb_${tier}`;
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const mat = part.material.clone();
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    root.add(mesh);
  }

  return {
    root,
    dispose: () => {
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}

export function createMageSeraphOrbGlbInstance(): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  const parts = cachedAssets?.mageOrbAuraParts;
  if (!parts || parts.length === 0) return null;
  const root = new THREE.Group();
  root.name = 'MageSeraphOrbGlb';
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const mat = part.material.clone();
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    root.add(mesh);
  }

  return {
    root,
    dispose: () => {
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}

export function createEquippedBowGlbInstance(tier: ArmorSetTier): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  const parts = cachedAssets?.equippedBows[tier];
  if (!parts || parts.length === 0) return null;

  const root = new THREE.Group();
  root.name = `EquippedBowGlb_${tier}`;
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const mat = part.material.clone();
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    root.add(mesh);
  }

  return {
    root,
    dispose: () => {
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}

export function createElfBowAuraGlbInstance(): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  const parts = cachedAssets?.elfBowAuraParts;
  if (!parts || parts.length === 0) return null;
  const root = new THREE.Group();
  root.name = 'ElfBowAuraGlb';
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const mat = part.material.clone();
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    root.add(mesh);
  }

  return {
    root,
    dispose: () => {
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}

export function createSwordAuraGlbInstance(): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  if (!cachedAssets?.swordAura) return null;
  const { geometry, material } = cachedAssets.swordAura;
  const mat = material.clone();
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.rotation.set(0, Math.PI * 0.5, Math.PI);
  mesh.scale.setScalar(0.68);
  mesh.position.set(0, 0.431, 0);

  const root = new THREE.Group();
  root.name = 'SeraphSwordAuraGlb';
  root.add(mesh);
  return {
    root,
    dispose: () => {
      mat.dispose();
      root.removeFromParent();
    },
  };
}

export function createBowAuraGlbInstance(): {
  root: THREE.Group;
  dispose: () => void;
} | null {
  if (!cachedAssets?.bowAura) return null;
  const { geometry, material } = cachedAssets.bowAura;
  const mat = material.clone();
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.rotation.z = 0.4242;

  const root = new THREE.Group();
  root.name = 'SeraphBowAuraGlb';
  root.rotation.y = Math.PI * 0.5;
  root.scale.setScalar(0.65);
  root.position.set(0, 0, -0.178);
  root.add(mesh);
  return {
    root,
    dispose: () => {
      mat.dispose();
      root.removeFromParent();
    },
  };
}

export const ORBAURA_MODEL_URL =
  'https://raw.githubusercontent.com/RealMhero/atk-th-s1/main/public/models/orbaura.glb';

const ORBAURA_CACHE_NAME = 'aetherknight-vfx-v1';
let cachedOrbAuraSkillParts: CachedSubMesh[] | null = null;
let orbAuraSkillLoadPromise: Promise<CachedSubMesh[]> | null = null;

function extractNormalizedOrbAuraParts(sceneRoot: THREE.Object3D): CachedSubMesh[] {
  sceneRoot.updateMatrixWorld(true);
  const rawMeshes: Array<{ geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }> = [];
  const totalBox = new THREE.Box3();

  sceneRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const srcMat = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;

    const mat = new THREE.MeshStandardMaterial({
      map: srcMat?.map ?? null,
      normalMap: srcMat?.normalMap ?? null,
      roughnessMap: srcMat?.roughnessMap ?? null,
      metalnessMap: srcMat?.metalnessMap ?? null,
      emissiveMap: srcMat?.emissiveMap ?? null,
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xc084fc),
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0xa855f7),
      emissiveIntensity: Math.max(0.75, Math.min(1.25, srcMat?.emissiveIntensity ?? 0.95)),
      metalness: Math.min(0.45, srcMat?.metalness ?? 0.25),
      roughness: Math.max(0.18, Math.min(0.55, srcMat?.roughness ?? 0.28)),
      envMapIntensity: 1.05,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = 8;
      mat.map.needsUpdate = true;
    }
    if (mat.emissiveMap) {
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap.needsUpdate = true;
    }

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
      totalBox.union(geo.boundingBox);
    }
    rawMeshes.push({ geometry: geo, material: mat });
  });

  if (rawMeshes.length === 0 || totalBox.isEmpty()) return [];

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  totalBox.getSize(size);
  totalBox.getCenter(center);
  const maxDim = Math.max(0.05, size.x, size.y, size.z);
  const scale = 1.0 / maxDim;
  const normMat = new THREE.Matrix4()
    .makeTranslation(-center.x * scale, -center.y * scale, -center.z * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  for (const part of rawMeshes) {
    part.geometry.applyMatrix4(normMat);
    if (!part.geometry.getAttribute('normal')) {
      part.geometry.computeVertexNormals();
    }
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
  }
  return rawMeshes;
}

function buildOrbAuraFallbackParts(): CachedSubMesh[] {
  const fallback = cachedAssets?.mageOrbAuraParts;
  if (!fallback || fallback.length === 0) return [];
  const totalBox = new THREE.Box3();
  const cloned = fallback.map((part) => {
    const geo = part.geometry.clone();
    geo.computeBoundingBox();
    if (geo.boundingBox && !geo.boundingBox.isEmpty()) totalBox.union(geo.boundingBox);
    const mat = part.material.clone();
    mat.transparent = true;
    mat.opacity = 0.88;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    return { geometry: geo, material: mat };
  });
  if (!totalBox.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    totalBox.getSize(size);
    totalBox.getCenter(center);
    const scale = 1.0 / Math.max(0.05, size.x, size.y, size.z);
    const normMat = new THREE.Matrix4()
      .makeTranslation(-center.x * scale, -center.y * scale, -center.z * scale)
      .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
    for (const part of cloned) {
      part.geometry.applyMatrix4(normMat);
      part.geometry.computeBoundingBox();
      part.geometry.computeBoundingSphere();
    }
  }
  return cloned;
}

async function fetchOrbAuraBufferCached(): Promise<ArrayBuffer | null> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(ORBAURA_CACHE_NAME);
      const cachedRes = await cache.match(ORBAURA_MODEL_URL);
      if (cachedRes && cachedRes.ok) {
        return await cachedRes.arrayBuffer();
      }
      const netRes = await fetch(ORBAURA_MODEL_URL, { mode: 'cors' });
      if (netRes.ok) {
        await cache.put(ORBAURA_MODEL_URL, netRes.clone()).catch(() => undefined);
        return await netRes.arrayBuffer();
      }
      return null;
    } catch {
      // Fallback to direct fetch below if CacheStorage unavailable
    }
  }
  try {
    const res = await fetch(ORBAURA_MODEL_URL, { mode: 'cors' });
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

export async function preloadOptionalOrbAuraModel(): Promise<readonly CachedSubMesh[]> {
  if (cachedOrbAuraSkillParts && cachedOrbAuraSkillParts.length > 0) {
    return cachedOrbAuraSkillParts;
  }
  if (orbAuraSkillLoadPromise) {
    return orbAuraSkillLoadPromise;
  }

  orbAuraSkillLoadPromise = (async () => {
    try {
      const buffer = await fetchOrbAuraBufferCached();
      if (buffer) {
        const loader = new GLTFLoader();
        const gltf = await parseGlbArrayBuffer(loader, buffer);
        const extracted = extractNormalizedOrbAuraParts(gltf.scene);
        if (extracted.length > 0) {
          cachedOrbAuraSkillParts = extracted;
          return extracted;
        }
      }
    } catch {
      // Optional asset: fall through silently to cached mage orb parts
    }
    return cachedOrbAuraSkillParts ?? [];
  })();

  return orbAuraSkillLoadPromise;
}

export function getOrbAuraSkillParts(): readonly CachedSubMesh[] {
  if (cachedOrbAuraSkillParts && cachedOrbAuraSkillParts.length > 0) {
    return cachedOrbAuraSkillParts;
  }
  if (cachedAssets?.mageOrbAuraParts && cachedAssets.mageOrbAuraParts.length > 0) {
    cachedOrbAuraSkillParts = buildOrbAuraFallbackParts();
    return cachedOrbAuraSkillParts;
  }
  return [];
}

export function hasOrbAuraSkillParts(): boolean {
  return getOrbAuraSkillParts().length > 0;
}

export function createOrbAuraVfxInstance(
  colorHex = 0xc084fc,
  emissiveIntensity = 0.95,
  opacity = 0.88,
): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } | null {
  const parts = getOrbAuraSkillParts();
  if (parts.length === 0) {
    void preloadOptionalOrbAuraModel();
    return null;
  }
  const group = new THREE.Group();
  const mats: THREE.MeshStandardMaterial[] = [];
  for (const part of parts) {
    const mat = part.material.clone();
    mat.transparent = true;
    mat.opacity = opacity;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.emissive.setHex(colorHex);
    mat.emissiveIntensity = emissiveIntensity;
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, mats };
}

export function getBowKillSkillParts(): readonly CachedSubMesh[] {
  return cachedAssets?.bowKillSkillParts ?? [];
}

export function getSwordAuraSkillParts(): readonly CachedSubMesh[] {
  return cachedAssets?.swordAuraSkillParts ?? [];
}

export function createSkillGlbGroup(
  parts: readonly CachedSubMesh[],
  emissiveHex = 0x38bdf8,
  emissiveIntensity = 1.25,
): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  const mats: THREE.MeshStandardMaterial[] = [];
  for (const part of parts) {
    const mat = part.material.clone();
    mat.transparent = true;
    mat.opacity = 1.0;
    mat.emissive.setHex(emissiveHex);
    mat.emissiveIntensity = emissiveIntensity;
    mats.push(mat);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, mats };
}

function getActiveBodyArmorTier(
  armorEquipped: boolean,
  equippedGear: EquippedGearMap,
): ArmorSetTier | null {
  if (!armorEquipped) return null;
  let bestTier: ArmorSetTier | null = null;
  let bestRank = 0;
  // Prioritize main chest armor tier first if worn, otherwise highest equipped body armor slot
  if (equippedGear.armor !== 'none') {
    return equippedGear.armor;
  }
  for (const slot of ARMOR_BODY_SLOTS) {
    const t = equippedGear[slot];
    if (t !== 'none' && ARMOR_SET_TIER_RANK[t] > bestRank) {
      bestRank = ARMOR_SET_TIER_RANK[t];
      bestTier = t;
    }
  }
  return bestTier;
}

export interface GlbCharacterVisualsHandle {
  skinnedGroup: THREE.Group;
  syncFromRig: (rig: CharacterRig, showWings: boolean, characterClass?: CharacterClass) => void;
  applyVisibility: (
    armorEquipped: boolean,
    equippedGear: EquippedGearMap,
    transformed: boolean,
    characterClass?: CharacterClass,
  ) => void;
  dispose: () => void;
}

export function createGlbCharacterVisuals(
  characterRoot: THREE.Group,
  rig: CharacterRig,
  featherWindUniforms: { uTime: { value: number }; uWingFlow: { value: number } },
): GlbCharacterVisualsHandle | null {
  if (!cachedAssets) return null;

  const skinnedGroup = new THREE.Group();
  skinnedGroup.name = 'GlbSkinnedCharacterRoot';
  characterRoot.add(skinnedGroup);

  const bones: THREE.Bone[] = Array.from({ length: 26 }, () => new THREE.Bone());
  const rigNodes: THREE.Object3D[] = [
    rig.pelvis,
    rig.waist,
    rig.chest,
    rig.neck,
    rig.head,
    rig.leftShoulder,
    rig.leftElbow,
    rig.leftWrist,
    rig.rightShoulder,
    rig.rightElbow,
    rig.rightWrist,
    rig.leftHip,
    rig.leftKnee,
    rig.leftAnkle,
    rig.rightHip,
    rig.rightKnee,
    rig.rightAnkle,
    rig.leftWingRoot,
    rig.leftWingMid,
    rig.leftWingTip,
    rig.rightWingRoot,
    rig.rightWingMid,
    rig.rightWingTip,
    rig.capeUpper,
    rig.capeMid,
    rig.capeLower,
  ];

  bones[BONE_PELVIS].position.set(0, 0.94, 0);
  bones[BONE_WAIST].position.set(0, 0.14, 0);
  bones[BONE_CHEST].position.set(0, 0.2, 0);
  bones[BONE_NECK].position.set(0, 0.305, 0.005);
  bones[BONE_HEAD].position.set(0, 0.092, 0.01);

  bones[BONE_L_SHOULDER].position.set(-0.240, 0.180, -0.010);
  bones[BONE_L_ELBOW].position.set(0, -0.265, 0);
  bones[BONE_L_WRIST].position.set(0, -0.350, 0.025);

  bones[BONE_R_SHOULDER].position.set(0.240, 0.180, -0.010);
  bones[BONE_R_ELBOW].position.set(0, -0.265, 0);
  bones[BONE_R_WRIST].position.set(0, -0.350, 0.025);

  bones[BONE_L_HIP].position.set(-0.104, -0.02, 0);
  bones[BONE_L_KNEE].position.set(0, -0.46, 0);
  bones[BONE_L_ANKLE].position.set(0, -0.40, 0);

  bones[BONE_R_HIP].position.set(0.104, -0.02, 0);
  bones[BONE_R_KNEE].position.set(0, -0.46, 0);
  bones[BONE_R_ANKLE].position.set(0, -0.40, 0);

  bones[BONE_L_WING_ROOT].position.set(-WING_MOUNT_X, WING_MOUNT_Y_CHEST, WING_MOUNT_Z);
  bones[BONE_L_WING_MID].position.set(-WING_MID_DX, WING_MID_DY, WING_MID_DZ);
  bones[BONE_L_WING_TIP].position.set(-WING_TIP_DX, WING_TIP_DY, 0);

  bones[BONE_R_WING_ROOT].position.set(WING_MOUNT_X, WING_MOUNT_Y_CHEST, WING_MOUNT_Z);
  bones[BONE_R_WING_MID].position.set(WING_MID_DX, WING_MID_DY, WING_MID_DZ);
  bones[BONE_R_WING_TIP].position.set(WING_TIP_DX, WING_TIP_DY, 0);

  bones[BONE_CAPE_UPPER].position.set(0, 0.272, -0.184);
  bones[BONE_CAPE_MID].position.set(0, -0.34, -0.01);
  bones[BONE_CAPE_LOWER].position.set(0, -0.36, 0);

  skinnedGroup.add(bones[BONE_PELVIS]);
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

  bones[BONE_CHEST].add(bones[BONE_L_WING_ROOT]);
  bones[BONE_L_WING_ROOT].add(bones[BONE_L_WING_MID]);
  bones[BONE_L_WING_MID].add(bones[BONE_L_WING_TIP]);

  bones[BONE_CHEST].add(bones[BONE_R_WING_ROOT]);
  bones[BONE_R_WING_ROOT].add(bones[BONE_R_WING_MID]);
  bones[BONE_R_WING_MID].add(bones[BONE_R_WING_TIP]);

  bones[BONE_CHEST].add(bones[BONE_CAPE_UPPER]);
  bones[BONE_CAPE_UPPER].add(bones[BONE_CAPE_MID]);
  bones[BONE_CAPE_MID].add(bones[BONE_CAPE_LOWER]);

  skinnedGroup.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  const perInstanceMaterials: THREE.Material[] = [];
  const identityBind = new THREE.Matrix4();

  const makeSkinnedSlot = (
    sub: CachedSubMesh | null,
    matOverride?: THREE.MeshStandardMaterial,
    bindMatrix: THREE.Matrix4 = identityBind,
    receiveShadow = true,
  ): THREE.SkinnedMesh | null => {
    if (!sub) return null;
    const mat = matOverride ?? sub.material;
    const sm = new THREE.SkinnedMesh(sub.geometry, mat);
    sm.castShadow = true;
    sm.receiveShadow = receiveShadow;
    sm.frustumCulled = false;
    sm.visible = false;
    sm.bind(skeleton, bindMatrix);
    skinnedGroup.add(sm);
    return sm;
  };

  const makeSkinnedSlotGroup = (
    parts: CachedSubMesh[],
    cloneNeutralMat = false,
  ): THREE.SkinnedMesh[] => {
    const out: THREE.SkinnedMesh[] = [];
    for (const part of parts) {
      let matOverride: THREE.MeshStandardMaterial | undefined;
      if (cloneNeutralMat) {
        matOverride = part.material.clone();
        matOverride.color.setHex(0xffffff);
        matOverride.emissive.setHex(0x000000);
        matOverride.emissiveIntensity = 0;
        perInstanceMaterials.push(matOverride);
      }
      const sm = makeSkinnedSlot(part, matOverride);
      if (sm) out.push(sm);
    }
    return out;
  };

  const heroMesh = makeSkinnedSlot(cachedAssets.hero);
  const setMeshes: Record<ArmorSetTier, THREE.SkinnedMesh | null> = {
    lv1: makeSkinnedSlot(cachedAssets.sets.lv1),
    lv10: makeSkinnedSlot(cachedAssets.sets.lv10),
    lv20: makeSkinnedSlot(cachedAssets.sets.lv20),
    lv30: makeSkinnedSlot(cachedAssets.sets.lv30),
    lv40: makeSkinnedSlot(cachedAssets.sets.lv40),
    lv50: makeSkinnedSlot(cachedAssets.sets.lv50),
  };

  const elfHeroMeshes = makeSkinnedSlotGroup(cachedAssets.elfHeroParts);
  const elfSetMeshes: Record<ArmorSetTier, THREE.SkinnedMesh[]> = {
    lv1: makeSkinnedSlotGroup(cachedAssets.elfSets.lv1),
    lv10: makeSkinnedSlotGroup(cachedAssets.elfSets.lv10),
    lv20: makeSkinnedSlotGroup(cachedAssets.elfSets.lv20),
    lv30: makeSkinnedSlotGroup(cachedAssets.elfSets.lv30),
    lv40: makeSkinnedSlotGroup(cachedAssets.elfSets.lv40),
    lv50: makeSkinnedSlotGroup(cachedAssets.elfSets.lv50),
  };

  let auraMat: THREE.MeshStandardMaterial | undefined;
  if (cachedAssets.auraBody) {
    auraMat = cachedAssets.auraBody.material.clone();
    auraMat.color.setHex(0xffffff);
    auraMat.emissive.setHex(0x000000);
    auraMat.emissiveIntensity = 0;
    perInstanceMaterials.push(auraMat);
  }
  const auraMesh = makeSkinnedSlot(cachedAssets.auraBody, auraMat);

  const elfAuraMeshes = makeSkinnedSlotGroup(cachedAssets.effAuraParts, true);

  const mageHeroMeshes = makeSkinnedSlotGroup(cachedAssets.mageHeroParts);
  const mageSetMeshes: Record<ArmorSetTier, THREE.SkinnedMesh[]> = {
    lv1: makeSkinnedSlotGroup(cachedAssets.mageSets.lv1),
    lv10: makeSkinnedSlotGroup(cachedAssets.mageSets.lv10),
    lv20: makeSkinnedSlotGroup(cachedAssets.mageSets.lv20),
    lv30: makeSkinnedSlotGroup(cachedAssets.mageSets.lv30),
    lv40: makeSkinnedSlotGroup(cachedAssets.mageSets.lv40),
    lv50: makeSkinnedSlotGroup(cachedAssets.mageSets.lv50),
  };
  const mageAuraMeshes = makeSkinnedSlotGroup(cachedAssets.mageAuraParts, true);

  const makeWingMaterial = (sub: CachedSubMesh): THREE.MeshStandardMaterial => {
    const m = sub.material.clone();
    m.color.setHex(0xffffff);
    m.emissive.setHex(0x000000);
    m.emissiveIntensity = 0;
    m.customProgramCacheKey = () => 'flyaura-wing-wind-v2';
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = featherWindUniforms.uTime;
      shader.uniforms.uWingFlow = featherWindUniforms.uWingFlow;
      shader.vertexShader =
        `uniform float uTime;\nuniform float uWingFlow;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float wSpan = smoothstep(0.26, 1.02, abs(position.x));
           float wVert = 0.55 + 0.45 * smoothstep(0.12, 0.82, abs(position.y));
           float wPhase = uTime * 3.8 + position.x * 4.4 + position.y * 3.5;
           transformed.z += sin(wPhase) * 0.018 * wSpan * wVert * uWingFlow;`,
        );
    };
    perInstanceMaterials.push(m);
    return m;
  };

  const wingWorldY = 0.94 + 0.14 + 0.2 + WING_MOUNT_Y_CHEST;
  const leftWingBindMatrix = new THREE.Matrix4().makeTranslation(-WING_MOUNT_X, wingWorldY, WING_MOUNT_Z);
  const rightWingBindMatrix = new THREE.Matrix4().makeTranslation(WING_MOUNT_X, wingWorldY, WING_MOUNT_Z);

  const leftWingMesh = cachedAssets.wings.left
    ? makeSkinnedSlot(
        cachedAssets.wings.left,
        makeWingMaterial(cachedAssets.wings.left),
        leftWingBindMatrix,
        false,
      )
    : null;
  const rightWingMesh = cachedAssets.wings.right
    ? makeSkinnedSlot(
        cachedAssets.wings.right,
        makeWingMaterial(cachedAssets.wings.right),
        rightWingBindMatrix,
        false,
      )
    : null;

  const elfWingWorldY = 0.94 + 0.14 + 0.2 + ELF_WING_MOUNT_Y_CHEST;
  const elfLeftWingBindMatrix = new THREE.Matrix4().makeTranslation(
    -ELF_WING_MOUNT_X,
    elfWingWorldY,
    ELF_WING_MOUNT_Z,
  );
  const elfRightWingBindMatrix = new THREE.Matrix4().makeTranslation(
    ELF_WING_MOUNT_X,
    elfWingWorldY,
    ELF_WING_MOUNT_Z,
  );

  const elfLeftWingMesh = cachedAssets.elfWings.left
    ? makeSkinnedSlot(
        cachedAssets.elfWings.left,
        makeWingMaterial(cachedAssets.elfWings.left),
        elfLeftWingBindMatrix,
        false,
      )
    : null;
  const elfRightWingMesh = cachedAssets.elfWings.right
    ? makeSkinnedSlot(
        cachedAssets.elfWings.right,
        makeWingMaterial(cachedAssets.elfWings.right),
        elfRightWingBindMatrix,
        false,
      )
    : null;

  const mageLeftWingMesh = cachedAssets.mageWings.left
    ? makeSkinnedSlot(
        cachedAssets.mageWings.left,
        makeWingMaterial(cachedAssets.mageWings.left),
        elfLeftWingBindMatrix,
        false,
      )
    : null;
  const mageRightWingMesh = cachedAssets.mageWings.right
    ? makeSkinnedSlot(
        cachedAssets.mageWings.right,
        makeWingMaterial(cachedAssets.mageWings.right),
        elfRightWingBindMatrix,
        false,
      )
    : null;

  const identityQuat = new THREE.Quaternion();
  const capeCounterQuat = new THREE.Quaternion();
  const capeAxisX = new THREE.Vector3(1, 0, 0);
  const syncFromRig = (
    activeRig: CharacterRig,
    showWings: boolean,
    characterClass: CharacterClass = 'knight',
  ) => {
    bones[BONE_PELVIS].position.set(
      THREE.MathUtils.clamp(activeRig.pelvis.position.x, -0.18, 0.18),
      THREE.MathUtils.clamp(activeRig.pelvis.position.y, 0.42, 1.56),
      THREE.MathUtils.clamp(activeRig.pelvis.position.z, -0.18, 0.18),
    );
    for (let i = 0; i < 23; i++) {
      bones[i].quaternion.copy(rigNodes[i].quaternion);
      bones[i].scale.set(1, 1, 1);
    }
    const torsoForwardPitch = Math.max(0, activeRig.waist.rotation.x + activeRig.chest.rotation.x);
    bones[BONE_CAPE_UPPER].quaternion.slerpQuaternions(identityQuat, activeRig.capeUpper.quaternion, 0.34);
    if (torsoForwardPitch > 0.005) {
      capeCounterQuat.setFromAxisAngle(capeAxisX, -torsoForwardPitch * 0.72);
      bones[BONE_CAPE_UPPER].quaternion.multiply(capeCounterQuat);
    }
    bones[BONE_CAPE_MID].quaternion.slerpQuaternions(identityQuat, activeRig.capeMid.quaternion, 0.3);
    bones[BONE_CAPE_LOWER].quaternion.slerpQuaternions(identityQuat, activeRig.capeLower.quaternion, 0.24);
    bones[BONE_CAPE_UPPER].scale.set(1, 1, 1);
    bones[BONE_CAPE_MID].scale.set(1, 1, 1);
    bones[BONE_CAPE_LOWER].scale.set(1, 1, 1);

    const lwScale = THREE.MathUtils.clamp(activeRig.leftWingRoot.scale.x, 0.18, 1.05);
    const rwScale = THREE.MathUtils.clamp(activeRig.rightWingRoot.scale.x, 0.18, 1.05);
    bones[BONE_L_WING_ROOT].scale.setScalar(lwScale);
    bones[BONE_R_WING_ROOT].scale.setScalar(rwScale);

    const useElfWings =
      characterClass === 'elf' && Boolean(elfLeftWingMesh || elfRightWingMesh);
    const useMageWings =
      characterClass === 'mage' && Boolean(mageLeftWingMesh || mageRightWingMesh);
    if (leftWingMesh) leftWingMesh.visible = showWings && !useElfWings && !useMageWings && characterClass !== 'mage';
    if (rightWingMesh) rightWingMesh.visible = showWings && !useElfWings && !useMageWings && characterClass !== 'mage';
    if (elfLeftWingMesh) elfLeftWingMesh.visible = showWings && useElfWings;
    if (elfRightWingMesh) elfRightWingMesh.visible = showWings && useElfWings;
    if (mageLeftWingMesh) mageLeftWingMesh.visible = showWings && useMageWings;
    if (mageRightWingMesh) mageRightWingMesh.visible = showWings && useMageWings;

    skinnedGroup.updateMatrixWorld(true);
  };

  const applyVisibility = (
    armorEquipped: boolean,
    equippedGear: EquippedGearMap,
    transformed: boolean,
    characterClass: CharacterClass = 'knight',
  ) => {
    const isElf = characterClass === 'elf';
    const isMage = characterClass === 'mage';
    const useElfAura = isElf && elfAuraMeshes.length > 0;
    const useMageAura = isMage && mageAuraMeshes.length > 0;
    const useElfWings = isElf && Boolean(elfLeftWingMesh || elfRightWingMesh);
    const useMageWings = isMage && Boolean(mageLeftWingMesh || mageRightWingMesh);

    if (auraMesh) auraMesh.visible = transformed && !useElfAura && !useMageAura;
    for (const m of elfAuraMeshes) {
      m.visible = transformed && useElfAura;
    }
    for (const m of mageAuraMeshes) {
      m.visible = transformed && useMageAura;
    }
    if (leftWingMesh) leftWingMesh.visible = transformed && !useElfWings && !useMageWings && !isMage;
    if (rightWingMesh) rightWingMesh.visible = transformed && !useElfWings && !useMageWings && !isMage;
    if (elfLeftWingMesh) elfLeftWingMesh.visible = transformed && useElfWings;
    if (elfRightWingMesh) elfRightWingMesh.visible = transformed && useElfWings;
    if (mageLeftWingMesh) mageLeftWingMesh.visible = transformed && useMageWings;
    if (mageRightWingMesh) mageRightWingMesh.visible = transformed && useMageWings;

    const activeTier = transformed ? null : getActiveBodyArmorTier(armorEquipped, equippedGear);

    if (isMage) {
      for (const m of elfHeroMeshes) m.visible = false;
      for (const tier of ARMOR_SET_ORDER) {
        for (const em of elfSetMeshes[tier]) em.visible = false;
      }
      const hasMageTier = activeTier !== null && mageSetMeshes[activeTier].length > 0;
      const showMageBase = !transformed && !hasMageTier && mageHeroMeshes.length > 0;
      for (const m of mageHeroMeshes) {
        m.visible = showMageBase;
      }
      if (heroMesh) heroMesh.visible = !transformed && activeTier === null && mageHeroMeshes.length === 0;
      for (const tier of ARMOR_SET_ORDER) {
        const mmList = mageSetMeshes[tier];
        const km = setMeshes[tier];
        const showTier = !transformed && activeTier === tier;
        for (const mm of mmList) {
          mm.visible = showTier;
        }
        if (km) km.visible = showTier && mmList.length === 0;
      }
    } else if (isElf) {
      for (const m of mageHeroMeshes) m.visible = false;
      for (const tier of ARMOR_SET_ORDER) {
        for (const mm of mageSetMeshes[tier]) mm.visible = false;
      }
      const hasElfTier = activeTier !== null && elfSetMeshes[activeTier].length > 0;
      const showElfBase = !transformed && !hasElfTier && elfHeroMeshes.length > 0;
      for (const m of elfHeroMeshes) {
        m.visible = showElfBase;
      }
      if (heroMesh) heroMesh.visible = !transformed && activeTier === null && elfHeroMeshes.length === 0;
      for (const tier of ARMOR_SET_ORDER) {
        const emList = elfSetMeshes[tier];
        const km = setMeshes[tier];
        const showTier = !transformed && activeTier === tier;
        for (const em of emList) {
          em.visible = showTier;
        }
        if (km) km.visible = showTier && emList.length === 0;
      }
    } else {
      for (const m of elfHeroMeshes) m.visible = false;
      for (const m of mageHeroMeshes) m.visible = false;
      for (const tier of ARMOR_SET_ORDER) {
        for (const em of elfSetMeshes[tier]) em.visible = false;
        for (const mm of mageSetMeshes[tier]) mm.visible = false;
      }
      if (heroMesh) {
        heroMesh.visible = !transformed && activeTier === null;
      }
      for (const tier of ARMOR_SET_ORDER) {
        const m = setMeshes[tier];
        if (m) m.visible = !transformed && activeTier === tier;
      }
    }
  };

  const dispose = () => {
    skeleton.dispose();
    for (const m of perInstanceMaterials) m.dispose();
    if (skinnedGroup.parent) skinnedGroup.parent.remove(skinnedGroup);
  };

  return {
    skinnedGroup,
    syncFromRig,
    applyVisibility,
    dispose,
  };
}
