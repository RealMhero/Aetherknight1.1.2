import * as THREE from 'three';
import type { SkillKitId, SkillSlot } from '../skills';

export type CharacterLocomotionState = 'idle' | 'walk' | 'run';
export type WeaponMode = 'sword' | 'bow' | 'orb';

export interface AttackImpactEvent {
  worldOrigin: THREE.Vector3;
  forwardDir: THREE.Vector3;
  comboStep: number;
  isShieldBash: boolean;
  weapon: WeaponMode;
  isAerialVolley?: boolean;
  volleyShotIndex?: number;
  isSlideCombo?: boolean;
  handOrigin?: THREE.Vector3;
  secondaryHandOrigin?: THREE.Vector3;
}

export interface SkillEvent {
  kit: SkillKitId;
  slot: SkillSlot;
  beat: string;
  worldOrigin: THREE.Vector3;
  forwardDir: THREE.Vector3;
  beatIndex?: number;
  skillId?: string;
  skillSlotIndex?: number;
  vfxPreset?: string;
}

export interface CharacterRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  waist: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftWrist: THREE.Group;
  leftFingers: THREE.Group;
  leftThumb: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightWrist: THREE.Group;
  rightFingers: THREE.Group;
  rightThumb: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  leftTasset: THREE.Group;
  rightTasset: THREE.Group;
  capeUpper: THREE.Group;
  capeMid: THREE.Group;
  capeLower: THREE.Group;
  swordGroup: THREE.Group;
  leftSwordGroup: THREE.Group;
  sSwordMount: THREE.Group;
  leftSeraphSwordMount: THREE.Group;
  shieldGroup: THREE.Group;
  bowGroup: THREE.Group;
  seraphBowMount: THREE.Group;
  bowGripAuraGroup: THREE.Group;
  bowGripRingMesh: THREE.Mesh;
  quiverGroup: THREE.Group;
  nockedArrow: THREE.Group;
  bowStringTop: THREE.Mesh;
  bowStringBottom: THREE.Mesh;
  orbGroup: THREE.Group;
  leftOrbGroup: THREE.Group;
  seraphOrbMount: THREE.Group;
  leftSeraphOrbMount: THREE.Group;
  orbTipAuraGroup: THREE.Group;
  leftOrbTipAuraGroup: THREE.Group;
  slashTrailMesh: THREE.Mesh;
  leftSlashTrailMesh: THREE.Mesh;
  bashTrailMesh: THREE.Mesh;
  slashLight: THREE.PointLight;
  leftWingRoot: THREE.Group;
  leftWingMid: THREE.Group;
  leftWingTip: THREE.Group;
  rightWingRoot: THREE.Group;
  rightWingMid: THREE.Group;
  rightWingTip: THREE.Group;
  auraGroup: THREE.Group;
  auraVeilMesh: THREE.Mesh;
  auraRuneMesh: THREE.Mesh;
  transformBeamMesh: THREE.Mesh;
  auraParticles: THREE.Points;
  bodyElectricGroup: THREE.Group;
  upgradeSwordAuraGroup: THREE.Group;
  leftUpgradeSwordAuraGroup: THREE.Group;
  upgradeBowAuraGroup: THREE.Group;
  upgradeOrbAuraGroup: THREE.Group;
  leftUpgradeOrbAuraGroup: THREE.Group;
  handLightningRightGroup: THREE.Group;
  handLightningLeftGroup: THREE.Group;
  orbHandLightningRightGroup: THREE.Group;
  orbHandLightningLeftGroup: THREE.Group;
  baseSwordLightningGroup: THREE.Group;
  leftBaseSwordLightningGroup: THREE.Group;
  baseBowLightningGroup: THREE.Group;
  baseOrbLightningGroup: THREE.Group;
  leftBaseOrbLightningGroup: THREE.Group;
  butterflyRoot: THREE.Group;
  butterflyMotion: THREE.Group;
  butterflyLeftWing: THREE.Group;
  butterflyRightWing: THREE.Group;
  butterflyWhiteAura: THREE.Mesh;
  butterflyOrangeAura: THREE.Mesh;
  butterflyMotes: THREE.Points;
}

export interface LightningRibbonSlot {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  positions: Float32Array;
  segCount: number;
  phaseOffset: number;
  speed: number;
  radius: number;
  width: number;
  isWhite: boolean;
}

export interface CircleLightningSlot {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  positions: Float32Array;
  segCount: number;
  phaseOffset: number;
  speed: number;
  radius: number;
  width: number;
  isWhite: boolean;
}

export interface BodyElectricSlot {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicMaterial;
  positions: Float32Array;
  segCount: number;
  phaseOffset: number;
  speed: number;
  baseRadius: number;
  minY: number;
  maxY: number;
  turns: number;
  width: number;
  isCore: boolean;
}

export interface WeaponMaterialPaletteRefs {
  swordBladeMat: THREE.MeshStandardMaterial;
  swordGuardMat: THREE.MeshStandardMaterial;
  shieldBodyMat: THREE.MeshStandardMaterial;
  bowStaveMat: THREE.MeshStandardMaterial;
  bowTrimMat: THREE.MeshStandardMaterial;
}

export interface CharacterBuildResult {
  rig: CharacterRig;
  baseSwordMeshes: THREE.Object3D[];
  leftBaseSwordMeshes: THREE.Object3D[];
  seraphicSwordMeshes: THREE.Object3D[];
  seraphicProceduralSwordMeshes: THREE.Object3D[];
  baseBowMeshes: THREE.Object3D[];
  seraphicBowMeshes: THREE.Object3D[];
  seraphicProceduralBowMeshes: THREE.Object3D[];
  baseOrbMeshes: THREE.Object3D[];
  seraphicOrbMeshes: THREE.Object3D[];
  leftSeraphicOrbMeshes: THREE.Object3D[];
  seraphicProceduralOrbMeshes: THREE.Object3D[];
  leftSeraphicProceduralOrbMeshes: THREE.Object3D[];
  lightningRibbons: LightningRibbonSlot[];
  circleLightningRibbons: CircleLightningSlot[];
  handLightningRightSlots: CircleLightningSlot[];
  handLightningLeftSlots: CircleLightningSlot[];
  orbHandLightningRightSlots: CircleLightningSlot[];
  orbHandLightningLeftSlots: CircleLightningSlot[];
  baseSwordLightningSlots: LightningRibbonSlot[];
  leftBaseSwordLightningSlots: LightningRibbonSlot[];
  baseBowLightningSlots: CircleLightningSlot[];
  baseOrbLightningSlots: CircleLightningSlot[];
  leftBaseOrbLightningSlots: CircleLightningSlot[];
  seraphOrbLightningSlots: CircleLightningSlot[];
  leftSeraphOrbLightningSlots: CircleLightningSlot[];
  bodyElectricSlots: BodyElectricSlot[];
  bladeAuraMat: THREE.ShaderMaterial;
  upgradeSwordAuraMat: THREE.ShaderMaterial;
  upgradeBowAuraMat: THREE.ShaderMaterial;
  upgradeOrbAuraMat: THREE.ShaderMaterial;
  gripRingMat: THREE.ShaderMaterial;
  baseBowRingMat: THREE.ShaderMaterial;
  baseOrbRingMat: THREE.ShaderMaterial;
  orbSeraphRingMat: THREE.ShaderMaterial;
  bowStringMat: THREE.MeshStandardMaterial;
  weaponMaterials: WeaponMaterialPaletteRefs;
  featherWindUniforms: {
    uTime: { value: number };
    uWingFlow: { value: number };
  };
  auraParticlePhases: Float32Array;
  auraParticleRadii: Float32Array;
  auraParticleSpeeds: Float32Array;
  auraParticlePositions: Float32Array;
  butterflyMotePositions: Float32Array;
  slashCrescentGeo: THREE.BufferGeometry;
  spinCrescentGeo: THREE.BufferGeometry;
  disposables: Array<{ dispose: () => void }>;
}

export function smoothEnvelope(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

// Reusable math scratch instances to avoid per-frame allocations
export const _tmpVec = new THREE.Vector3();
export const _tmpDir = new THREE.Vector3();
export const _tmpHandOrigin = new THREE.Vector3();
export const _tmpHandOrigin2 = new THREE.Vector3();
export const _strTop = new THREE.Vector3(0, 0.66, -0.25);
export const _strBot = new THREE.Vector3(0, -0.66, -0.25);
export const _strNock = new THREE.Vector3();
export const _strDiff = new THREE.Vector3();
export const _yAxis = new THREE.Vector3(0, 1, 0);
export const _ikTarget = new THREE.Vector3();
export const _ikPole = new THREE.Vector3();
export const _ikU = new THREE.Vector3();
export const _ikN = new THREE.Vector3();
export const _ikElbow = new THREE.Vector3();
export const _ikDirUpper = new THREE.Vector3();
export const _ikDirFore = new THREE.Vector3();
export const _ikX = new THREE.Vector3();
export const _ikY = new THREE.Vector3();
export const _ikZ = new THREE.Vector3();
export const _ikMat = new THREE.Matrix4();
export const _ikQuat = new THREE.Quaternion();
export const _baseRightQuat = new THREE.Quaternion();
export const _tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
export const _nockWorldMat = new THREE.Matrix4();
export const _nockWorldQuat = new THREE.Quaternion();
