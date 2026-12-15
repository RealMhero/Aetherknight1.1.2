import * as THREE from 'three';
import type { PortalDef } from '../mapData';
import type { QualityLevel } from '../settings';

export interface WorldCollider {
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY?: number;
}

export interface WalkablePlatform {
  kind: 'cylinder' | 'box';
  x: number;
  z: number;
  topY: number;
  radius?: number;
  halfW?: number;
  halfD?: number;
  cosYaw?: number;
  sinYaw?: number;
  slopeZ?: {
    zStart: number;
    yStart: number;
    zEnd: number;
    yEnd: number;
  };
}

export interface InteractiveCrystal {
  group: THREE.Group;
  crystalMesh: THREE.Mesh;
  light: THREE.PointLight | null;
  position: THREE.Vector3;
  hitVelocity: number;
  hitFlash: number;
  baseY: number;
}

export interface PortalRuntime {
  def: PortalDef;
  position: THREE.Vector3;
  group: THREE.Group;
}

export interface MiningOreRuntime {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  group: THREE.Group;
  crystals: THREE.Mesh[];
  haloRing: THREE.Mesh;
  hitFlash: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface FantasyWorld {
  colliders: WorldCollider[];
  crystals: InteractiveCrystal[];
  portals: PortalRuntime[];
  miningOres: MiningOreRuntime[];
  skyMaterial: THREE.ShaderMaterial;
  surfaceHeightAt: (x: number, z: number, currentFootY?: number) => number;
  spawnPunchSparks: (origin: THREE.Vector3, dir: THREE.Vector3, count?: number, tintHex?: number) => void;
  spawnSlamShockwave: (origin: THREE.Vector3, tintHex?: number) => void;
  update: (dt: number, elapsed: number, freezeScenery?: boolean, playerPos?: THREE.Vector3) => void;
  setQuality: (quality: QualityLevel) => void;
  setAtmosphere: (mode: 'day' | 'twilight') => void;
  dispose: () => void;
}

export type TrackDisposableFn = <T extends { dispose: () => void }>(item: T) => T;

export function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
