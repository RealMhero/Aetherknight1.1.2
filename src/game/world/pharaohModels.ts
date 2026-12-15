import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAssetFileName, reportAssetFailure } from '../../config/assetManifest';
import {
  type AssetFetchMeta,
  fetchArrayBufferWithProgress,
  getKnownModelBytes,
  parseGlbArrayBuffer,
} from '../assetDownloader';
import type { TrackDisposableFn } from './types';

export interface CachedGlbMeshPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export interface CachedGlbPropAsset {
  parts: CachedGlbMeshPart[];
  size: THREE.Vector3;
}

function createGlbPropLoader(
  logicalPath: string,
  errorLabel: string,
  defaultMaterialOptions: {
    roughness: number;
    metalness: number;
    envMapIntensity: number;
  },
) {
  let cachedAsset: CachedGlbPropAsset | null = null;
  let loadPromise: Promise<CachedGlbPropAsset | null> | null = null;
  const readyListeners = new Set<() => void>();

  const getCached = (): CachedGlbPropAsset | null => cachedAsset;

  const onReady = (listener: () => void): (() => void) => {
    if (cachedAsset) {
      listener();
      return () => {};
    }
    readyListeners.add(listener);
    return () => {
      readyListeners.delete(listener);
    };
  };

  const preload = async (
    onBytes?: (loaded: number, total: number, meta?: AssetFetchMeta) => void,
  ): Promise<CachedGlbPropAsset | null> => {
    if (cachedAsset) {
      const known = getKnownModelBytes(logicalPath);
      onBytes?.(known, known, { fromCache: true });
      return cachedAsset;
    }
    if (loadPromise) return loadPromise;

    const loader = new GLTFLoader();
    loadPromise = (async (): Promise<CachedGlbPropAsset | null> => {
      const buffer = await fetchArrayBufferWithProgress(logicalPath, onBytes);
      const gltf = await parseGlbArrayBuffer(loader, buffer);

      const meshes: THREE.Mesh[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          meshes.push(obj as THREE.Mesh);
        }
      });

      if (meshes.length === 0) {
        throw new Error(`${logicalPath} contains no mesh geometry`);
      }

      const rawGeos: THREE.BufferGeometry[] = [];
      const overallBox = new THREE.Box3();
      const meshBox = new THREE.Box3();
      const identityMat = new THREE.Matrix4();

      for (const m of meshes) {
        const g = m.geometry.clone();
        if (!m.matrixWorld.equals(identityMat)) {
          g.applyMatrix4(m.matrixWorld);
        }
        g.computeBoundingBox();
        if (g.boundingBox) {
          meshBox.copy(g.boundingBox);
          overallBox.union(meshBox);
        }
        rawGeos.push(g);
      }

      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      overallBox.getCenter(center);
      overallBox.getSize(size);
      const offsetX = -center.x;
      const offsetY = -overallBox.min.y;
      const offsetZ = -center.z;

      const parts: CachedGlbMeshPart[] = [];
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        const geo = rawGeos[i];
        geo.translate(offsetX, offsetY, offsetZ);
        geo.computeBoundingBox();
        geo.computeBoundingSphere();

        const rawMat = Array.isArray(m.material) ? m.material[0] : m.material;
        const stdSrc = rawMat as THREE.MeshStandardMaterial | undefined;
        const map = stdSrc?.map ?? null;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = 8;
          map.needsUpdate = true;
        }
        const normalMap = stdSrc?.normalMap ?? null;
        const roughnessMap = stdSrc?.roughnessMap ?? null;

        const material = new THREE.MeshStandardMaterial({
          map,
          normalMap,
          roughnessMap,
          color: stdSrc?.color ? stdSrc.color.clone() : new THREE.Color(0xffffff),
          roughness:
            typeof stdSrc?.roughness === 'number'
              ? Math.max(0.45, stdSrc.roughness)
              : defaultMaterialOptions.roughness,
          metalness:
            typeof stdSrc?.metalness === 'number'
              ? stdSrc.metalness
              : defaultMaterialOptions.metalness,
          envMapIntensity: defaultMaterialOptions.envMapIntensity,
          side: stdSrc?.side ?? THREE.FrontSide,
        });

        parts.push({ geometry: geo, material });
      }

      cachedAsset = { parts, size };
      for (const cb of [...readyListeners]) {
        readyListeners.delete(cb);
        cb();
      }
      return cachedAsset;
    })().catch((err) => {
      loadPromise = null;
      const reason = err instanceof Error ? err.message : errorLabel;
      reportAssetFailure({
        logicalPath,
        fileName: getAssetFileName(logicalPath),
        url: logicalPath,
        category: 'model',
        reason,
      });
      console.warn(`Failed to load ${logicalPath}:`, err);
      return null;
    });

    return loadPromise;
  };

  return { getCached, onReady, preload };
}

const mapfaloLoader = createGlbPropLoader(
  '/models/mapfalo-v1.glb',
  'ไม่สามารถโหลดโมเดลทางเข้าวิหารแห่งฟาโรได้',
  { roughness: 0.86, metalness: 0.06, envMapIntensity: 0.68 },
);

const mapaccLoader = createGlbPropLoader(
  '/models/mapacc-v1.glb',
  'ไม่สามารถโหลดโมเดลสิ่งประกอบฉากวิหารแห่งฟาโรได้',
  { roughness: 0.8, metalness: 0.08, envMapIntensity: 0.82 },
);

export const getCachedMapfaloGlbAsset = mapfaloLoader.getCached;
export const onMapfaloGlbReady = mapfaloLoader.onReady;
export const preloadMapfaloGlbModel = mapfaloLoader.preload;

export const getCachedMapaccGlbAsset = mapaccLoader.getCached;
export const onMapaccGlbReady = mapaccLoader.onReady;
export const preloadMapaccGlbModel = mapaccLoader.preload;

export async function preloadPharaohWorldModels(
  onUrlBytes?: (
    url: string,
    loaded: number,
    total: number,
    meta?: AssetFetchMeta,
  ) => void,
): Promise<void> {
  await Promise.all([
    preloadMapfaloGlbModel((loaded, total, meta) =>
      onUrlBytes?.('/models/mapfalo-v1.glb', loaded, total, meta),
    ),
    preloadMapaccGlbModel((loaded, total, meta) =>
      onUrlBytes?.('/models/mapacc-v1.glb', loaded, total, meta),
    ),
  ]);
}

export function instantiateGlbProp(
  asset: CachedGlbPropAsset,
  track: TrackDisposableFn,
  options?: {
    tintHex?: number;
    roughness?: number;
    metalness?: number;
    envMapIntensity?: number;
    emissiveHex?: number;
    emissiveIntensity?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
  },
): THREE.Group {
  const group = new THREE.Group();
  for (let i = 0; i < asset.parts.length; i++) {
    const part = asset.parts[i];
    const mat = track(part.material.clone());
    if (options?.tintHex !== undefined) {
      mat.color.setHex(options.tintHex);
    }
    if (options?.roughness !== undefined) {
      mat.roughness = options.roughness;
    }
    if (options?.metalness !== undefined) {
      mat.metalness = options.metalness;
    }
    if (options?.envMapIntensity !== undefined) {
      mat.envMapIntensity = options.envMapIntensity;
    }
    if (options?.emissiveHex !== undefined) {
      mat.emissive.setHex(options.emissiveHex);
      mat.emissiveIntensity = options.emissiveIntensity ?? 0.2;
    }
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = options?.castShadow ?? true;
    mesh.receiveShadow = options?.receiveShadow ?? true;
    group.add(mesh);
  }
  return group;
}
