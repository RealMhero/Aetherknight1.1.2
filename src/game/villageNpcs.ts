import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAssetFileName, reportAssetFailure } from '../config/assetManifest';
import {
  type AssetFetchMeta,
  fetchArrayBufferWithProgress,
  getKnownModelBytes,
  parseGlbArrayBuffer,
} from './assetDownloader';
import { createBannerNameplateTexture } from './nameplateRenderer';
import type { ProceduralTexturePack } from './textures';

export type VillageNpcKind = 'shopkeeper' | 'skill_master' | 'village_chief';

interface CachedNpcModel {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  scale: number;
  offsetY: number;
}

interface VillageNpcSpec {
  kind: VillageNpcKind;
  url: string;
  label: string;
  title: string;
  subtitle: string;
  interactive: boolean;
  borderHex: string;
  subtitleColor: string;
  orbHex: number | null;
}

const NPC_SPECS: Record<VillageNpcKind, VillageNpcSpec> = {
  shopkeeper: {
    kind: 'shopkeeper',
    url: '/models/npc2-v1.glb',
    label: 'NPC ร้านขายของ (npc2-v1)',
    title: 'ร้านขายของจิปาถะ',
    subtitle: 'กด [E] หรือแตะเพื่อซื้อขาย',
    interactive: true,
    borderHex: '#38bdf8',
    subtitleColor: '#7dd3fc',
    orbHex: 0x38bdf8,
  },
  skill_master: {
    kind: 'skill_master',
    url: '/models/npc3-v1.glb',
    label: 'NPC มาสเตอร์สกิล (npc3-v1)',
    title: 'มาสเตอร์สกิล',
    subtitle: 'กด [E] หรือแตะเพื่อเรียนสกิล',
    interactive: true,
    borderHex: '#c084fc',
    subtitleColor: '#e9d5ff',
    orbHex: 0xc084fc,
  },
  village_chief: {
    kind: 'village_chief',
    url: '/models/npc4-v1.glb',
    label: 'NPC หัวหน้าหมู่บ้าน (npc4-v1)',
    title: 'หัวหน้าหมู่บ้าน',
    subtitle: 'ปิดปรับปรุงชั่วคราว',
    interactive: false,
    borderHex: '#64748b',
    subtitleColor: '#94a3b8',
    orbHex: null,
  },
};

const cachedNpcModels: Partial<Record<VillageNpcKind, CachedNpcModel>> = {};
let loadAllPromise: Promise<void> | null = null;
const readyListeners = new Set<() => void>();

export function onVillageNpcModelsReady(listener: () => void): () => void {
  if (
    cachedNpcModels.shopkeeper &&
    cachedNpcModels.skill_master &&
    cachedNpcModels.village_chief
  ) {
    listener();
    return () => {};
  }
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export async function preloadVillageNpcModels(
  onProgress?: (pctFraction: number, label: string) => void,
  onBytes?: (url: string, loaded: number, total: number, meta?: AssetFetchMeta) => void,
): Promise<void> {
  const kinds: VillageNpcKind[] = ['shopkeeper', 'skill_master', 'village_chief'];
  if (kinds.every((k) => cachedNpcModels[k])) {
    for (const k of kinds) {
      const url = NPC_SPECS[k].url;
      const b = getKnownModelBytes(url);
      onBytes?.(url, b, b, { fromCache: true });
    }
    onProgress?.(1, 'โหลด NPC ประจำหมู่บ้านเรียบร้อย');
    return;
  }
  if (loadAllPromise) return loadAllPromise;

  const loader = new GLTFLoader();
  let completed = 0;

  loadAllPromise = (async () => {
    await Promise.all(
      kinds.map(async (kind) => {
        const spec = NPC_SPECS[kind];
        try {
          const buffer = await fetchArrayBufferWithProgress(spec.url, (loaded, total, meta) => {
            onBytes?.(spec.url, loaded, total, meta);
          });
          const gltf = await parseGlbArrayBuffer(loader, buffer);
          let found: CachedNpcModel | null = null;
          gltf.scene.traverse((obj) => {
            if (found || !(obj as THREE.Mesh).isMesh) return;
            const mesh = obj as THREE.Mesh;
            const srcMat = (
              Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
            ) as THREE.MeshStandardMaterial;
            const mat = new THREE.MeshStandardMaterial({
              map: srcMat?.map ?? null,
              normalMap: srcMat?.normalMap ?? null,
              roughnessMap: srcMat?.roughnessMap ?? null,
              metalnessMap: srcMat?.metalnessMap ?? null,
              color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
              metalness: srcMat?.metalness ?? 0.22,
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
            const bb = geo.boundingBox;
            const rawHeight = bb ? Math.max(0.2, bb.max.y - bb.min.y) : 1.903;
            const scale = 1.86 / rawHeight;
            const minY = bb ? bb.min.y : -0.952;
            const offsetY = -minY * scale;
            found = { geometry: geo, material: mat, scale, offsetY };
          });
          if (found) {
            cachedNpcModels[kind] = found;
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : `ไม่สามารถโหลด ${spec.url} ได้`;
          reportAssetFailure({
            logicalPath: spec.url,
            fileName: getAssetFileName(spec.url),
            url: spec.url,
            category: 'model',
            reason,
          });
          console.warn(`Failed to load ${spec.url}:`, err);
        } finally {
          completed += 1;
          onProgress?.(completed / kinds.length, `กำลังโหลด ${spec.label}...`);
        }
      }),
    );

    for (const cb of [...readyListeners]) {
      readyListeners.delete(cb);
      cb();
    }
  })().catch((err) => {
    loadAllPromise = null;
    console.warn('Village NPC preload error:', err);
  });

  return loadAllPromise;
}

export class VillageNpc {
  public readonly kind: VillageNpcKind;
  public readonly interactive: boolean;
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  private readonly modelHolder = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private unsubReady: (() => void) | null = null;
  private npcMesh: THREE.Mesh | null = null;
  private elapsed: number;

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTexturePack,
    kind: VillageNpcKind,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ) {
    const spec = NPC_SPECS[kind];
    this.kind = kind;
    this.interactive = spec.interactive;
    this.elapsed = kind === 'shopkeeper' ? 0.5 : kind === 'skill_master' ? 1.7 : 3.1;

    this.position.set(x, y, z);
    this.group.position.copy(this.position);
    this.group.rotation.y = rotY;
    this.group.name = `VillageNpc_${kind}`;
    this.group.add(this.modelHolder);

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

    const npcBanner = createBannerNameplateTexture({
      text: spec.title,
      subtitle: spec.subtitle,
      variant: 'npc',
      accentHex: spec.subtitleColor,
    });
    const labelMat = new THREE.SpriteMaterial({
      map: npcBanner.texture,
      transparent: true,
      depthWrite: false,
    });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.position.set(0, 2.4, 0);
    labelSprite.scale.set(npcBanner.worldWidth * 0.72, npcBanner.worldHeight * 0.72, 1);
    this.group.add(labelSprite);
    this.disposables.push({ dispose: npcBanner.dispose }, labelMat);

    if (spec.orbHex !== null) {
      const orbGeo = new THREE.SphereGeometry(0.11, 10, 8);
      const orbMat = new THREE.MeshBasicMaterial({
        color: spec.orbHex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const orbMesh = new THREE.Mesh(orbGeo, orbMat);
      orbMesh.position.set(0, 2.02, 0);
      this.group.add(orbMesh);
      this.disposables.push(orbGeo, orbMat);
    }

    scene.add(this.group);

    const cached = cachedNpcModels[kind];
    if (cached) {
      this.attachGlbMesh(cached);
    } else {
      void preloadVillageNpcModels();
      this.unsubReady = onVillageNpcModelsReady(() => {
        const loaded = cachedNpcModels[this.kind];
        if (loaded) this.attachGlbMesh(loaded);
      });
    }
  }

  private attachGlbMesh(asset: CachedNpcModel): void {
    if (this.npcMesh) return;
    const mat = asset.material.clone();
    const mesh = new THREE.Mesh(asset.geometry, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.scale.setScalar(asset.scale);
    mesh.position.y = asset.offsetY;
    this.npcMesh = mesh;
    this.modelHolder.add(mesh);
    this.disposables.push(mat);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const breathe = 1 + Math.sin(this.elapsed * 2.1) * 0.008;
    this.modelHolder.scale.setScalar(breathe);
    this.modelHolder.rotation.y = Math.sin(this.elapsed * 0.8) * 0.055;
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
