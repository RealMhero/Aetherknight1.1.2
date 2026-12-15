import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAssetFileName, reportAssetFailure } from '../../config/assetManifest';
import {
  type AssetFetchMeta,
  fetchArrayBufferWithProgress,
  getKnownModelBytes,
  parseGlbArrayBuffer,
} from '../assetDownloader';

export interface CachedTreeGlbAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

let cachedTreeAsset: CachedTreeGlbAsset | null = null;
let treeLoadPromise: Promise<CachedTreeGlbAsset | null> | null = null;
const readyListeners = new Set<() => void>();

export function getCachedTreeGlbAsset(): CachedTreeGlbAsset | null {
  return cachedTreeAsset;
}

export function onTreeGlbModelReady(listener: () => void): () => void {
  if (cachedTreeAsset) {
    listener();
    return () => {};
  }
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export async function preloadTreeGlbModel(
  onBytes?: (loaded: number, total: number, meta?: AssetFetchMeta) => void,
): Promise<CachedTreeGlbAsset | null> {
  if (cachedTreeAsset) {
    const known = getKnownModelBytes('/models/tonmai1-v1.glb');
    onBytes?.(known, known, { fromCache: true });
    return cachedTreeAsset;
  }
  if (treeLoadPromise) return treeLoadPromise;

  const loader = new GLTFLoader();
  treeLoadPromise = (async (): Promise<CachedTreeGlbAsset | null> => {
    const buffer = await fetchArrayBufferWithProgress('/models/tonmai1-v1.glb', onBytes);
    const gltf = await parseGlbArrayBuffer(loader, buffer);

    const meshes: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });

    const firstMesh = meshes[0];
    if (!firstMesh) {
      throw new Error('tonmai1-v1.glb contains no mesh geometry');
    }

    const geo = firstMesh.geometry.clone();
    if (!firstMesh.matrixWorld.equals(new THREE.Matrix4())) {
      geo.applyMatrix4(firstMesh.matrixWorld);
    }
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    // Ensure base rests firmly on y = 0 if not already normalized
    if (Math.abs(box.min.y) > 0.05) {
      geo.translate(0, -box.min.y, 0);
    }
    geo.computeBoundingSphere();

    const rawMat = Array.isArray(firstMesh.material)
      ? firstMesh.material[0]
      : firstMesh.material;
    const map = (rawMat as THREE.MeshStandardMaterial | undefined)?.map ?? null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      map.needsUpdate = true;
    }

    const material = new THREE.MeshStandardMaterial({
      map,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.72,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    });

    cachedTreeAsset = { geometry: geo, material };
    for (const cb of [...readyListeners]) {
      readyListeners.delete(cb);
      cb();
    }
    return cachedTreeAsset;
  })().catch((err) => {
    treeLoadPromise = null;
    const reason = err instanceof Error ? err.message : 'ไม่สามารถโหลดโมเดลต้นไม้ 3 มิติได้';
    reportAssetFailure({
      logicalPath: '/models/tonmai1-v1.glb',
      fileName: getAssetFileName('/models/tonmai1-v1.glb'),
      url: '/models/tonmai1-v1.glb',
      category: 'model',
      reason,
    });
    console.warn('Failed to load tonmai1-v1.glb:', err);
    return null;
  });

  return treeLoadPromise;
}
