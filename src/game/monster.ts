import * as THREE from 'three';
import type { NetworkMonsterState } from '../shared/multiplayer';
import {
  type InstantiatedMonsterModel,
  instantiateMonsterFallbackModel,
  instantiateMonsterGlbModel,
  isMonsterGlbFailed,
  type MonsterAnimUniforms,
  onMonsterGlbFailed,
  onMonsterGlbReady,
  preloadMonsterGlbFile,
} from './monsterGlbModels';
import { createBannerNameplateTexture } from './nameplateRenderer';
import { PHARAOH_BOSS_CONFIG } from './pharaohSpawnConfig';
import {
  MONSTER_TIER_STATS,
  type MonsterKind,
  type MonsterTierStats,
} from './progression';
import { groundHeightAt, PLAYABLE_RADIUS } from './terrain';
import type { ProceduralTexturePack } from './textures';
import type { WorldCollider } from './world';
import { getPharaohFloorIndexAtY, getPharaohOutgoingStairSide } from './world/pharaohTemple';

export type { MonsterKind };
export type MonsterAIState = 'patrol' | 'chase' | 'windup' | 'attack' | 'hitstun' | 'dead';
export type MonsterAnimClipState = 'idle' | 'walk' | 'attack' | 'hit' | 'death';
export type BossSkillKind = 'none' | 'aoe_slam' | 'energy_wave';

export const PORTAL_SAFE_ZONE_RADIUS = 11.0;
export const MONSTER_PORTAL_KEEP_OUT_RADIUS = 12.0;

export function isPointInsidePortalSafeZone(
  x: number,
  z: number,
  portals: ReadonlyArray<{ x: number; z: number }>,
  radius = PORTAL_SAFE_ZONE_RADIUS,
): boolean {
  const rSq = radius * radius;
  for (let i = 0; i < portals.length; i++) {
    const dx = x - portals[i].x;
    const dz = z - portals[i].z;
    if (dx * dx + dz * dz <= rSq) return true;
  }
  return false;
}

export interface MonsterAttackEvent {
  origin: THREE.Vector3;
  atk: number;
  level: number;
  attackMult: number;
  isBossSlam?: boolean;
  isBossWave?: boolean;
  aoeRadius?: number;
  isRanged?: boolean;
  targetPos?: THREE.Vector3;
  vfxColorHex?: number;
  projectileSpeed?: number;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const _toPlayer = new THREE.Vector3();
const _toHome = new THREE.Vector3();
const _muzzleWorld = new THREE.Vector3();
const _targetWorld = new THREE.Vector3();
const _baseEmissiveScratch = new THREE.Color();

const levelLabelTexCache = new Map<string, { texture: THREE.CanvasTexture; aspectRatio: number }>();

function getSharedLevelLabelTexture(
  name: string,
  level: number,
  isBoss: boolean,
): { texture: THREE.CanvasTexture; aspectRatio: number } {
  const key = `${isBoss ? 'boss' : 'mob'}_${name}_${level}`;
  const cached = levelLabelTexCache.get(key);
  if (cached) return cached;

  const text = isBoss ? `BOSS ${name} Lv.${level}` : `${name} Lv.${level}`;
  const accentHex = isBoss ? '#fbbf24' : level >= 33 ? '#c084fc' : level >= 20 ? '#f87171' : '#fcd34d';
  const banner = createBannerNameplateTexture({
    text,
    variant: isBoss ? 'boss' : 'monster',
    isMaxLevel: level >= 50,
    accentHex,
  });
  const entry = {
    texture: banner.texture,
    aspectRatio: banner.worldWidth / Math.max(0.01, banner.worldHeight),
  };
  levelLabelTexCache.set(key, entry);
  return entry;
}

function buildMonsterCrescentGeo(
  innerR: number,
  outerR: number,
  arcSpan: number,
  arcSegs = 36,
  radSegs = 5,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSegs; i++) {
    const u = i / arcSegs;
    const angle = Math.PI * 0.5 - arcSpan * 0.5 + u * arcSpan;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const belly = Math.pow(Math.sin(u * Math.PI), 0.48);
    const rOut = innerR + (outerR - innerR) * (0.14 + 0.86 * belly);

    for (let j = 0; j <= radSegs; j++) {
      const v = j / radSegs;
      const r = THREE.MathUtils.lerp(innerR, rOut, v);
      const camber = Math.sin(u * Math.PI) * 0.07 * (v - 0.5);
      positions.push(cosA * r, sinA * r, camber);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMonsterSwipeShaderMaterial(
  coreHex: [number, number, number],
  edgeHex: [number, number, number],
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex[0], coreHex[1], coreHex[2]) },
      uEdgeColor: { value: new THREE.Color(edgeHex[0], edgeHex[1], edgeHex[2]) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform float uOpacity;
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;

        float head = mix(-0.14, 1.38, uProgress);
        float behind = head - vUv.x;
        float leadMask = smoothstep(-0.05, 0.11, behind);
        float tailMask = 1.0 - smoothstep(0.06, 0.68, behind);
        float sweepMask = leadMask * tailMask;

        float endFade = pow(max(clamp(sin(vUv.x * 3.14159265), 0.0, 1.0), 1e-4), 0.42);
        float outerFeather = smoothstep(1.0, 0.60, vUv.y);
        float innerFeather = smoothstep(0.0, 0.52, vUv.y);
        float radialProfile = pow(max(clamp(outerFeather * innerFeather * 2.35, 0.0, 1.0), 1e-4), 1.45);

        float c1 = (vUv.y - 0.50) * 8.2;
        float c2 = (vUv.y - 0.67) * 8.6;
        float c3 = (vUv.y - 0.82) * 9.5;
        float claw1 = exp(-(c1 * c1));
        float claw2 = exp(-(c2 * c2));
        float claw3 = exp(-(c3 * c3));
        float clawBands = claw1 * 0.65 + claw2 * 0.92 + claw3 * 0.80;

        float smoke1 = 0.5 + 0.5 * sin(vUv.y * 19.0 - vUv.x * 8.0 + uTime * 15.0);
        float wisp = mix(0.65, 1.15, smoke1);

        float alpha = clamp(
          sweepMask * endFade * (radialProfile * 0.48 + radialProfile * clawBands * 0.85) * wisp * uOpacity * 1.25,
          0.0,
          1.0
        );
        vec3 col = mix(uEdgeColor, uCoreColor, clamp(clawBands * 0.72 + leadMask * (1.0 - tailMask) * 0.25, 0.0, 1.0));
        gl_FragColor = vec4(clamp(col * (0.85 + clawBands * 0.5), vec3(0.0), vec3(6.0)), alpha);
      }
    `,
  });
}

const loggedClipMappings = new Set<string>();

function resolveMonsterClips(
  clips: THREE.AnimationClip[],
  glbFile: string,
): Partial<Record<MonsterAnimClipState, THREE.AnimationClip>> {
  const mapped: Partial<Record<MonsterAnimClipState, THREE.AnimationClip>> = {};
  if (clips.length === 0) return mapped;

  const findByPattern = (pattern: RegExp, exclude: Set<THREE.AnimationClip>): THREE.AnimationClip | undefined =>
    clips.find((c) => !exclude.has(c) && pattern.test(c.name || ''));

  const used = new Set<THREE.AnimationClip>();
  const idleMatch = findByPattern(/idle|stand|wait|breath|rest/i, used);
  if (idleMatch) {
    mapped.idle = idleMatch;
    used.add(idleMatch);
  }
  const walkMatch = findByPattern(/walk|run|move|chase|locomotion|trot/i, used);
  if (walkMatch) {
    mapped.walk = walkMatch;
    used.add(walkMatch);
  }
  const attackMatch = findByPattern(/attack|atk|strike|slash|slam|skill|cast|bite|swing/i, used);
  if (attackMatch) {
    mapped.attack = attackMatch;
    used.add(attackMatch);
  }
  const hitMatch = findByPattern(/hit|hurt|damage|stagger|recoil|impact/i, used);
  if (hitMatch) {
    mapped.hit = hitMatch;
    used.add(hitMatch);
  }
  const deathMatch = findByPattern(/death|die|dead|fall|collapse/i, used);
  if (deathMatch) {
    mapped.death = deathMatch;
    used.add(deathMatch);
  }

  // Positional fallback for unnamed/generic embedded clips
  const remaining = clips.filter((c) => !used.has(c));
  if (!mapped.idle && remaining.length > 0) mapped.idle = remaining.shift();
  if (!mapped.walk && remaining.length > 0) mapped.walk = remaining.shift();
  if (!mapped.attack && remaining.length > 0) mapped.attack = remaining.shift();
  if (!mapped.hit && remaining.length > 0) mapped.hit = remaining.shift();
  if (!mapped.death && remaining.length > 0) mapped.death = remaining.shift();

  if (!loggedClipMappings.has(glbFile)) {
    loggedClipMappings.add(glbFile);
    const summary = (Object.entries(mapped) as Array<[MonsterAnimClipState, THREE.AnimationClip | undefined]>)
      .map(([k, v]) => `${k}:${v?.name || 'clip'}`)
      .join(', ');
    console.info(`[MonsterAnim] ${glbFile} clip mapping -> ${summary || 'none'}`);
  }

  return mapped;
}

export class DemonMonster {
  public readonly kind: MonsterKind;
  public readonly stats: MonsterTierStats;
  public readonly level: number;
  public readonly name: string;
  public readonly atk: number;
  public readonly def: number;
  public readonly xpReward: number;
  public readonly isBoss: boolean;
  public readonly hitReach: number;
  public readonly isPharaohFloorBounded: boolean;

  public readonly group: THREE.Group;
  public readonly homePos: THREE.Vector3;
  public readonly position: THREE.Vector3;
  public yaw = 0;

  public networkId = '';
  public maxHp: number;
  public hp: number;
  public state: MonsterAIState = 'patrol';
  public autoRespawn = true;
  public customRespawnSec = 12.0;

  // Rigid stretch-free GLB animation hierarchy (no non-uniform scaling anywhere)
  private scaleRoot: THREE.Group;
  private hoverPivot: THREE.Group;
  private groundPivot: THREE.Group;
  private centerPivot: THREE.Group;
  private modelOffsetPivot: THREE.Group;
  private yawAlignGroup: THREE.Group;
  private headAnchor: THREE.Object3D;
  private muzzleAnchor: THREE.Object3D;

  private currentModelRoot: THREE.Group | null = null;
  private glbMeshes: THREE.Mesh[] = [];
  private glbMaterials: THREE.MeshStandardMaterial[] = [];
  private glbBaseEmissives: THREE.Color[] = [];
  private animUniforms: MonsterAnimUniforms | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private mixerRoot: THREE.Object3D | null = null;
  private clipActions: Partial<Record<MonsterAnimClipState, THREE.AnimationAction>> = {};
  private activeClipState: MonsterAnimClipState | null = null;
  private glbReadyUnsub: (() => void) | null = null;
  private glbFailUnsub: (() => void) | null = null;
  private centerPivotY: number;
  private inPlayerSight = true;
  private castShadowEnabled = true;

  // Attack & Telegraph VFX
  private swipeArcMesh: THREE.Mesh;
  private swipeMat: THREE.ShaderMaterial;
  private windupRingMesh: THREE.Mesh;
  private windupRingMat: THREE.MeshBasicMaterial;
  private attackBurstRingMesh: THREE.Mesh;
  private attackBurstRingMat: THREE.MeshBasicMaterial;
  private chargeOrbGroup: THREE.Group;
  private chargeOrbCore: THREE.Mesh;
  private chargeOrbHalo: THREE.Mesh;
  private chargeOrbMat: THREE.MeshBasicMaterial;
  private chargeHaloMat: THREE.MeshBasicMaterial;

  // Lv.60 Pharaoh Boss dedicated Skill Telegraphs
  private bossSlamTelegraphMesh: THREE.Mesh | null = null;
  private bossSlamTelegraphMat: THREE.MeshBasicMaterial | null = null;
  private bossWaveTelegraphMesh: THREE.Mesh | null = null;
  private bossWaveTelegraphMat: THREE.MeshBasicMaterial | null = null;
  private activeBossSkill: BossSkillKind = 'none';
  private bossSkill1Cd = 2.8;
  private bossSkill2Cd = 5.5;
  private lockedSkillYaw = 0;

  // Target & Status UI
  private hpBarGroup: THREE.Group;
  private hpBarFill: THREE.Mesh;
  private targetLockRing: THREE.Mesh;
  private isLocked = false;

  // Animation & AI state
  private gaitPhase = Math.random() * Math.PI * 2;
  private animTime = Math.random() * 10;
  private patrolAngle = Math.random() * Math.PI * 2;
  private patrolTimer = 2.2 + Math.random() * 2.5;
  private patrolWaypoint = new THREE.Vector3();
  private hasPatrolWaypoint = false;
  private patrolPauseTimer = 0.6 + Math.random() * 1.6;
  private patrolWalkBudget = 3.8 + Math.random() * 2.8;
  private patrolBlockedTime = 0;
  private patrolMoveSpeed = 0;
  private clipWalkActive = false;
  private holdingRange = false;
  private stateTimer = 0;
  private attackCooldown = 0;
  private attackSwingHand: 'left' | 'right' = 'right';
  private attackCount = 0;
  private bossSlamMode = false;
  private attackHitFired = false;
  private hitFlash = 0;
  private spawnFade = 1;
  private knockbackVel = new THREE.Vector3();

  // Smooth locomotion & network dead-reckoning state (prevents 20Hz stepping jitter)
  private netInitialized = false;
  private netLastX = 0;
  private netLastZ = 0;
  private netEstVx = 0;
  private netEstVz = 0;
  private netPacketAge = 0;
  private netLastPacketMs = 0;
  private smoothedSpeed = 0;
  private walkAmp = 0;
  private windupAnim = 0;
  private strikeAnim = 0;
  private hitRecoilAnim = 0;

  private disposables: Array<{ dispose: () => void }> = [];

  constructor(
    spawnX: number,
    spawnZ: number,
    textures: ProceduralTexturePack,
    kind: MonsterKind = 'lv3_deer',
    initialGroundY?: number,
  ) {
    this.kind = kind;
    this.stats = MONSTER_TIER_STATS[kind] ?? MONSTER_TIER_STATS.lv3_deer;
    this.level = this.stats.level;
    this.name = this.stats.name;
    this.atk = this.stats.atk;
    this.def = this.stats.def;
    this.xpReward = this.stats.xpReward;
    this.maxHp = this.stats.maxHp;
    this.hp = this.stats.maxHp;
    this.isBoss = this.stats.isBoss;
    this.hitReach = this.stats.hitReach;
    this.autoRespawn = !this.isBoss;
    this.isPharaohFloorBounded =
      kind === 'lv51_pharaoh_guard' ||
      kind === 'lv54_pharaoh_warden' ||
      kind === 'lv57_pharaoh_champion' ||
      kind === 'lv60_pharaoh_boss';

    this.group = new THREE.Group();
    this.group.name = `${kind}_Lv${this.level}`;

    const gy = initialGroundY ?? groundHeightAt(spawnX, spawnZ);
    this.homePos = new THREE.Vector3(spawnX, gy, spawnZ);
    this.position = new THREE.Vector3(spawnX, gy, spawnZ);
    this.yaw = this.isBoss ? 0 : Math.random() * Math.PI * 2;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    const track = <T extends { dispose: () => void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };

    // Rigid nested pivot rig around ground contact & center-of-mass
    this.centerPivotY = this.stats.targetHeight * 0.48;
    this.scaleRoot = new THREE.Group();
    this.hoverPivot = new THREE.Group();
    this.hoverPivot.position.y = this.stats.hoverHeight;
    this.groundPivot = new THREE.Group();
    this.centerPivot = new THREE.Group();
    this.centerPivot.position.y = this.centerPivotY;
    this.modelOffsetPivot = new THREE.Group();
    this.modelOffsetPivot.position.y = -this.centerPivotY;
    this.yawAlignGroup = new THREE.Group();
    this.yawAlignGroup.rotation.y = this.stats.yawOffset;

    this.group.add(this.scaleRoot);
    this.scaleRoot.add(this.hoverPivot);
    this.hoverPivot.add(this.groundPivot);
    this.groundPivot.add(this.centerPivot);
    this.centerPivot.add(this.modelOffsetPivot);
    this.modelOffsetPivot.add(this.yawAlignGroup);

    // Anchor references attached inside body hierarchy for crisp ray/target/muzzle tracking
    this.headAnchor = new THREE.Object3D();
    this.headAnchor.position.set(0, this.stats.targetHeight * 0.88, 0);
    this.modelOffsetPivot.add(this.headAnchor);

    const muzzleY =
      this.stats.archetype === 'worm_boss'
        ? this.stats.targetHeight * 0.68
        : this.stats.targetHeight * 0.56;
    const muzzleZ = Math.max(0.55, this.stats.bodyRadius * 0.92);
    this.muzzleAnchor = new THREE.Object3D();
    this.muzzleAnchor.position.set(0, muzzleY, muzzleZ);
    this.modelOffsetPivot.add(this.muzzleAnchor);

    const bindInstantiatedModel = (inst: InstantiatedMonsterModel) => {
      if (this.mixer && this.mixerRoot) {
        this.mixer.stopAllAction();
        this.mixer.uncacheRoot(this.mixerRoot);
      }
      this.mixer = null;
      this.mixerRoot = null;
      this.clipActions = {};
      this.activeClipState = null;

      if (this.currentModelRoot) {
        this.yawAlignGroup.remove(this.currentModelRoot);
      }
      this.currentModelRoot = inst.root;
      this.yawAlignGroup.add(inst.root);
      this.glbMeshes = inst.meshes;
      this.glbMaterials = inst.materials;
      this.glbBaseEmissives = inst.materials.map((m) => m.emissive.clone());
      this.animUniforms = inst.animUniforms;
      for (let i = 0; i < this.glbMeshes.length; i++) {
        this.glbMeshes[i].castShadow = this.castShadowEnabled;
      }

      if (inst.clips.length > 0) {
        this.mixer = new THREE.AnimationMixer(inst.root);
        this.mixerRoot = inst.root;
        const resolved = resolveMonsterClips(inst.clips, this.stats.glbFile);
        for (const [stateKey, clip] of Object.entries(resolved) as Array<
          [MonsterAnimClipState, THREE.AnimationClip | undefined]
        >) {
          if (!clip) continue;
          const action = this.mixer.clipAction(clip);
          if (stateKey === 'idle' || stateKey === 'walk') {
            action.setLoop(THREE.LoopRepeat, Infinity);
          } else {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          this.clipActions[stateKey] = action;
        }
        this.crossFadeToClip('idle', 0.05);
      }
    };

    const attachModel = () => {
      const inst = instantiateMonsterGlbModel(this.stats, track);
      if (!inst) return false;
      bindInstantiatedModel(inst);
      return true;
    };

    const attachFallback = () => {
      if (this.currentModelRoot && !this.currentModelRoot.name.startsWith('MonsterFallback_')) {
        return;
      }
      if (!this.currentModelRoot) {
        bindInstantiatedModel(instantiateMonsterFallbackModel(this.stats, track));
      }
    };

    if (!attachModel()) {
      if (isMonsterGlbFailed(this.stats.glbFile)) {
        attachFallback();
      } else {
        void preloadMonsterGlbFile(this.stats.glbFile).catch(() => {
          attachFallback();
        });
        this.glbReadyUnsub = onMonsterGlbReady(this.stats.glbFile, () => {
          attachModel();
        });
        this.glbFailUnsub = onMonsterGlbFailed(this.stats.glbFile, () => {
          attachFallback();
        });
      }
    }

    // Contact shadow disc (grounded regardless of hover height)
    const shadowSize = Math.max(1.2, this.stats.bodyRadius * 2.5);
    const shadowGeo = track(new THREE.PlaneGeometry(shadowSize, shadowSize));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: this.isBoss ? 0.68 : 0.48,
      }),
    );
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.03;
    this.group.add(shadow);

    // Windup Ground Telegraph Ring (pulses smoothly before monster attacks)
    const telegraphR = this.isBoss ? this.stats.bodyRadius * 1.45 : this.stats.bodyRadius * 1.25;
    const windupGeo = track(new THREE.RingGeometry(telegraphR * 0.78, telegraphR, 36));
    this.windupRingMat = track(
      new THREE.MeshBasicMaterial({
        color: this.stats.attackLightHex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.windupRingMesh = new THREE.Mesh(windupGeo, this.windupRingMat);
    this.windupRingMesh.rotation.x = -Math.PI * 0.5;
    this.windupRingMesh.position.set(0, 0.08, this.stats.combatStyle === 'ranged' ? 0 : 0.35);
    this.windupRingMesh.visible = false;
    this.group.add(this.windupRingMesh);

    // Attack Impact / Shockwave Ring (expands cleanly during heavy strikes or boss slams)
    const burstGeo = track(new THREE.RingGeometry(0.45, 0.9, 32));
    this.attackBurstRingMat = track(
      new THREE.MeshBasicMaterial({
        color: this.stats.accentHex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.attackBurstRingMesh = new THREE.Mesh(burstGeo, this.attackBurstRingMat);
    this.attackBurstRingMesh.rotation.x = -Math.PI * 0.5;
    this.attackBurstRingMesh.position.set(0, 0.11, this.stats.combatStyle === 'ranged' ? 0.4 : 0.75);
    this.attackBurstRingMesh.visible = false;
    this.group.add(this.attackBurstRingMesh);

    // Volumetric Swipe Crescent (melee slash arc tuned to each monster's palette)
    this.swipeMat = track(
      createMonsterSwipeShaderMaterial(this.stats.vfxCoreColor, this.stats.vfxEdgeColor),
    );
    const swipeScale = this.isBoss ? 1.95 : Math.max(0.85, this.stats.targetHeight * 0.56);
    const swipeGeo = track(buildMonsterCrescentGeo(0.58 * swipeScale, 1.36 * swipeScale, Math.PI * 0.96, 36, 5));
    this.swipeArcMesh = new THREE.Mesh(swipeGeo, this.swipeMat);
    this.swipeArcMesh.position.set(
      0,
      this.stats.hoverHeight + this.stats.targetHeight * 0.52,
      Math.max(0.5, this.stats.bodyRadius * 0.75),
    );
    this.swipeArcMesh.rotation.set(Math.PI * 0.48, -0.34, 0.14);
    this.swipeArcMesh.visible = false;
    this.swipeArcMesh.frustumCulled = false;
    this.group.add(this.swipeArcMesh);

    // Ranged Attack Charge Orb (used by ranged monsters: Worm Boss Lv.31 & Demon Spirit Lv.44)
    this.chargeOrbGroup = new THREE.Group();
    this.chargeOrbGroup.visible = false;
    this.muzzleAnchor.add(this.chargeOrbGroup);

    const orbRadius = this.isBoss ? 0.42 : 0.24;
    this.chargeOrbMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.chargeHaloMat = track(
      new THREE.MeshBasicMaterial({
        color: this.stats.attackLightHex,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.chargeOrbCore = new THREE.Mesh(track(new THREE.SphereGeometry(orbRadius, 12, 10)), this.chargeOrbMat);
    this.chargeOrbHalo = new THREE.Mesh(track(new THREE.SphereGeometry(orbRadius * 1.75, 12, 10)), this.chargeHaloMat);
    this.chargeOrbGroup.add(this.chargeOrbHalo, this.chargeOrbCore);

    // Floating Overhead HP Bar + Level Crest Badge (shown only when locked & within range)
    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.set(0, this.stats.hpBarHeight, 0);
    this.hpBarGroup.visible = false;
    this.group.add(this.hpBarGroup);

    const barWidth = this.isBoss ? 2.45 : 1.15;
    const barHeight = this.isBoss ? 0.2 : 0.125;
    const barBgMat = track(new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));
    const barFillMat = track(
      new THREE.MeshBasicMaterial({
        color: this.stats.accentHex,
        side: THREE.DoubleSide,
      }),
    );
    const lvBanner = getSharedLevelLabelTexture(this.name, this.level, this.isBoss);
    const lvMat = track(
      new THREE.MeshBasicMaterial({
        map: lvBanner.texture,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const barBg = new THREE.Mesh(track(new THREE.PlaneGeometry(barWidth, barHeight)), barBgMat);
    this.hpBarFill = new THREE.Mesh(track(new THREE.PlaneGeometry(barWidth - 0.08, barHeight * 0.68)), barFillMat);
    this.hpBarFill.position.z = 0.005;

    const lvH = this.isBoss ? 0.48 : 0.34;
    const lvBadge = new THREE.Mesh(
      track(new THREE.PlaneGeometry(lvH * lvBanner.aspectRatio, lvH)),
      lvMat,
    );
    lvBadge.position.set(0, this.isBoss ? 0.40 : 0.28, 0.005);
    this.hpBarGroup.add(barBg, this.hpBarFill, lvBadge);

    // Ground Lock-On Reticle Ring
    const lockRingInner = this.stats.bodyRadius * 0.95;
    const lockRingOuter = this.stats.bodyRadius * 1.22;
    const lockRingGeo = track(new THREE.RingGeometry(lockRingInner, lockRingOuter, 28));
    const lockRingMat = track(
      new THREE.MeshBasicMaterial({
        color: this.stats.accentHex,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.targetLockRing = new THREE.Mesh(lockRingGeo, lockRingMat);
    this.targetLockRing.rotation.x = -Math.PI * 0.5;
    this.targetLockRing.position.set(0, 0.06, 0);
    this.targetLockRing.visible = false;
    this.group.add(this.targetLockRing);

    // Lv.60 Pharaoh Boss Skill Telegraphs (AoE Slam ground ring + Energy Wave lane strip)
    if (this.kind === 'lv60_pharaoh_boss') {
      const slamCfg = PHARAOH_BOSS_CONFIG.skills.aoeSlam;
      const slamGeo = track(new THREE.RingGeometry(slamCfg.radius * 0.12, slamCfg.radius, 48));
      this.bossSlamTelegraphMat = track(
        new THREE.MeshBasicMaterial({
          color: slamCfg.colorHex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.bossSlamTelegraphMesh = new THREE.Mesh(slamGeo, this.bossSlamTelegraphMat);
      this.bossSlamTelegraphMesh.rotation.x = -Math.PI * 0.5;
      this.bossSlamTelegraphMesh.position.set(0, 0.09, 0);
      this.bossSlamTelegraphMesh.visible = false;
      this.group.add(this.bossSlamTelegraphMesh);

      const waveCfg = PHARAOH_BOSS_CONFIG.skills.energyWave;
      const waveGeo = track(new THREE.PlaneGeometry(waveCfg.width, waveCfg.range));
      waveGeo.rotateX(-Math.PI * 0.5);
      waveGeo.translate(0, 0, waveCfg.range * 0.5);
      this.bossWaveTelegraphMat = track(
        new THREE.MeshBasicMaterial({
          color: waveCfg.colorHex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.bossWaveTelegraphMesh = new THREE.Mesh(waveGeo, this.bossWaveTelegraphMat);
      this.bossWaveTelegraphMesh.position.set(0, 0.1, 0);
      this.bossWaveTelegraphMesh.visible = false;
      this.group.add(this.bossWaveTelegraphMesh);
    }
  }

  public setLocked(locked: boolean): void {
    this.isLocked = locked && this.state !== 'dead';
    if (!this.isLocked) {
      this.hpBarGroup.visible = false;
      this.targetLockRing.visible = false;
    } else {
      this.targetLockRing.visible = true;
    }
  }

  public getHeadWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.headAnchor.getWorldPosition(out);
    return out;
  }

  public getMuzzleWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.muzzleAnchor.getWorldPosition(out);
    return out;
  }

  public forceRespawn(x: number, z: number, groundY?: number): void {
    const gy = groundY ?? groundHeightAt(x, z);
    this.homePos.set(x, gy, z);
    this.position.set(x, gy, z);
    this.hp = this.maxHp;
    this.state = 'patrol';
    this.stateTimer = 0;
    this.attackCooldown = 0.5;
    this.holdingRange = false;
    this.hitFlash = 0;
    this.spawnFade = 1;
    this.knockbackVel.set(0, 0, 0);
    this.netInitialized = true;
    this.netLastX = x;
    this.netLastZ = z;
    this.netEstVx = 0;
    this.netEstVz = 0;
    this.netPacketAge = 0;
    this.smoothedSpeed = 0;
    this.patrolMoveSpeed = 0;
    this.hasPatrolWaypoint = false;
    this.patrolPauseTimer = 0.7 + Math.random() * 1.4;
    this.patrolWalkBudget = 4.0 + Math.random() * 2.6;
    this.patrolBlockedTime = 0;
    this.clipWalkActive = false;
    this.walkAmp = 0;
    this.windupAnim = 0;
    this.strikeAnim = 0;
    this.hitRecoilAnim = 0;
    this.resetHitEmissive();

    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
    this.group.scale.setScalar(1);
    this.group.visible = this.inPlayerSight;

    this.scaleRoot.scale.setScalar(1);
    this.hoverPivot.position.set(0, this.stats.hoverHeight, 0);
    this.groundPivot.position.set(0, 0, 0);
    this.groundPivot.rotation.set(0, 0, 0);
    this.centerPivot.rotation.set(0, 0, 0);

    this.hideAttackVfx();
    this.activeBossSkill = 'none';
    this.bossSlamMode = false;
    this.bossSkill1Cd = 2.8;
    this.bossSkill2Cd = 5.5;
    this.crossFadeToClip('idle', 0.12);
    this.isLocked = false;
    this.hpBarGroup.visible = false;
    this.targetLockRing.visible = false;
  }

  public isVisibleInSight(): boolean {
    return this.inPlayerSight;
  }

  public setCastShadow(enabled: boolean): void {
    if (this.castShadowEnabled === enabled) return;
    this.castShadowEnabled = enabled;
    for (let i = 0; i < this.glbMeshes.length; i++) {
      this.glbMeshes[i].castShadow = enabled;
    }
  }

  public setSightVisible(visible: boolean, animateReveal = true): void {
    if (this.inPlayerSight === visible) return;
    this.inPlayerSight = visible;
    if (!visible) {
      this.group.visible = false;
      this.hpBarGroup.visible = false;
      this.targetLockRing.visible = false;
      this.hideAttackVfx();
      return;
    }
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    if (this.state === 'dead') {
      this.group.visible = false;
      return;
    }
    this.spawnFade = animateReveal ? 0.32 : 1;
    this.group.scale.setScalar(this.spawnFade);
    this.group.visible = true;
  }

  public stepOutOfSight(
    dt: number,
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number = (x, z) => groundHeightAt(x, z),
    net?: NetworkMonsterState,
  ): void {
    this.animTime += dt;
    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    }

    if (net) {
      this.hp = net.hp;
      this.maxHp = net.maxHp;
      this.bossSlamMode = net.bossSlamMode;
      this.state = net.state;
      this.position.set(net.x, net.y, net.z);
      this.yaw = net.yaw;
      this.netLastX = net.x;
      this.netLastZ = net.z;
      this.netEstVx = 0;
      this.netEstVz = 0;
      this.netInitialized = true;
      return;
    }

    if (this.state === 'dead') {
      this.stateTimer += dt;
      if (this.autoRespawn && this.stateTimer >= this.customRespawnSec) {
        this.forceRespawn(
          this.homePos.x,
          this.homePos.z,
          getSurfaceHeight(this.homePos.x, this.homePos.z, this.homePos.y),
        );
      }
      return;
    }

    // Gentle lightweight patrol around home anchor while outside player sight
    this.state = 'patrol';
    if (this.patrolPauseTimer > 0) {
      this.patrolPauseTimer = Math.max(0, this.patrolPauseTimer - dt);
      this.patrolMoveSpeed = 0;
      return;
    }

    if (!this.hasPatrolWaypoint) {
      this.pickNextPatrolWaypoint([], [], PLAYABLE_RADIUS);
      this.patrolWalkBudget = 3.8 + Math.random() * 2.6;
    }

    this.patrolWalkBudget -= dt;
    const wx = this.patrolWaypoint.x - this.position.x;
    const wz = this.patrolWaypoint.z - this.position.z;
    const wpDist = Math.hypot(wx, wz);
    if (wpDist < 0.6 || this.patrolWalkBudget <= 0) {
      this.hasPatrolWaypoint = false;
      this.patrolPauseTimer = 1.6 + Math.random() * 2.2;
      this.patrolMoveSpeed = 0;
      return;
    }

    const desiredYaw = Math.atan2(wx, wz);
    this.yaw += shortestAngleDiff(this.yaw, desiredYaw) * Math.min(1, dt * 4.2);
    const speed = this.isBoss ? 1.5 : 1.3;
    this.position.x += Math.sin(this.yaw) * speed * dt;
    this.position.z += Math.cos(this.yaw) * speed * dt;
    if (this.clampToPharaohFloorBounds()) {
      this.pickNextPatrolWaypoint([], [], PLAYABLE_RADIUS, this.yaw);
    }
    this.position.y = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
  }

  private crossFadeToClip(nextState: MonsterAnimClipState, fadeSec = 0.16): void {
    if (!this.mixer || this.activeClipState === nextState) return;
    const nextAction = this.clipActions[nextState];
    const prevAction = this.activeClipState ? this.clipActions[this.activeClipState] : undefined;

    if (!nextAction) {
      if (prevAction) {
        prevAction.fadeOut(fadeSec);
      }
      this.activeClipState = null;
      return;
    }

    nextAction.enabled = true;
    nextAction.reset();
    if (nextState === 'idle' || nextState === 'walk') {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.setEffectiveTimeScale(1);
    } else {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = true;
      nextAction.setEffectiveTimeScale(1);
    }
    nextAction.setEffectiveWeight(1);

    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, false);
      nextAction.play();
    } else {
      nextAction.fadeIn(fadeSec).play();
    }
    this.activeClipState = nextState;
  }

  private isPatrolPointClear(
    x: number,
    z: number,
    colliders: ReadonlyArray<WorldCollider>,
    portals: ReadonlyArray<{ x: number; z: number }>,
    playableRadius: number,
  ): boolean {
    const mRadius = this.stats.bodyRadius;
    if (this.isPharaohFloorBounded) {
      const minZ = -35.8;
      if (x < -22.6 || x > 22.6 || z < minZ || z > 37.2) return false;
      if (z < -26.5 && Math.abs(x) < 8.4 && Math.abs(x) > 6.2) return false;
      const floorIdx = getPharaohFloorIndexAtY(this.homePos.y);
      const outgoingSide = getPharaohOutgoingStairSide(floorIdx);
      const incomingSide = floorIdx > 0 ? getPharaohOutgoingStairSide(floorIdx - 1) : null;
      for (const side of [outgoingSide, incomingSide]) {
        if (side === null) continue;
        if (z > -15.4 && z < 21.4) {
          if ((side > 0 && x > 21.2) || (side < 0 && x < -21.2)) return false;
        }
      }
    } else {
      const maxR = Math.max(16, playableRadius - 4.2);
      if (Math.hypot(x, z) > maxR) return false;
    }

    for (let i = 0; i < portals.length; i++) {
      const pr = portals[i];
      const kDist = Math.hypot(x - pr.x, z - pr.z);
      if (kDist < MONSTER_PORTAL_KEEP_OUT_RADIUS + mRadius + 0.65) return false;
    }

    const refY = this.homePos.y;
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.minY !== undefined && refY < col.minY) continue;
      if (col.maxY !== undefined && refY > col.maxY) continue;
      const d = Math.hypot(x - col.x, z - col.z);
      if (d < col.radius + mRadius + 0.65) return false;
    }
    return true;
  }

  private pickNextPatrolWaypoint(
    colliders: ReadonlyArray<WorldCollider>,
    portals: ReadonlyArray<{ x: number; z: number }>,
    playableRadius: number,
    avoidYaw?: number,
  ): void {
    const minPatrolR = this.isBoss ? (this.kind === 'lv60_pharaoh_boss' ? 1.5 : 2.4) : 1.7;
    const maxPatrolR = this.isBoss ? (this.kind === 'lv60_pharaoh_boss' ? 4.8 : 7.4) : 4.6;
    const baseAngle =
      avoidYaw !== undefined
        ? avoidYaw + Math.PI + (Math.random() - 0.5) * 1.4
        : Math.random() * Math.PI * 2;

    for (let attempt = 0; attempt < 12; attempt++) {
      const ang = baseAngle + (attempt === 0 ? 0 : (attempt * 0.62 + Math.random() * 0.4) * (attempt % 2 === 0 ? 1 : -1));
      const r = minPatrolR + Math.random() * (maxPatrolR - minPatrolR);
      const cx = this.homePos.x + Math.sin(ang) * r;
      const cz = this.homePos.z + Math.cos(ang) * r;
      if (this.isPatrolPointClear(cx, cz, colliders, portals, playableRadius)) {
        this.patrolWaypoint.set(cx, this.homePos.y, cz);
        this.patrolAngle = Math.atan2(cx - this.position.x, cz - this.position.z);
        this.hasPatrolWaypoint = true;
        return;
      }
    }

    this.patrolWaypoint.copy(this.homePos);
    this.patrolAngle = Math.atan2(this.homePos.x - this.position.x, this.homePos.z - this.position.z);
    this.hasPatrolWaypoint = true;
  }

  private computeObstacleAvoidanceYaw(
    desiredYaw: number,
    colliders: ReadonlyArray<WorldCollider>,
    lookAheadDist: number,
  ): number {
    const fwdX = Math.sin(desiredYaw);
    const fwdZ = Math.cos(desiredYaw);
    const mRadius = this.stats.bodyRadius;
    let steerYaw = desiredYaw;
    let closestBlock = Infinity;

    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.minY !== undefined && this.position.y < col.minY) continue;
      if (col.maxY !== undefined && this.position.y > col.maxY) continue;
      const toColX = col.x - this.position.x;
      const toColZ = col.z - this.position.z;
      const forwardProj = toColX * fwdX + toColZ * fwdZ;
      const clearance = col.radius + mRadius + 0.62;
      if (forwardProj <= -0.25 || forwardProj > lookAheadDist + clearance) continue;
      const perpSigned = toColX * fwdZ - toColZ * fwdX;
      if (Math.abs(perpSigned) < clearance && forwardProj < closestBlock) {
        closestBlock = forwardProj;
        const dodgeSign = perpSigned >= 0 ? -1 : 1;
        const urgency = 1 - THREE.MathUtils.clamp(forwardProj / (lookAheadDist + clearance), 0, 1);
        steerYaw = desiredYaw + dodgeSign * (0.62 + urgency * 0.85);
      }
    }
    return steerYaw;
  }

  private resolveColliderCollisions(
    colliders: ReadonlyArray<WorldCollider>,
    passes = 3,
  ): boolean {
    let hit = false;
    const mRadius = this.stats.bodyRadius;
    for (let pass = 0; pass < passes; pass++) {
      let movedInPass = false;
      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        if (col.minY !== undefined && this.position.y < col.minY) continue;
        if (col.maxY !== undefined && this.position.y > col.maxY) continue;
        const dx = this.position.x - col.x;
        const dz = this.position.z - col.z;
        const dSq = dx * dx + dz * dz;
        const minD = col.radius + mRadius;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          if (d > 0.0005) {
            const push = minD - d;
            this.position.x += (dx / d) * push;
            this.position.z += (dz / d) * push;
          } else {
            this.position.x += minD * 0.5;
            this.position.z += minD * 0.5;
          }
          movedInPass = true;
          hit = true;
        }
      }
      if (!movedInPass) break;
    }
    return hit;
  }

  private clampToPharaohFloorBounds(): boolean {
    if (!this.isPharaohFloorBounded) return false;
    let clamped = false;
    if (this.position.x < -23.8) {
      this.position.x = -23.8;
      clamped = true;
    } else if (this.position.x > 23.8) {
      this.position.x = 23.8;
      clamped = true;
    }
    const minZ = -37.2;
    if (this.position.z < minZ) {
      this.position.z = minZ;
      clamped = true;
    } else if (this.position.z > 38.4) {
      this.position.z = 38.4;
      clamped = true;
    }

    // Guide monsters along the dais front ledge toward the central steps (|x| <= 3.7) instead of clipping through the dais side wall
    const onHallLevel = this.position.y < this.homePos.y + 0.24;
    if (onHallLevel && this.position.z <= -28.05 && this.position.z >= -29.8 && Math.abs(this.position.x) > 3.75 && Math.abs(this.position.x) < 7.75) {
      this.position.z = -28.0;
      clamped = true;
    }

    // Keep monsters out of East/West stairwell cutouts so nobody drops between floors
    const floorIdx = getPharaohFloorIndexAtY(this.homePos.y);
    const outgoingSide = getPharaohOutgoingStairSide(floorIdx);
    const incomingSide = floorIdx > 0 ? getPharaohOutgoingStairSide(floorIdx - 1) : null;
    for (const side of [outgoingSide, incomingSide]) {
      if (side === null) continue;
      if (this.position.z > -14.8 && this.position.z < 20.8) {
        if (side > 0 && this.position.x > 22.0) {
          this.position.x = 22.0;
          clamped = true;
        } else if (side < 0 && this.position.x < -22.0) {
          this.position.x = -22.0;
          clamped = true;
        }
      }
    }
    return clamped;
  }

  private hideAttackVfx(): void {
    this.swipeMat.uniforms.uOpacity.value = 0;
    this.swipeArcMesh.visible = false;
    this.windupRingMesh.visible = false;
    this.windupRingMat.opacity = 0;
    this.attackBurstRingMesh.visible = false;
    this.attackBurstRingMat.opacity = 0;
    this.chargeOrbGroup.visible = false;
    if (this.bossSlamTelegraphMesh && this.bossSlamTelegraphMat) {
      this.bossSlamTelegraphMesh.visible = false;
      this.bossSlamTelegraphMat.opacity = 0;
    }
    if (this.bossWaveTelegraphMesh && this.bossWaveTelegraphMat) {
      this.bossWaveTelegraphMesh.visible = false;
      this.bossWaveTelegraphMat.opacity = 0;
    }
  }

  private resetHitEmissive(): void {
    for (let i = 0; i < this.glbMaterials.length; i++) {
      const mat = this.glbMaterials[i];
      const base = this.glbBaseEmissives[i];
      if (base) mat.emissive.copy(base);
    }
  }

  private updateHitFlash(dt: number): void {
    if (this.hitFlash <= 0) return;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4.5);
    for (let i = 0; i < this.glbMaterials.length; i++) {
      const mat = this.glbMaterials[i];
      const base = this.glbBaseEmissives[i] ?? _baseEmissiveScratch.setHex(0x000000);
      mat.emissive.setRGB(
        base.r + this.hitFlash * 0.85,
        base.g + this.hitFlash * 0.25,
        base.b + this.hitFlash * 0.08,
      );
    }
  }

  public takeDamage(amount: number, attackerPos: THREE.Vector3): boolean {
    if (this.state === 'dead') return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 1.0;

    void attackerPos;
    this.knockbackVel.set(0, 0, 0);

    if (this.hp <= 0) {
      this.state = 'dead';
      this.stateTimer = 0;
      this.activeBossSkill = 'none';
      this.bossSlamMode = false;
      this.isLocked = false;
      this.hpBarGroup.visible = false;
      this.targetLockRing.visible = false;
      this.hideAttackVfx();
      this.crossFadeToClip('death', 0.14);
      return true;
    }

    if (this.state !== 'attack' && this.state !== 'windup' && (!this.isBoss || Math.random() < 0.25)) {
      this.state = 'hitstun';
      this.stateTimer = this.isBoss ? 0.14 : 0.24;
      this.crossFadeToClip('hit', 0.08);
    }
    return false;
  }

  public triggerLocalHitFeedback(attackerPos: THREE.Vector3): void {
    if (this.state === 'dead') return;
    this.hitFlash = 1.0;
    void attackerPos;
    this.knockbackVel.set(0, 0, 0);
  }

  public markDeadFromNetwork(): void {
    this.hp = 0;
    if (this.state !== 'dead') {
      this.state = 'dead';
      this.stateTimer = 0;
      this.isLocked = false;
      this.hpBarGroup.visible = false;
      this.targetLockRing.visible = false;
      this.hideAttackVfx();
    }
  }

  public syncFromNetwork(
    net: NetworkMonsterState,
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number = (x, z) => groundHeightAt(x, z),
    hpDisplayRange = 6.0,
    colliders?: ReadonlyArray<WorldCollider>,
  ): void {
    this.animTime += dt;
    this.hp = net.hp;
    this.maxHp = net.maxHp;
    this.bossSlamMode = net.bossSlamMode;

    this.updateHitFlash(dt);

    if (net.state === 'dead') {
      if (this.state !== 'dead') {
        this.state = 'dead';
        this.stateTimer = 0;
        this.isLocked = false;
        this.hpBarGroup.visible = false;
        this.targetLockRing.visible = false;
        this.hideAttackVfx();
      }
      this.updateDeadPose(dt, getSurfaceHeight);
      return;
    }

    if (this.state === 'dead') {
      this.forceRespawn(net.x, net.z, net.y);
    }

    const prevState = this.state;
    this.state = net.state;
    if (prevState !== net.state) {
      this.stateTimer = 0;
      if (net.state === 'attack') {
        this.attackSwingHand = this.isBoss ? 'right' : this.attackSwingHand === 'right' ? 'left' : 'right';
      }
    } else {
      this.stateTimer += dt;
    }

    const prevX = this.position.x;
    const prevZ = this.position.z;
    const nowMs = performance.now();

    if (!this.netInitialized) {
      this.netInitialized = true;
      this.netLastX = net.x;
      this.netLastZ = net.z;
      this.netLastPacketMs = nowMs;
      this.position.set(net.x, net.y, net.z);
      this.yaw = net.yaw;
    } else {
      const pktDx = net.x - this.netLastX;
      const pktDz = net.z - this.netLastZ;
      if (Math.abs(pktDx) > 0.0005 || Math.abs(pktDz) > 0.0005) {
        const pktDt = THREE.MathUtils.clamp((nowMs - this.netLastPacketMs) * 0.001, 0.025, 0.25);
        const maxAllowedSpeed = this.stats.moveSpeed * 1.45;
        let vx = pktDx / pktDt;
        let vz = pktDz / pktDt;
        const vMag = Math.hypot(vx, vz);
        if (vMag > maxAllowedSpeed && vMag > 0.001) {
          vx = (vx / vMag) * maxAllowedSpeed;
          vz = (vz / vMag) * maxAllowedSpeed;
        }
        this.netEstVx = THREE.MathUtils.lerp(this.netEstVx, vx, 0.65);
        this.netEstVz = THREE.MathUtils.lerp(this.netEstVz, vz, 0.65);
        this.netLastX = net.x;
        this.netLastZ = net.z;
        this.netLastPacketMs = nowMs;
        this.netPacketAge = 0;
      } else {
        this.netPacketAge = Math.min(0.24, this.netPacketAge + dt);
        if (this.netPacketAge > 0.13) {
          const decay = Math.max(0, 1 - dt * 8);
          this.netEstVx *= decay;
          this.netEstVz *= decay;
        }
      }

      const dx = net.x - this.position.x;
      const dz = net.z - this.position.z;
      if (dx * dx + dz * dz > 64) {
        this.position.set(net.x, net.y, net.z);
        this.yaw = net.yaw;
        this.netEstVx = 0;
        this.netEstVz = 0;
      } else {
        const lookAhead = Math.min(0.055, this.netPacketAge);
        const targetX = net.x + this.netEstVx * lookAhead;
        const targetZ = net.z + this.netEstVz * lookAhead;
        this.position.x = THREE.MathUtils.damp(this.position.x, targetX, 11.5, dt);
        this.position.z = THREE.MathUtils.damp(this.position.z, targetZ, 11.5, dt);
        if (colliders && colliders.length > 0) {
          this.resolveColliderCollisions(colliders, 2);
        }
        const targetGroundY = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
        const desiredY = Math.abs(net.y - targetGroundY) <= 1.8 ? targetGroundY : net.y;
        this.position.y = THREE.MathUtils.damp(this.position.y, desiredY, 15, dt);
        const yawRate = this.state === 'patrol' ? 5.2 : 10.5;
        this.yaw += shortestAngleDiff(this.yaw, net.yaw) * Math.min(1, dt * yawRate);
      }
    }

    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    this.updateOverheadBars(playerPos, cameraPos, hpDisplayRange);

    const displacedSpeed = Math.hypot(this.position.x - prevX, this.position.z - prevZ) / Math.max(0.004, dt);
    const velEstimateSpeed = Math.hypot(this.netEstVx, this.netEstVz);
    const targetVisualSpeed =
      this.state === 'windup' || this.state === 'hitstun'
        ? 0
        : this.state === 'attack'
          ? displacedSpeed * 0.6
          : Math.min(this.stats.moveSpeed * 1.1, displacedSpeed * 0.65 + velEstimateSpeed * 0.35);
    this.smoothedSpeed = THREE.MathUtils.damp(this.smoothedSpeed, targetVisualSpeed, 6.8, dt);

    const windupDur = this.isBoss ? (this.bossSlamMode ? 0.72 : 0.55) : 0.45;
    const attackDur = this.isBoss ? 0.62 : 0.5;
    this.applyMotionAndAttackVfx(dt, this.smoothedSpeed, windupDur, attackDur);
  }

  private updateDeadPose(
    dt: number,
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number,
  ): void {
    this.stateTimer += dt;
    const t = this.stateTimer;

    this.mixer?.update(dt);
    this.hideAttackVfx();
    this.crossFadeToClip('death', 0.14);

    // Skip procedural tip-over collapse when embedded death clip drives the skeleton
    if (this.activeClipState === 'death') {
      const groundAt = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
      this.position.y = THREE.MathUtils.damp(this.position.y, groundAt, 16, dt);
      this.group.position.copy(this.position);
      const fadeStart = this.isBoss ? 3.5 : 2.4;
      const shrink = t > fadeStart ? Math.max(0, 1 - (t - fadeStart) * 1.35) : 1;
      this.group.scale.setScalar(shrink);
      this.group.visible = this.inPlayerSight && shrink > 0.01;
      return;
    }

    const fall = smoothstep01(0.08, 0.85, t);
    const groundAt = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
    this.position.y = THREE.MathUtils.damp(this.position.y, groundAt, 16, dt);
    this.group.position.copy(this.position);

    const arch = this.stats.archetype;
    // Tip cleanly onto ground without distorting or stretching the mesh
    const isQuadruped = arch.startsWith('quadruped');
    const isFlyer = arch === 'flyer' || arch === 'flyer_spirit';

    const targetHoverY = isFlyer ? 0.14 : 0;
    const dropOffset = isQuadruped
      ? this.stats.targetHeight * 0.26 * fall
      : arch === 'worm_boss'
        ? this.stats.targetHeight * 0.2 * fall
        : this.stats.targetHeight * 0.15 * fall;

    this.hoverPivot.position.y = THREE.MathUtils.damp(this.hoverPivot.position.y, targetHoverY + dropOffset * 0.15, 9, dt);

    if (arch === 'arachnid') {
      this.centerPivot.rotation.x = THREE.MathUtils.damp(this.centerPivot.rotation.x, 0.35 * fall, 8, dt);
      this.centerPivot.rotation.z = THREE.MathUtils.damp(this.centerPivot.rotation.z, 2.95 * fall, 8, dt);
      this.groundPivot.position.y = THREE.MathUtils.damp(
        this.groundPivot.position.y,
        this.stats.targetHeight * 0.35 * fall,
        8,
        dt,
      );
    } else if (isQuadruped) {
      this.centerPivot.rotation.z = THREE.MathUtils.damp(this.centerPivot.rotation.z, 1.42 * fall, 9, dt);
      this.centerPivot.rotation.x = THREE.MathUtils.damp(this.centerPivot.rotation.x, 0.14 * fall, 9, dt);
      this.groundPivot.position.y = THREE.MathUtils.damp(
        this.groundPivot.position.y,
        -this.stats.targetHeight * 0.22 * fall,
        9,
        dt,
      );
    } else {
      this.groundPivot.rotation.x = THREE.MathUtils.damp(this.groundPivot.rotation.x, -1.42 * fall, 9, dt);
      this.groundPivot.rotation.z = THREE.MathUtils.damp(this.groundPivot.rotation.z, 0.18 * fall, 9, dt);
      this.centerPivot.rotation.x = THREE.MathUtils.damp(this.centerPivot.rotation.x, 0, 9, dt);
    }

    const fadeStart = this.isBoss ? 3.5 : 2.4;
    const shrink = t > fadeStart ? Math.max(0, 1 - (t - fadeStart) * 1.35) : 1;
    // Strictly uniform scale fade -> zero mesh stretching
    this.group.scale.setScalar(shrink);
    this.group.visible = this.inPlayerSight && shrink > 0.01;
  }

  private updateOverheadBars(playerPos: THREE.Vector3, cameraPos: THREE.Vector3, hpDisplayRange: number): void {
    const distToPlayer = Math.hypot(playerPos.x - this.position.x, playerPos.z - this.position.z);
    const sameFloor = !this.isPharaohFloorBounded || Math.abs(playerPos.y - this.position.y) <= 5.8;
    const showHp = this.isLocked && sameFloor && distToPlayer <= hpDisplayRange;
    this.hpBarGroup.visible = showHp;
    if (showHp) {
      const ratio = THREE.MathUtils.clamp(this.hp / this.maxHp, 0.01, 1);
      const fillWidth = (this.isBoss ? 2.45 : 1.15) - 0.08;
      this.hpBarFill.scale.x = ratio;
      this.hpBarFill.position.x = -(1 - ratio) * (fillWidth * 0.5);
      this.hpBarGroup.lookAt(cameraPos);
    }
    this.targetLockRing.visible = this.isLocked && sameFloor;
    if (this.targetLockRing.visible) {
      this.targetLockRing.rotation.z = this.animTime * 1.6;
      const pulse = 1 + Math.sin(this.animTime * 5.2) * 0.05;
      this.targetLockRing.scale.setScalar(pulse);
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    colliders: WorldCollider[],
    onMonsterAttackHit: (ev: MonsterAttackEvent) => void,
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number = (x, z) => groundHeightAt(x, z),
    playerAlive = true,
    hpDisplayRange = 6.0,
    playableRadius = PLAYABLE_RADIUS,
    portals: ReadonlyArray<{ x: number; z: number }> = [],
  ): void {
    this.animTime += dt;
    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    }
    if (this.kind === 'lv60_pharaoh_boss') {
      if (this.bossSkill1Cd > 0) this.bossSkill1Cd = Math.max(0, this.bossSkill1Cd - dt);
      if (this.bossSkill2Cd > 0) this.bossSkill2Cd = Math.max(0, this.bossSkill2Cd - dt);
    }

    this.updateHitFlash(dt);

    if (this.knockbackVel.lengthSq() > 0.01) {
      this.position.x += this.knockbackVel.x * dt;
      this.position.z += this.knockbackVel.z * dt;
      this.knockbackVel.multiplyScalar(Math.max(0, 1 - dt * 9));
    }

    if (this.state === 'dead') {
      this.updateDeadPose(dt, getSurfaceHeight);
      if (this.autoRespawn && this.stateTimer >= this.customRespawnSec) {
        this.forceRespawn(
          this.homePos.x,
          this.homePos.z,
          getSurfaceHeight(this.homePos.x, this.homePos.z, this.homePos.y),
        );
      }
      return;
    }

    _toPlayer.copy(playerPos).sub(this.position);
    const distToPlayer = Math.hypot(_toPlayer.x, _toPlayer.z);
    const sameFloor = !this.isPharaohFloorBounded || Math.abs(_toPlayer.y) <= 5.8;
    const distFromHome = Math.hypot(this.position.x - this.homePos.x, this.position.z - this.homePos.z);

    this.updateOverheadBars(playerPos, cameraPos, hpDisplayRange);

    let moveSpeed = 0;
    let desiredYaw = this.yaw;

    const playerProtected =
      !playerAlive ||
      !sameFloor ||
      isPointInsidePortalSafeZone(playerPos.x, playerPos.z, portals, PORTAL_SAFE_ZONE_RADIUS);

    const isRanged = this.stats.combatStyle === 'ranged';
    const isPharaohBoss = this.kind === 'lv60_pharaoh_boss';
    const windupDur = isPharaohBoss
      ? this.activeBossSkill === 'aoe_slam'
        ? PHARAOH_BOSS_CONFIG.skills.aoeSlam.windupSec
        : this.activeBossSkill === 'energy_wave'
          ? PHARAOH_BOSS_CONFIG.skills.energyWave.windupSec
          : 0.58
      : this.isBoss
        ? this.bossSlamMode
          ? 0.72
          : 0.55
        : 0.45;
    const attackDur = isPharaohBoss
      ? this.activeBossSkill === 'aoe_slam'
        ? PHARAOH_BOSS_CONFIG.skills.aoeSlam.attackSec
        : this.activeBossSkill === 'energy_wave'
          ? PHARAOH_BOSS_CONFIG.skills.energyWave.attackSec
          : 0.62
      : this.isBoss
        ? 0.62
        : 0.5;

    if (playerProtected && (this.state === 'chase' || this.state === 'windup' || this.state === 'attack')) {
      this.state = 'patrol';
      this.stateTimer = 0;
      this.attackHitFired = true;
      this.activeBossSkill = 'none';
      this.bossSlamMode = false;
      this.hideAttackVfx();
    }

    if (this.state === 'hitstun') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state =
          !playerProtected && distToPlayer < this.stats.aggroRange + 2 && distFromHome < this.stats.leashRange
            ? 'chase'
            : 'patrol';
      }
    } else if (this.state === 'windup') {
      this.stateTimer += dt;
      if (this.activeBossSkill === 'energy_wave') {
        // Lock beam direction partway through windup so player has fair dodge timing
        if (this.stateTimer < windupDur * 0.42) {
          this.lockedSkillYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
        }
        desiredYaw = this.lockedSkillYaw;
      } else {
        desiredYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
      }
      if (this.stateTimer >= windupDur) {
        this.state = 'attack';
        this.stateTimer = 0;
        this.attackHitFired = false;
        this.attackCount++;
        this.attackSwingHand = this.isBoss ? 'right' : this.attackSwingHand === 'right' ? 'left' : 'right';
      }
    } else if (this.state === 'attack') {
      this.stateTimer += dt;
      desiredYaw =
        this.activeBossSkill === 'energy_wave'
          ? this.lockedSkillYaw
          : Math.atan2(_toPlayer.x, _toPlayer.z);
      if (
        !isRanged &&
        this.activeBossSkill === 'none' &&
        this.stateTimer < 0.24 &&
        distToPlayer > this.stats.bodyRadius + 0.85
      ) {
        moveSpeed = this.isBoss ? 4.4 : 3.0;
      }
      if (this.stateTimer >= 0.2 && !this.attackHitFired) {
        this.attackHitFired = true;
        if (this.activeBossSkill === 'energy_wave') {
          const waveCfg = PHARAOH_BOSS_CONFIG.skills.energyWave;
          this.muzzleAnchor.getWorldPosition(_muzzleWorld);
          _targetWorld.set(
            _muzzleWorld.x + Math.sin(this.lockedSkillYaw) * waveCfg.range,
            _muzzleWorld.y,
            _muzzleWorld.z + Math.cos(this.lockedSkillYaw) * waveCfg.range,
          );
          onMonsterAttackHit({
            origin: _muzzleWorld.clone(),
            targetPos: _targetWorld.clone(),
            atk: this.atk,
            level: this.level,
            attackMult: waveCfg.damageMult,
            isBossSlam: false,
            isBossWave: true,
            isRanged: true,
            vfxColorHex: waveCfg.colorHex,
            projectileSpeed: waveCfg.speed,
          });
        } else if (this.activeBossSkill === 'aoe_slam') {
          const slamCfg = PHARAOH_BOSS_CONFIG.skills.aoeSlam;
          if (!playerProtected) {
            onMonsterAttackHit({
              origin: this.position.clone(),
              atk: this.atk,
              level: this.level,
              attackMult: slamCfg.damageMult,
              isBossSlam: true,
              isBossWave: false,
              aoeRadius: slamCfg.radius,
              isRanged: false,
              vfxColorHex: slamCfg.colorHex,
            });
          }
        } else {
          const reach = this.bossSlamMode ? this.stats.hitReach + 1.3 : this.stats.hitReach;
          if (!playerProtected && distToPlayer < reach) {
            if (isRanged) {
              this.muzzleAnchor.getWorldPosition(_muzzleWorld);
              _targetWorld.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
              onMonsterAttackHit({
                origin: _muzzleWorld.clone(),
                targetPos: _targetWorld.clone(),
                atk: this.atk,
                level: this.level,
                attackMult: this.bossSlamMode ? 1.4 : 1.0,
                isBossSlam: this.bossSlamMode,
                isRanged: true,
                vfxColorHex: this.stats.attackLightHex,
                projectileSpeed: this.stats.projectileSpeed ?? 18,
              });
            } else {
              onMonsterAttackHit({
                origin: this.position.clone(),
                atk: this.atk,
                level: this.level,
                attackMult: this.bossSlamMode ? 1.45 : 1.0,
                isBossSlam: this.bossSlamMode,
                isRanged: false,
                vfxColorHex: this.stats.attackLightHex,
              });
            }
          }
        }
      }
      if (this.stateTimer >= attackDur) {
        this.activeBossSkill = 'none';
        this.bossSlamMode = false;
        this.state = !playerProtected && distFromHome < this.stats.leashRange ? 'chase' : 'patrol';
        this.stateTimer = 0;
        this.attackCooldown = this.isBoss ? 1.25 : 1.05;
      }
    } else if (!playerProtected && distToPlayer < this.stats.aggroRange && distFromHome < this.stats.leashRange) {
      this.state = 'chase';
      let chaseDx = _toPlayer.x;
      let chaseDz = _toPlayer.z;
      if (this.isPharaohFloorBounded) {
        const playerOnDais = playerPos.z < -28.0 && Math.abs(playerPos.x) < 7.6;
        const monsterOnDais = this.position.z < -28.0 && Math.abs(this.position.x) < 7.6;
        const monsterAtDaisStairsX = Math.abs(this.position.x) <= 3.55;
        if (playerOnDais && !monsterOnDais && !monsterAtDaisStairsX) {
          const stairEntryX = THREE.MathUtils.clamp(playerPos.x, -2.7, 2.7);
          chaseDx = stairEntryX - this.position.x;
          chaseDz = -26.8 - this.position.z;
        } else if (!playerOnDais && monsterOnDais && !monsterAtDaisStairsX && playerPos.z > -26.8) {
          const stairExitX = THREE.MathUtils.clamp(playerPos.x, -2.7, 2.7);
          chaseDx = stairExitX - this.position.x;
          chaseDz = -27.2 - this.position.z;
        }
      }
      const rawChaseYaw = Math.atan2(chaseDx, chaseDz);
      desiredYaw = this.computeObstacleAvoidanceYaw(rawChaseYaw, colliders, this.stats.bodyRadius + 1.65);
      const stopChaseDist = isRanged
        ? this.stats.attackRange * 0.85
        : this.isBoss
          ? 3.1
          : 1.75;
      if (this.holdingRange && distToPlayer > stopChaseDist + 0.45) {
        this.holdingRange = false;
      } else if (!this.holdingRange && distToPlayer <= stopChaseDist) {
        this.holdingRange = true;
      }

      // Lv.60 Pharaoh Boss Skill 2 (linear Energy Wave at medium-long range)
      if (
        isPharaohBoss &&
        this.attackCooldown <= 0 &&
        this.bossSkill2Cd <= 0 &&
        distToPlayer >= 3.2 &&
        distToPlayer <= PHARAOH_BOSS_CONFIG.skills.energyWave.range * 0.92
      ) {
        this.state = 'windup';
        this.stateTimer = 0;
        this.holdingRange = true;
        this.activeBossSkill = 'energy_wave';
        this.bossSlamMode = false;
        this.bossSkill2Cd = PHARAOH_BOSS_CONFIG.skills.energyWave.cooldownSec;
        this.lockedSkillYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
      } else if (
        isPharaohBoss &&
        this.attackCooldown <= 0 &&
        this.bossSkill1Cd <= 0 &&
        distToPlayer <= PHARAOH_BOSS_CONFIG.skills.aoeSlam.radius * 0.92
      ) {
        // Lv.60 Pharaoh Boss Skill 1 (AoE Ground Slam)
        this.state = 'windup';
        this.stateTimer = 0;
        this.holdingRange = true;
        this.activeBossSkill = 'aoe_slam';
        this.bossSlamMode = true;
        this.bossSkill1Cd = PHARAOH_BOSS_CONFIG.skills.aoeSlam.cooldownSec;
      } else if (distToPlayer <= this.stats.attackRange && this.attackCooldown <= 0) {
        this.state = 'windup';
        this.stateTimer = 0;
        this.holdingRange = true;
        this.activeBossSkill = 'none';
        this.bossSlamMode = this.isBoss && this.attackCount % 3 === 2;
      } else if (!this.holdingRange) {
        moveSpeed = this.stats.moveSpeed;
      }
    } else {
      this.state = 'patrol';
      this.holdingRange = false;
      this.activeBossSkill = 'none';
      if (this.patrolPauseTimer > 0) {
        this.patrolPauseTimer = Math.max(0, this.patrolPauseTimer - dt);
        desiredYaw = this.patrolAngle;
        moveSpeed = 0;
      } else {
        if (!this.hasPatrolWaypoint) {
          this.pickNextPatrolWaypoint(colliders, portals, playableRadius);
          this.patrolWalkBudget = 4.0 + Math.random() * 2.8;
        }
        this.patrolWalkBudget -= dt;
        const wx = this.patrolWaypoint.x - this.position.x;
        const wz = this.patrolWaypoint.z - this.position.z;
        const wpDist = Math.hypot(wx, wz);
        if (wpDist < 0.58 || this.patrolWalkBudget <= 0) {
          this.hasPatrolWaypoint = false;
          this.patrolPauseTimer = 1.6 + Math.random() * 2.3;
          this.patrolAngle = this.yaw + (Math.random() - 0.5) * 0.55;
          desiredYaw = this.patrolAngle;
          moveSpeed = 0;
        } else {
          const rawYaw = Math.atan2(wx, wz);
          desiredYaw = this.computeObstacleAvoidanceYaw(rawYaw, colliders, this.stats.bodyRadius + 1.45);
          const yawErr = Math.abs(shortestAngleDiff(this.yaw, desiredYaw));
          const alignScale = THREE.MathUtils.clamp(Math.cos(yawErr * 0.85), 0.16, 1.0);
          const basePatrolSpeed = this.isBoss ? 1.55 : 1.32;
          moveSpeed = basePatrolSpeed * alignScale;
        }
      }
    }

    const isPatrolling = this.state === 'patrol';
    if (isPatrolling) {
      this.patrolMoveSpeed = THREE.MathUtils.damp(this.patrolMoveSpeed, moveSpeed, 6.8, dt);
      moveSpeed = this.patrolMoveSpeed;
    } else {
      this.patrolMoveSpeed = moveSpeed;
      this.patrolBlockedTime = 0;
    }

    const prevPosX = this.position.x;
    const prevPosZ = this.position.z;
    const yawRate =
      this.activeBossSkill === 'energy_wave'
        ? 11.0
        : isPatrolling
          ? 4.2
          : 8.5;
    this.yaw += shortestAngleDiff(this.yaw, desiredYaw) * Math.min(1, dt * yawRate);
    if (moveSpeed > 0.05) {
      this.position.x += Math.sin(this.yaw) * moveSpeed * dt;
      this.position.z += Math.cos(this.yaw) * moveSpeed * dt;
    }

    let patrolDeflected = this.resolveColliderCollisions(colliders, 3);
    const mRadius = this.stats.bodyRadius;

    if (sameFloor) {
      const pdx = this.position.x - playerPos.x;
      const pdz = this.position.z - playerPos.z;
      const pDist = Math.hypot(pdx, pdz);
      const minPlayerDist = mRadius + 0.52;
      if (pDist < minPlayerDist && pDist > 0.001) {
        const push = minPlayerDist - pDist;
        this.position.x += (pdx / pDist) * push * 0.3;
        this.position.z += (pdz / pDist) * push * 0.3;
      }
    }

    // Keep monsters safely outside every warp portal perimeter
    for (let i = 0; i < portals.length; i++) {
      const pr = portals[i];
      const kx = this.position.x - pr.x;
      const kz = this.position.z - pr.z;
      const kDist = Math.hypot(kx, kz);
      const minPortalDist = MONSTER_PORTAL_KEEP_OUT_RADIUS + mRadius;
      if (kDist < minPortalDist) {
        if (kDist > 0.001) {
          this.position.x = pr.x + (kx / kDist) * minPortalDist;
          this.position.z = pr.z + (kz / kDist) * minPortalDist;
        } else {
          this.position.x = this.homePos.x;
          this.position.z = this.homePos.z;
        }
        patrolDeflected = true;
      }
    }

    if (this.isPharaohFloorBounded) {
      if (this.clampToPharaohFloorBounds()) {
        patrolDeflected = true;
      }
    } else {
      const rDist = Math.hypot(this.position.x, this.position.z);
      const maxR = Math.max(18, playableRadius - 3.5);
      if (rDist > maxR) {
        const s = maxR / rDist;
        this.position.x *= s;
        this.position.z *= s;
        patrolDeflected = true;
      }
    }

    if (this.resolveColliderCollisions(colliders, 2)) {
      patrolDeflected = true;
    }

    if (isPatrolling) {
      const actualMoved = Math.hypot(this.position.x - prevPosX, this.position.z - prevPosZ);
      if (moveSpeed > 0.35 && actualMoved < moveSpeed * dt * 0.25) {
        this.patrolBlockedTime += dt;
      } else {
        this.patrolBlockedTime = Math.max(0, this.patrolBlockedTime - dt * 2.5);
      }
      if (patrolDeflected || this.patrolBlockedTime > 0.36) {
        this.patrolBlockedTime = 0;
        this.patrolPauseTimer = 0.75 + Math.random() * 0.65;
        this.pickNextPatrolWaypoint(colliders, portals, playableRadius, this.yaw);
      }
    }

    const targetGroundY = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
    this.position.y = THREE.MathUtils.damp(this.position.y, targetGroundY, targetGroundY > this.position.y ? 20 : 15, dt);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    this.smoothedSpeed = THREE.MathUtils.damp(this.smoothedSpeed, moveSpeed, 7.2, dt);
    this.applyMotionAndAttackVfx(dt, this.smoothedSpeed, windupDur, attackDur);
  }

  private applyMotionAndAttackVfx(
    dt: number,
    moveSpeed: number,
    windupDur: number,
    attackDur: number,
  ): void {
    const isWindup = this.state === 'windup';
    const isAttack = this.state === 'attack';
    const isHitstun = this.state === 'hitstun';
    const isRanged = this.stats.combatStyle === 'ranged';
    const arch = this.stats.archetype;

    const targetWalkAmp =
      isWindup || isAttack || isHitstun
        ? 0
        : THREE.MathUtils.clamp(moveSpeed / Math.max(2.0, this.stats.moveSpeed), 0, 1);
    this.walkAmp = THREE.MathUtils.damp(this.walkAmp, targetWalkAmp, 7.5, dt);

    if (this.walkAmp > 0.02) {
      // Stride cadence scales proportionally with ground speed for grounded footwork
      const strideRate = (this.isBoss ? 2.1 : 2.8) + moveSpeed * (this.isBoss ? 1.15 : 1.48);
      this.gaitPhase += dt * strideRate;
    }

    // Smooth AnimationMixer crossFade transitions with walk/idle hysteresis so clips never flicker
    if (this.mixer) {
      if (this.clipWalkActive) {
        if (moveSpeed < 0.16 || isWindup || isAttack || isHitstun) {
          this.clipWalkActive = false;
        }
      } else if (!isWindup && !isAttack && !isHitstun && moveSpeed > 0.34) {
        this.clipWalkActive = true;
      }
      const desiredClip: MonsterAnimClipState = isHitstun
        ? 'hit'
        : isWindup || isAttack
          ? 'attack'
          : this.clipWalkActive
            ? 'walk'
            : 'idle';
      this.crossFadeToClip(desiredClip, isHitstun ? 0.08 : isAttack ? 0.1 : 0.22);
      this.mixer.update(dt);
    }

    const isAnimatedByClip = Boolean(this.mixer && this.activeClipState);
    const motionMult = isAnimatedByClip ? 0.22 : this.isPharaohFloorBounded ? 1.35 : 1.0;

    // Gentle body motion (leg & arm articulation runs smoothly in vertex shader or mixer + procedural supplement)
    const smoothLift = 0.5 - 0.5 * Math.cos(this.gaitPhase * 2);
    const breath = Math.sin(this.animTime * 2.1);

    let targetHoverY = this.stats.hoverHeight;
    let groundPosX = 0;
    let groundPosY = 0;
    let groundPosZ = 0;
    let groundRotX = 0;
    let groundRotY = 0;
    let groundRotZ = 0;
    let centerRotX = 0;
    let centerRotY = 0;
    let centerRotZ = 0;

    if (!isWindup && !isAttack && !isHitstun) {
      if (arch === 'flyer') {
        targetHoverY += Math.sin(this.animTime * (5.2 + this.walkAmp * 2.8)) * 0.13 * motionMult;
        centerRotX = (0.06 + this.walkAmp * 0.14) * motionMult;
        centerRotZ = Math.sin(this.animTime * 1.9) * 0.05 * motionMult;
      } else if (arch === 'flyer_spirit') {
        targetHoverY += Math.sin(this.animTime * 2.6) * 0.14 * motionMult;
        centerRotX = (0.04 + this.walkAmp * 0.11) * motionMult;
        centerRotZ = Math.cos(this.animTime * 1.4) * 0.04 * motionMult;
      } else if (arch === 'serpent' || arch === 'worm_boss') {
        targetHoverY += smoothLift * 0.02 * this.walkAmp * motionMult;
        centerRotX = (0.025 * this.walkAmp + breath * 0.018) * motionMult;
      } else if (arch === 'arachnid') {
        targetHoverY += smoothLift * 0.015 * this.walkAmp * motionMult;
        centerRotX = 0.025 * this.walkAmp * motionMult;
      } else {
        // Breathing idle & natural swaying stride so models never look stiff
        const bounceScale = arch === 'quadruped_agile' || arch === 'quadruped_boss' ? 0.036 : 0.028;
        targetHoverY += (smoothLift * bounceScale * this.walkAmp + breath * 0.016 * (1 - this.walkAmp)) * motionMult;
        centerRotX = (0.045 * this.walkAmp + breath * 0.024 * (1 - this.walkAmp)) * motionMult;
        centerRotZ = Math.sin(this.gaitPhase) * 0.045 * this.walkAmp * motionMult;
        centerRotY =
          (Math.cos(this.gaitPhase) * 0.042 * this.walkAmp + Math.sin(this.animTime * 1.15) * 0.028 * (1 - this.walkAmp)) *
          motionMult;
      }
    }

    // Combat Windup / Attack / Hitstun Poses + VFX
    let swipeOpacity = 0;
    let swipeProgress = 0;
    let windupOpacity = 0;
    let windupScale = 1;
    let burstOpacity = 0;
    let burstScale = 1;
    let chargeOrbVisible = false;
    let chargeOrbScale = 0.01;
    let targetWindupShader = 0;
    let targetStrikeShader = 0;
    let targetHitRecoilShader = 0;

    if (isWindup) {
      const k = THREE.MathUtils.clamp(this.stateTimer / windupDur, 0, 1);
      const easeWindup = smoothstep01(0, 0.9, k);
      targetWindupShader = easeWindup;

      const isRight = this.attackSwingHand === 'right';
      const slam = this.bossSlamMode;

      windupOpacity = (0.28 + 0.52 * k) * (0.85 + 0.15 * Math.sin(this.animTime * 14));
      windupScale = 1.08 - 0.16 * easeWindup;

      if (isRanged) {
        centerRotX = (arch === 'worm_boss' ? -0.14 : -0.12) * easeWindup;
        groundPosZ = -0.18 * easeWindup;
        if (arch === 'flyer_spirit') {
          targetHoverY += 0.2 * easeWindup;
        }
        chargeOrbVisible = true;
        chargeOrbScale = 0.25 + 0.85 * smoothstep01(0.05, 0.92, k);
      } else if (arch === 'quadruped_heavy' || (arch === 'biped_colossus' && slam) || slam) {
        groundRotX = -0.12 * easeWindup;
        targetHoverY += (this.isBoss ? 0.22 : 0.14) * easeWindup;
        groundPosZ = -0.22 * easeWindup;
      } else if (arch === 'flyer') {
        targetHoverY += 0.36 * easeWindup;
        groundPosZ = -0.24 * easeWindup;
      } else if (arch === 'arachnid' || arch === 'serpent') {
        groundPosZ = -0.22 * easeWindup;
      } else {
        groundPosY = -this.stats.targetHeight * 0.04 * easeWindup;
        groundPosZ = -0.2 * easeWindup;
        centerRotY = (isRight ? -0.14 : 0.14) * easeWindup;
      }
    } else if (isAttack) {
      const p = THREE.MathUtils.clamp(this.stateTimer / attackDur, 0, 1);
      // Fast snap forward into strike peak around p = 0.34, then graceful recovery ease-out
      const strike =
        p < 0.34
          ? smoothstep01(0, 0.34, p)
          : Math.pow(Math.max(0, 1 - (p - 0.34) / 0.66), 1.35);
      targetStrikeShader = strike;

      const isRight = this.attackSwingHand === 'right';
      const slam = this.bossSlamMode;

      if (isRanged) {
        const releasePulse = Math.sin(Math.min(p * 2.1, 1) * Math.PI);
        groundPosZ = 0.28 * releasePulse;

        if (p < 0.36) {
          chargeOrbVisible = true;
          chargeOrbScale = 1.25 * (1 - p / 0.36);
        }
        if (p > 0.18 && p < 0.72) {
          const bt = (p - 0.18) / 0.54;
          burstOpacity = (1 - bt) * 0.85;
          burstScale = 0.7 + bt * (this.isBoss ? 4.2 : 2.1);
        }
      } else {
        const lungeDist = this.isBoss ? (slam ? 0.72 : 0.58) : 0.48;
        groundPosZ = lungeDist * strike;
        centerRotX = (slam ? 0.16 : 0.12) * strike;
        centerRotY = (slam ? 0 : isRight ? 0.16 : -0.16) * strike;

        if (arch === 'flyer') {
          targetHoverY -= 0.24 * strike;
        } else if (slam || arch === 'quadruped_heavy' || arch === 'biped_colossus') {
          groundRotX = 0.12 * strike;
          if (p > 0.22 && p < 0.8) {
            const bt = (p - 0.22) / 0.58;
            burstOpacity = (1 - bt) * (slam ? 0.92 : 0.65);
            burstScale = 0.75 + bt * (this.isBoss ? 5.2 : 2.6);
          }
        }

        if (p < 0.78) {
          const localT = p / 0.78;
          const arc = Math.sin(localT * Math.PI);
          swipeOpacity = arc * 0.94;
          swipeProgress = localT;

          this.swipeArcMesh.scale.setScalar(1);
          if (slam || arch === 'quadruped_heavy' || arch === 'biped_colossus') {
            this.swipeArcMesh.rotation.set(
              Math.PI * 0.48,
              isRight ? -0.42 : 0.42,
              isRight ? -0.68 : 0.68,
            );
          } else if (arch === 'arachnid' || arch === 'serpent') {
            this.swipeArcMesh.rotation.set(
              Math.PI * 0.48,
              isRight ? -0.25 : 0.25,
              isRight ? -0.35 : 0.35,
            );
          } else {
            this.swipeArcMesh.rotation.set(
              Math.PI * 0.48,
              isRight ? -0.36 : 0.36,
              isRight ? -0.14 : 0.14,
            );
            if (!isRight) {
              this.swipeArcMesh.rotation.z += Math.PI;
            }
          }
        }
      }
    } else if (isHitstun) {
      targetHitRecoilShader = 1.0;
      groundPosZ = -0.16;
    }

    // Smoothly blend shader kinematics uniforms so transitions between walk -> windup -> strike -> walk never pop
    this.windupAnim = THREE.MathUtils.damp(this.windupAnim, targetWindupShader, 18, dt);
    this.strikeAnim = THREE.MathUtils.damp(this.strikeAnim, targetStrikeShader, 22, dt);
    this.hitRecoilAnim = THREE.MathUtils.damp(this.hitRecoilAnim, targetHitRecoilShader, 20, dt);

    if (this.animUniforms) {
      this.animUniforms.uAnimTime.value = this.animTime;
      this.animUniforms.uWalkCycle.value = this.gaitPhase;
      this.animUniforms.uWalkAmp.value = this.walkAmp;
      this.animUniforms.uWindupAmt.value = this.windupAnim;
      this.animUniforms.uStrikeAmt.value = this.strikeAnim;
      this.animUniforms.uSlamMode.value = this.bossSlamMode ? 1 : 0;
      this.animUniforms.uSwingSide.value = this.attackSwingHand === 'right' ? 1 : -1;
      this.animUniforms.uHitRecoil.value = this.hitRecoilAnim;
    }

    // Apply smooth damped rigid transforms across pivots
    this.hoverPivot.position.y = THREE.MathUtils.damp(this.hoverPivot.position.y, targetHoverY, 12, dt);
    this.groundPivot.position.x = THREE.MathUtils.damp(this.groundPivot.position.x, groundPosX, 13, dt);
    this.groundPivot.position.y = THREE.MathUtils.damp(this.groundPivot.position.y, groundPosY, 13, dt);
    this.groundPivot.position.z = THREE.MathUtils.damp(this.groundPivot.position.z, groundPosZ, 15, dt);
    this.groundPivot.rotation.x = THREE.MathUtils.damp(this.groundPivot.rotation.x, groundRotX, 13, dt);
    this.groundPivot.rotation.y = THREE.MathUtils.damp(this.groundPivot.rotation.y, groundRotY, 13, dt);
    this.groundPivot.rotation.z = THREE.MathUtils.damp(this.groundPivot.rotation.z, groundRotZ, 13, dt);

    this.centerPivot.rotation.x = THREE.MathUtils.damp(this.centerPivot.rotation.x, centerRotX, 14, dt);
    this.centerPivot.rotation.y = THREE.MathUtils.damp(this.centerPivot.rotation.y, centerRotY, 13, dt);
    this.centerPivot.rotation.z = THREE.MathUtils.damp(this.centerPivot.rotation.z, centerRotZ, 13, dt);

    // Ensure group scale stays 1.0 uniformly when alive
    if (this.spawnFade < 1) {
      this.spawnFade = Math.min(1, this.spawnFade + dt * 3);
      this.group.scale.setScalar(this.spawnFade);
    }

    // Update Melee Swipe Crescent
    this.swipeMat.uniforms.uOpacity.value = swipeOpacity;
    this.swipeMat.uniforms.uProgress.value = swipeProgress;
    this.swipeMat.uniforms.uTime.value = this.animTime;
    this.swipeArcMesh.visible = swipeOpacity > 0.005;

    // Update Windup Telegraph Ring (uniform XZ scale on flat ring)
    this.windupRingMat.opacity = THREE.MathUtils.damp(this.windupRingMat.opacity, windupOpacity, 16, dt);
    this.windupRingMesh.visible = this.windupRingMat.opacity > 0.01;
    if (this.windupRingMesh.visible) {
      this.windupRingMesh.scale.setScalar(windupScale);
      this.windupRingMesh.rotation.z = this.animTime * 2.2;
    }

    // Update Attack Impact Ring
    this.attackBurstRingMat.opacity = burstOpacity;
    this.attackBurstRingMesh.visible = burstOpacity > 0.01;
    if (this.attackBurstRingMesh.visible) {
      this.attackBurstRingMesh.scale.setScalar(burstScale);
    }

    // Update Ranged Charge Orb (uniform sphere scale)
    this.chargeOrbGroup.visible = chargeOrbVisible || this.activeBossSkill === 'energy_wave';
    if (this.chargeOrbGroup.visible) {
      const s =
        this.activeBossSkill === 'energy_wave'
          ? isWindup
            ? 0.45 + 1.15 * smoothstep01(0, windupDur, this.stateTimer)
            : 1.5 * Math.max(0, 1 - this.stateTimer / Math.max(0.2, attackDur * 0.45))
          : chargeOrbScale;
      this.chargeOrbGroup.scale.setScalar(Math.max(0.01, s));
      const pulse = 0.8 + 0.25 * Math.sin(this.animTime * 22);
      this.chargeHaloMat.opacity = 0.55 * pulse;
    }

    // Update Lv.60 Pharaoh Boss Skill 1 & Skill 2 Floor Telegraphs
    if (this.bossSlamTelegraphMesh && this.bossSlamTelegraphMat) {
      if (isWindup && this.activeBossSkill === 'aoe_slam') {
        const k = THREE.MathUtils.clamp(this.stateTimer / Math.max(0.1, windupDur), 0, 1);
        this.bossSlamTelegraphMesh.visible = true;
        this.bossSlamTelegraphMesh.scale.setScalar(0.32 + 0.68 * smoothstep01(0, 0.92, k));
        this.bossSlamTelegraphMat.opacity = 0.28 + 0.48 * Math.abs(Math.sin(this.animTime * 10));
      } else {
        this.bossSlamTelegraphMesh.visible = false;
        this.bossSlamTelegraphMat.opacity = 0;
      }
    }

    if (this.bossWaveTelegraphMesh && this.bossWaveTelegraphMat) {
      if (isWindup && this.activeBossSkill === 'energy_wave') {
        const k = THREE.MathUtils.clamp(this.stateTimer / Math.max(0.1, windupDur), 0, 1);
        this.bossWaveTelegraphMesh.visible = true;
        this.bossWaveTelegraphMesh.scale.set(0.85 + 0.2 * k, 1, 0.25 + 0.75 * smoothstep01(0, 0.75, k));
        this.bossWaveTelegraphMat.opacity = 0.26 + 0.44 * Math.abs(Math.sin(this.animTime * 13));
      } else {
        this.bossWaveTelegraphMesh.visible = false;
        this.bossWaveTelegraphMat.opacity = 0;
      }
    }
  }

  public dispose(): void {
    if (this.mixer && this.mixerRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixerRoot);
    }
    this.mixer = null;
    this.mixerRoot = null;
    this.clipActions = {};
    if (this.glbReadyUnsub) {
      this.glbReadyUnsub();
      this.glbReadyUnsub = null;
    }
    if (this.glbFailUnsub) {
      this.glbFailUnsub();
      this.glbFailUnsub = null;
    }
    this.disposables.forEach((d) => d.dispose());
    this.disposables.length = 0;
  }
}
