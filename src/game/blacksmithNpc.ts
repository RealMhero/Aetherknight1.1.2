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
import type { ProceduralTexturePack } from './textures';

interface CachedNpcPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

let cachedNpcPart: CachedNpcPart | null = null;
let loadNpcPromise: Promise<CachedNpcPart | null> | null = null;
const npcReadyListeners = new Set<() => void>();

export function getCachedBlacksmithNpcAsset(): CachedNpcPart | null {
  return cachedNpcPart;
}

export function onBlacksmithNpcModelReady(listener: () => void): () => void {
  if (cachedNpcPart) {
    listener();
    return () => {};
  }
  npcReadyListeners.add(listener);
  return () => {
    npcReadyListeners.delete(listener);
  };
}

export async function preloadBlacksmithNpcModel(
  onProgress?: (pctFraction: number, label: string) => void,
  onBytes?: (url: string, loaded: number, total: number, meta?: AssetFetchMeta) => void,
): Promise<CachedNpcPart | null> {
  if (cachedNpcPart) {
    const known = getKnownModelBytes('/models/npc1-v1.glb');
    onBytes?.('/models/npc1-v1.glb', known, known, { fromCache: true });
    onProgress?.(1, 'โหลดช่างตีเหล็กประจำหมู่บ้านเรียบร้อย');
    return cachedNpcPart;
  }
  if (loadNpcPromise) return loadNpcPromise;

  const loader = new GLTFLoader();
  loadNpcPromise = (async () => {
    const buffer = await fetchArrayBufferWithProgress('/models/npc1-v1.glb', (loaded, total, meta) => {
      onBytes?.('/models/npc1-v1.glb', loaded, total, meta);
    });
    const gltf = await parseGlbArrayBuffer(loader, buffer);
    let found: CachedNpcPart | null = null;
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
        metalness: srcMat?.metalness ?? 0.25,
        roughness: srcMat?.roughness ?? 0.58,
        envMapIntensity: 0.95,
        side: THREE.DoubleSide,
      });
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = 8;
        mat.map.needsUpdate = true;
      }
      const geo = mesh.geometry;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      found = { geometry: geo, material: mat };
    });

    cachedNpcPart = found;
    onProgress?.(1, 'กำลังโหลดช่างตีเหล็กประจำหมู่บ้าน (npc1-v1)...');
    for (const cb of [...npcReadyListeners]) {
      npcReadyListeners.delete(cb);
      cb();
    }
    return cachedNpcPart;
  })().catch((err) => {
    loadNpcPromise = null;
    const reason = err instanceof Error ? err.message : 'ไม่สามารถโหลดโมเดลช่างตีเหล็กได้';
    reportAssetFailure({
      logicalPath: '/models/npc1-v1.glb',
      fileName: 'npc1-v1.glb',
      url: '/models/npc1-v1.glb',
      category: 'model',
      reason,
    });
    console.warn('Failed to load npc1-v1.glb:', err);
    return null;
  });

  return loadNpcPromise;
}

export class BlacksmithNpc {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  private readonly modelHolder = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private unsubReady: (() => void) | null = null;
  private npcMesh: THREE.Mesh | null = null;
  private elapsed = 0;

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTexturePack,
    x: number,
    y: number,
    z: number,
    rotY = 0.45,
  ) {
    this.position.set(x, y, z);
    this.group.position.copy(this.position);
    this.group.rotation.y = rotY;
    this.group.name = 'BlacksmithNpc';
    this.group.add(this.modelHolder);

    // Contact shadow disc
    const shadowGeo = new THREE.PlaneGeometry(1.4, 1.4);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.03;
    this.group.add(shadowMesh);
    this.disposables.push(shadowGeo, shadowMat);

    // Floating Nameplate (3805.png auto-fit banner)
    const banner = createBannerNameplateTexture({
      text: 'ช่างตีเหล็ก',
      subtitle: 'สกัดหิน & ตีบวกอุปกรณ์ [E]',
      variant: 'npc',
      accentHex: '#fbbf24',
    });
    const labelMat = new THREE.SpriteMaterial({
      map: banner.texture,
      transparent: true,
      depthWrite: false,
    });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.position.set(0, 2.42, 0);
    labelSprite.scale.set(banner.worldWidth * 0.72, banner.worldHeight * 0.72, 1);
    this.group.add(labelSprite);
    this.disposables.push({ dispose: banner.dispose }, labelMat);

    // Warm forge lantern glow beside NPC
    const orbGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const orbMesh = new THREE.Mesh(orbGeo, orbMat);
    orbMesh.position.set(0, 2.02, 0);
    this.group.add(orbMesh);
    this.disposables.push(orbGeo, orbMat);

    scene.add(this.group);

    if (cachedNpcPart) {
      this.attachGlbMesh(cachedNpcPart);
    } else {
      void preloadBlacksmithNpcModel();
      this.unsubReady = onBlacksmithNpcModelReady(() => {
        if (cachedNpcPart) this.attachGlbMesh(cachedNpcPart);
      });
    }
  }

  private attachGlbMesh(part: CachedNpcPart): void {
    if (this.npcMesh) return;
    const mat = part.material.clone();
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const bb = part.geometry.boundingBox;
    const rawHeight = bb ? Math.max(0.2, bb.max.y - bb.min.y) : 1.903;
    const scale = 1.88 / rawHeight;
    const minY = bb ? bb.min.y : -0.952;
    mesh.scale.setScalar(scale);
    mesh.position.y = -minY * scale;
    this.npcMesh = mesh;
    this.modelHolder.add(mesh);
    this.disposables.push(mat);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const breathe = 1 + Math.sin(this.elapsed * 2.1) * 0.008;
    this.modelHolder.scale.setScalar(breathe);
    this.modelHolder.rotation.y = Math.sin(this.elapsed * 0.9) * 0.055;
  }

  public dispose(): void {
    this.unsubReady?.();
    this.unsubReady = null;
    this.group.removeFromParent();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
