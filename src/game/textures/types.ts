import * as THREE from 'three';

export interface ProceduralTexturePack {
  grassColor: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassRoughness: THREE.CanvasTexture;
  barkColor: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  stoneRockColor: THREE.CanvasTexture;
  stoneRockBump: THREE.CanvasTexture;
  stoneRockRoughness: THREE.CanvasTexture;
  treeLeafColor: THREE.CanvasTexture;
  castleStoneColor: THREE.CanvasTexture;
  castleStoneBump: THREE.CanvasTexture;
  shortsFabric: THREE.CanvasTexture;
  skinDetail: THREE.CanvasTexture;
  faceMap: THREE.CanvasTexture;
  hairMap: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  softGlowSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  armorSteel: THREE.CanvasTexture;
  armorBump: THREE.CanvasTexture;
  chainmail: THREE.CanvasTexture;
  chainmailBump: THREE.CanvasTexture;
  shieldWood: THREE.CanvasTexture;
  shieldFiligree: THREE.CanvasTexture;
  capeCloth: THREE.CanvasTexture;
  demonSkin: THREE.CanvasTexture;
  demonFace: THREE.CanvasTexture;
  demonWing: THREE.CanvasTexture;
  gryphonFur: THREE.CanvasTexture;
  gryphonFace: THREE.CanvasTexture;
  gryphonWing: THREE.CanvasTexture;
  bossSkin: THREE.CanvasTexture;
  bossSkullFace: THREE.CanvasTexture;
  bossArmor: THREE.CanvasTexture;
  bossWing: THREE.CanvasTexture;
  leopardPelt: THREE.CanvasTexture;
  bearFur: THREE.CanvasTexture;
  treantBark: THREE.CanvasTexture;
  chitinShell: THREE.CanvasTexture;
  shamanVestment: THREE.CanvasTexture;
  seraphicTabard: THREE.CanvasTexture;
  featherVane: THREE.CanvasTexture;
  magicRuneRing: THREE.CanvasTexture;
  dispose: () => void;
}

export type RegisterTextureFn = (
  tex: THREE.CanvasTexture,
  isColor: boolean,
  repeat?: number,
) => THREE.CanvasTexture;

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createTextureRegistrar(
  maxAnisotropy: number,
  allTextures: THREE.Texture[],
): RegisterTextureFn {
  return (tex: THREE.CanvasTexture, isColor: boolean, repeat = 1): THREE.CanvasTexture => {
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = Math.min(maxAnisotropy, 4);
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };
}
