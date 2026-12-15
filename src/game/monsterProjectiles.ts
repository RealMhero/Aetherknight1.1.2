import * as THREE from 'three';

export interface MonsterProjectileSpawnParams {
  origin: THREE.Vector3;
  targetPos: THREE.Vector3;
  speed: number;
  colorHex: number;
  isBoss: boolean;
  isSlam: boolean;
  isBossWave?: boolean;
  hitRadius?: number;
  onImpact?: (impactPos: THREE.Vector3, travelDir: THREE.Vector3) => void;
}

interface ActiveMonsterProjectile {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  waveWingMat?: THREE.MeshBasicMaterial;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  dir: THREE.Vector3;
  colorHex: number;
  isBoss: boolean;
  isSlam: boolean;
  isBossWave: boolean;
  hitPlayerFired: boolean;
  hitRadius: number;
  remainingDist: number;
  age: number;
  maxAge: number;
  sparkTimer: number;
  onImpact?: (impactPos: THREE.Vector3, travelDir: THREE.Vector3) => void;
}

const _delta = new THREE.Vector3();
const _trailDir = new THREE.Vector3();

export class MonsterProjectileManager {
  private readonly scene: THREE.Scene;
  private readonly coreGeo: THREE.SphereGeometry;
  private readonly haloGeo: THREE.SphereGeometry;
  private readonly ringGeo: THREE.TorusGeometry;
  private readonly waveArcGeo: THREE.TorusGeometry;
  private readonly active: ActiveMonsterProjectile[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.coreGeo = new THREE.SphereGeometry(0.18, 12, 10);
    this.haloGeo = new THREE.SphereGeometry(0.36, 12, 10);
    this.ringGeo = new THREE.TorusGeometry(0.34, 0.045, 8, 22);
    this.waveArcGeo = new THREE.TorusGeometry(1.15, 0.14, 10, 26, Math.PI * 0.92);
  }

  public spawn(params: MonsterProjectileSpawnParams): void {
    const isWave = Boolean(params.isBossWave);
    const scale = isWave ? 1.55 : params.isBoss ? 1.65 : 1.0;

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: params.colorHex,
      transparent: true,
      opacity: isWave ? 0.72 : 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: params.colorHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const coreMesh = new THREE.Mesh(this.coreGeo, coreMat);
    const haloMesh = new THREE.Mesh(this.haloGeo, haloMat);
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);

    const group = new THREE.Group();
    group.scale.setScalar(scale);
    group.position.copy(params.origin);
    group.add(haloMesh, coreMesh, ringMesh);

    let waveWingMat: THREE.MeshBasicMaterial | undefined;
    if (isWave) {
      waveWingMat = new THREE.MeshBasicMaterial({
        color: params.colorHex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const waveWing = new THREE.Mesh(this.waveArcGeo, waveWingMat);
      waveWing.rotation.x = Math.PI * 0.5;
      waveWing.rotation.z = -Math.PI * 0.46;
      group.add(waveWing);
    }

    this.scene.add(group);

    _delta.copy(params.targetPos).sub(params.origin);
    const totalDist = Math.max(0.5, _delta.length());
    const dir = _delta.clone().divideScalar(totalDist);
    const speed = Math.max(8, params.speed);

    group.lookAt(params.targetPos);

    this.active.push({
      group,
      ringMesh,
      coreMat,
      haloMat,
      ringMat,
      waveWingMat,
      position: params.origin.clone(),
      velocity: dir.clone().multiplyScalar(speed),
      dir,
      colorHex: params.colorHex,
      isBoss: params.isBoss,
      isSlam: params.isSlam,
      isBossWave: isWave,
      hitPlayerFired: false,
      hitRadius: params.hitRadius ?? (isWave ? 1.65 : params.isBoss ? 1.25 : 0.85),
      remainingDist: totalDist,
      age: 0,
      maxAge: totalDist / speed + 0.35,
      sparkTimer: 0,
      onImpact: params.onImpact,
    });
  }

  public update(
    dt: number,
    playerCenterPos: THREE.Vector3,
    spawnTrailSparks: (pos: THREE.Vector3, dir: THREE.Vector3, count: number, colorHex: number) => void,
    spawnBurstSparks: (pos: THREE.Vector3, dir: THREE.Vector3, count: number, colorHex: number) => void,
    spawnShockwave?: (pos: THREE.Vector3, colorHex: number) => void,
  ): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.age += dt;
      const stepDist = p.velocity.length() * dt;
      p.position.addScaledVector(p.velocity, dt);
      p.remainingDist -= stepDist;

      p.group.position.copy(p.position);
      p.ringMesh.rotation.z += dt * 11;
      p.ringMesh.rotation.x = Math.sin(p.age * 9) * 0.45;

      // Trailing sparks along flight path
      p.sparkTimer += dt;
      if (p.sparkTimer >= (p.isBossWave ? 0.025 : 0.045)) {
        p.sparkTimer = 0;
        _trailDir.copy(p.dir).negate();
        spawnTrailSparks(p.position, _trailDir, p.isBossWave ? 5 : p.isBoss ? 3 : 2, p.colorHex);
      }

      const distToPlayer = p.position.distanceTo(playerCenterPos);
      if (p.isBossWave) {
        if (!p.hitPlayerFired && distToPlayer <= p.hitRadius) {
          p.hitPlayerFired = true;
          spawnBurstSparks(p.position, p.dir, 20, p.colorHex);
          spawnShockwave?.(p.position, p.colorHex);
          p.onImpact?.(p.position, p.dir);
        }
        if (p.remainingDist <= 0 || p.age >= p.maxAge) {
          spawnBurstSparks(p.position, p.dir, 14, p.colorHex);
          this.removeProjectileAt(i);
        }
        continue;
      }

      const hitTarget = distToPlayer <= p.hitRadius || p.remainingDist <= 0 || p.age >= p.maxAge;

      if (hitTarget) {
        spawnBurstSparks(p.position, p.dir, p.isBoss ? 18 : 11, p.colorHex);
        if ((p.isBoss || p.isSlam) && spawnShockwave) {
          spawnShockwave(p.position, p.colorHex);
        }
        p.onImpact?.(p.position, p.dir);
        this.removeProjectileAt(i);
      }
    }
  }

  private removeProjectileAt(idx: number): void {
    const p = this.active[idx];
    this.scene.remove(p.group);
    p.coreMat.dispose();
    p.haloMat.dispose();
    p.ringMat.dispose();
    p.waveWingMat?.dispose();
    this.active.splice(idx, 1);
  }

  public clear(): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      this.removeProjectileAt(i);
    }
  }

  public dispose(): void {
    this.clear();
    this.coreGeo.dispose();
    this.haloGeo.dispose();
    this.ringGeo.dispose();
    this.waveArcGeo.dispose();
  }
}
