import * as THREE from 'three';
import { ARMOR_SET_DEFS } from './progression';
import { PIECE_SLOT_LABEL_TH } from './inventory';
import type { NetworkWorldDrop } from '../shared/multiplayer';
import { getAssetFileName, reportAssetFailure, resolveAssetUrl } from '../config/assetManifest';

type DropSpriteKey =
  | 'chest_open'
  | 'chest_closed'
  | 'gold_large'
  | 'gold_stack'
  | 'gold_small'
  | 'gold_coin'
  | 'hp_potion'
  | 'exp_potion'
  | 'mana_shard'
  | 'ancient_key'
  | 'magic_scroll'
  | 'beast_trophy'
  | 'upgrade_stone_normal'
  | 'upgrade_stone_high'
  | 'upgrade_stone_super';

interface SpritePreset {
  url?: string;
  width: number;
  height: number;
  baseY: number;
  bobAmp: number;
}

const DROP_SPRITE_PRESETS: Record<DropSpriteKey, SpritePreset> = {
  chest_open: {
    url: '/ui/drops/chest-open.webp',
    width: 1.18,
    height: 1.05,
    baseY: 0.56,
    bobAmp: 0.045,
  },
  chest_closed: {
    url: '/ui/drops/chest-closed.webp',
    width: 0.96,
    height: 0.98,
    baseY: 0.52,
    bobAmp: 0.04,
  },
  gold_large: {
    url: '/ui/drops/gold-pile-large.webp',
    width: 1.24,
    height: 0.47,
    baseY: 0.28,
    bobAmp: 0.025,
  },
  gold_stack: {
    url: '/ui/drops/gold-stack.webp',
    width: 0.78,
    height: 0.57,
    baseY: 0.32,
    bobAmp: 0.035,
  },
  gold_small: {
    url: '/ui/drops/gold-pile-small.webp',
    width: 1.02,
    height: 0.42,
    baseY: 0.25,
    bobAmp: 0.025,
  },
  gold_coin: {
    url: '/ui/drops/gold-coin.webp',
    width: 0.56,
    height: 0.53,
    baseY: 0.42,
    bobAmp: 0.075,
  },
  hp_potion: {
    url: '/ui/drops/hp-potion.webp',
    width: 0.72,
    height: 0.72,
    baseY: 0.48,
    bobAmp: 0.07,
  },
  exp_potion: {
    url: '/ui/drops/exp-potion.webp',
    width: 0.76,
    height: 0.76,
    baseY: 0.50,
    bobAmp: 0.075,
  },
  mana_shard: {
    url: '/ui/drops/magic-gem.webp',
    width: 0.68,
    height: 0.68,
    baseY: 0.48,
    bobAmp: 0.07,
  },
  ancient_key: {
    url: '/ui/drops/ancient-key.webp',
    width: 0.68,
    height: 0.68,
    baseY: 0.48,
    bobAmp: 0.07,
  },
  magic_scroll: {
    url: '/ui/drops/magic-scroll.webp',
    width: 0.68,
    height: 0.68,
    baseY: 0.48,
    bobAmp: 0.07,
  },
  beast_trophy: {
    width: 0.66,
    height: 0.66,
    baseY: 0.44,
    bobAmp: 0.07,
  },
  upgrade_stone_normal: {
    url: '/ui/drops/upgrade-stone-normal.webp',
    width: 0.72,
    height: 0.72,
    baseY: 0.50,
    bobAmp: 0.075,
  },
  upgrade_stone_high: {
    url: '/ui/drops/upgrade-stone-high.webp',
    width: 0.76,
    height: 0.76,
    baseY: 0.52,
    bobAmp: 0.08,
  },
  upgrade_stone_super: {
    url: '/ui/drops/upgrade-stone-super.webp',
    width: 0.82,
    height: 0.82,
    baseY: 0.54,
    bobAmp: 0.085,
  },
};

interface DropNode {
  drop: NetworkWorldDrop;
  group: THREE.Group;
  iconSprite: THREE.Sprite;
  iconMat: THREE.SpriteMaterial;
  ring: THREE.Mesh;
  label: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  labelMat: THREE.SpriteMaterial;
  ringMat: THREE.MeshBasicMaterial;
  baseY: number;
  bobAmp: number;
  phase: number;
  lastPickupAttemptMs: number;
}

const _camPosScratch = new THREE.Vector3();

function getDropVisualSpec(drop: NetworkWorldDrop): {
  color: number;
  text: string;
  spriteKey: DropSpriteKey;
} {
  if (drop.kind === 'gear_piece' && drop.gearTier && drop.gearPiece) {
    const def = ARMOR_SET_DEFS[drop.gearTier];
    const color =
      drop.gearTier === 'lv50'
        ? 0xfb7185
        : drop.gearTier === 'lv40'
          ? 0xfbbf24
          : drop.gearTier === 'lv30'
            ? 0xc084fc
            : drop.gearTier === 'lv20'
              ? 0x38bdf8
              : drop.gearTier === 'lv10'
                ? 0x86efac
                : 0xe2e8f0;
    const plusText = drop.upgradePlus && drop.upgradePlus > 0 ? ` +${drop.upgradePlus}` : '';
    return {
      color,
      text: `${PIECE_SLOT_LABEL_TH[drop.gearPiece]} Lv.${def.requiredLevel}${plusText}`,
      spriteKey:
        drop.gearTier === 'lv30' || drop.gearTier === 'lv40' || drop.gearTier === 'lv50'
          ? 'chest_open'
          : 'chest_closed',
    };
  }
  if (drop.kind === 'boss_core') {
    return { color: 0xf43f5e, text: 'กล่องสมบัติบอส', spriteKey: 'chest_open' };
  }
  if (drop.kind === 'hp_potion') {
    return { color: 0xf43f5e, text: `ขวดยา HP x${drop.amount}`, spriteKey: 'hp_potion' };
  }
  if (drop.kind === 'exp_potion') {
    return { color: 0xc084fc, text: `ขวดยาอัพ EXP x${drop.amount}`, spriteKey: 'exp_potion' };
  }
  if (drop.kind === 'ancient_key') {
    return { color: 0xfbbf24, text: `กุญแจทองโบราณ x${drop.amount}`, spriteKey: 'ancient_key' };
  }
  if (drop.kind === 'mana_shard') {
    return { color: 0x38bdf8, text: `ผลึกอัญมณีเวทมนตร์ x${drop.amount}`, spriteKey: 'mana_shard' };
  }
  if (drop.kind === 'magic_scroll') {
    return { color: 0xf59e0b, text: `ม้วนคัมภีร์เวทมนตร์ x${drop.amount}`, spriteKey: 'magic_scroll' };
  }
  if (drop.kind === 'beast_trophy') {
    return { color: 0xfb923c, text: `เขี้ยวอสูร x${drop.amount}`, spriteKey: 'beast_trophy' };
  }
  if (drop.kind === 'upgrade_stone_normal') {
    return { color: 0xcbd5e1, text: `หินสกัดธรรมดา x${drop.amount}`, spriteKey: 'upgrade_stone_normal' };
  }
  if (drop.kind === 'upgrade_stone_high') {
    return { color: 0xc084fc, text: `หินสกัดระดับสูง x${drop.amount}`, spriteKey: 'upgrade_stone_high' };
  }
  if (drop.kind === 'upgrade_stone_super') {
    return { color: 0xfde047, text: `หินซุปเปอร์ x${drop.amount}`, spriteKey: 'upgrade_stone_super' };
  }
  const spriteKey: DropSpriteKey =
    drop.amount >= 85
      ? 'gold_large'
      : drop.amount >= 30
        ? 'gold_stack'
        : drop.amount >= 10
          ? 'gold_small'
          : 'gold_coin';
  return { color: 0xfacc15, text: `${drop.amount} ทอง`, spriteKey };
}

function createProceduralIconTexture(kind: 'hp_potion' | 'beast_trophy'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 160, 160);

  if (kind === 'hp_potion') {
    const glow = ctx.createRadialGradient(80, 92, 8, 80, 92, 62);
    glow.addColorStop(0, 'rgba(251, 113, 133, 0.55)');
    glow.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 160, 160);

    // Cork
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(62, 22, 36, 18, 6);
    ctx.fill();
    ctx.stroke();

    // Flask body
    const bodyGrad = ctx.createRadialGradient(74, 96, 8, 80, 96, 48);
    bodyGrad.addColorStop(0, '#fecdd3');
    bodyGrad.addColorStop(0.45, '#ef4444');
    bodyGrad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(65, 40);
    ctx.lineTo(95, 40);
    ctx.lineTo(98, 56);
    ctx.quadraticCurveTo(132, 84, 120, 118);
    ctx.quadraticCurveTo(106, 138, 80, 138);
    ctx.quadraticCurveTo(54, 138, 40, 118);
    ctx.quadraticCurveTo(28, 84, 62, 56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Shine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(62, 92, 8, 16, -0.35, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const glow = ctx.createRadialGradient(80, 82, 8, 80, 82, 62);
    glow.addColorStop(0, 'rgba(251, 146, 60, 0.45)');
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 160, 160);

    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(42, 42);
    ctx.quadraticCurveTo(82, 32, 118, 56);
    ctx.quadraticCurveTo(98, 88, 112, 132);
    ctx.quadraticCurveTo(68, 122, 42, 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(34, 34, 32, 22, 6);
    ctx.fill();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDropLabelTexture(text: string, hexColor: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 54;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 280, 54);

  const cssColor = `#${hexColor.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = 'rgba(10, 14, 24, 0.88)';
  ctx.strokeStyle = cssColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, 268, 42, 10);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text.slice(0, 22), 140, 27);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class WorldDropManager {
  private scene: THREE.Scene;
  private nodes = new Map<string, DropNode>();
  private ringGeo: THREE.RingGeometry;
  private rayHits: THREE.Intersection[] = [];
  private textureLoader = new THREE.TextureLoader();
  private spriteTextures = new Map<DropSpriteKey, THREE.Texture>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.ringGeo = new THREE.RingGeometry(0.36, 0.56, 24);
    this.textureLoader.setCrossOrigin('anonymous');
  }

  private getSpriteTexture(key: DropSpriteKey): THREE.Texture {
    const cached = this.spriteTextures.get(key);
    if (cached) return cached;

    const preset = DROP_SPRITE_PRESETS[key];
    let tex: THREE.Texture;
    if (preset.url) {
      const logicalPath = preset.url;
      const resolvedUrl = resolveAssetUrl(logicalPath);
      tex = this.textureLoader.load(
        resolvedUrl,
        undefined,
        undefined,
        () => {
          reportAssetFailure({
            logicalPath,
            fileName: getAssetFileName(logicalPath),
            url: resolvedUrl,
            category: 'image',
            reason: `ไม่สามารถโหลดไอคอนดรอป ${getAssetFileName(logicalPath)} จาก GitHub`,
          });
          const fallbackTex = createProceduralIconTexture(
            key === 'hp_potion' ? 'hp_potion' : 'beast_trophy',
          );
          this.spriteTextures.set(key, fallbackTex);
          for (const node of this.nodes.values()) {
            if (node.iconMat.map === tex) {
              node.iconMat.map = fallbackTex;
              node.iconMat.needsUpdate = true;
            }
          }
        },
      );
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
    } else {
      tex = createProceduralIconTexture(key === 'hp_potion' ? 'hp_potion' : 'beast_trophy');
    }
    this.spriteTextures.set(key, tex);
    return tex;
  }

  public syncDrops(drops: NetworkWorldDrop[]): void {
    const active = new Set<string>();
    for (let i = 0; i < drops.length; i++) {
      active.add(drops[i].id);
      this.spawnOrUpdateDrop(drops[i]);
    }
    for (const id of Array.from(this.nodes.keys())) {
      if (!active.has(id)) {
        this.removeDrop(id);
      }
    }
  }

  public spawnOrUpdateDrop(drop: NetworkWorldDrop): void {
    if (this.nodes.has(drop.id)) return;
    const spec = getDropVisualSpec(drop);
    const preset = DROP_SPRITE_PRESETS[spec.spriteKey];

    const group = new THREE.Group();
    group.position.set(drop.x, drop.y, drop.z);
    group.userData.dropId = drop.id;

    const iconTex = this.getSpriteTexture(spec.spriteKey);
    const iconMat = new THREE.SpriteMaterial({
      map: iconTex,
      transparent: true,
      alphaTest: 0.06,
      depthWrite: false,
    });
    const iconSprite = new THREE.Sprite(iconMat);
    iconSprite.position.set(0, preset.baseY, 0);
    iconSprite.scale.set(preset.width, preset.height, 1);
    iconSprite.userData.dropId = drop.id;

    const ringMat = new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.04;
    ring.userData.dropId = drop.id;

    const labelTex = createDropLabelTexture(spec.text, spec.color);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthWrite: false,
    });
    const label = new THREE.Sprite(labelMat);
    label.position.set(0, preset.baseY + preset.height * 0.5 + 0.24, 0);
    label.scale.set(1.18, 0.23, 1);

    group.add(ring, iconSprite, label);
    this.scene.add(group);

    this.nodes.set(drop.id, {
      drop,
      group,
      iconSprite,
      iconMat,
      ring,
      label,
      labelTex,
      labelMat,
      ringMat,
      baseY: preset.baseY,
      bobAmp: preset.bobAmp,
      phase: Math.random() * Math.PI * 2,
      lastPickupAttemptMs: 0,
    });
  }

  public removeDrop(dropId: string): NetworkWorldDrop | null {
    const node = this.nodes.get(dropId);
    if (!node) return null;
    this.scene.remove(node.group);
    node.labelTex.dispose();
    node.labelMat.dispose();
    node.iconMat.dispose();
    node.ringMat.dispose();
    this.nodes.delete(dropId);
    return node.drop;
  }

  public tryPickDropRay(raycaster: THREE.Raycaster, playerPos: THREE.Vector3): string | null {
    let bestId: string | null = null;
    let bestDist = Infinity;

    for (const node of this.nodes.values()) {
      const dx = node.drop.x - playerPos.x;
      const dz = node.drop.z - playerPos.z;
      if (dx * dx + dz * dz > 42.25) continue;
      this.rayHits.length = 0;
      raycaster.intersectObject(node.group, true, this.rayHits);
      if (this.rayHits.length > 0 && this.rayHits[0].distance < bestDist) {
        bestDist = this.rayHits[0].distance;
        bestId = node.drop.id;
      }
    }
    return bestId;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    isPlayerDead: boolean,
    onAutoPickup: (dropId: string) => void,
  ): void {
    const now = performance.now();
    _camPosScratch.copy(cameraPos);

    for (const node of this.nodes.values()) {
      node.phase += dt * 2.6;
      node.iconSprite.position.y = node.baseY + Math.sin(node.phase) * node.bobAmp;
      const pulse = 0.92 + Math.sin(node.phase * 1.4) * 0.14;
      node.ring.scale.setScalar(pulse);

      if (!isPlayerDead && now - node.lastPickupAttemptMs > 650) {
        const dx = node.drop.x - playerPos.x;
        const dz = node.drop.z - playerPos.z;
        if (dx * dx + dz * dz <= 4.0) {
          node.lastPickupAttemptMs = now;
          onAutoPickup(node.drop.id);
        }
      }
    }
  }

  public clear(): void {
    for (const id of Array.from(this.nodes.keys())) {
      this.removeDrop(id);
    }
  }

  public dispose(): void {
    this.clear();
    this.ringGeo.dispose();
    for (const tex of this.spriteTextures.values()) {
      tex.dispose();
    }
    this.spriteTextures.clear();
  }
}
