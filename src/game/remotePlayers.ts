import * as THREE from 'three';
import type { ArrowProjectileManager } from './arrows';
import { ArticulatedCharacter, type AttackImpactEvent, type SkillEvent } from './character';
import type { DemonMonster } from './monster';
import { createBannerNameplateTexture } from './nameplateRenderer';
import type { SkillSlot, SkillVFXManager } from './skills';
import type { ProceduralTexturePack } from './textures';
import type { FantasyWorld } from './world';
import type { NetworkPlayerState } from '../shared/multiplayer';

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export interface RemoteActionPayload {
  playerId: string;
  action: string;
  comboStep?: number;
  skillSlot?: number;
  skillId?: string;
  aimYaw?: number;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  isSlideCombo?: boolean;
  toSeraphic?: boolean;
}

interface RemotePlayerEntry {
  id: string;
  char: ArticulatedCharacter;
  targetPos: THREE.Vector3;
  targetYaw: number;
  aimYaw: number;
  targetCenter: THREE.Vector3;
  hasTargetCenter: boolean;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  name: string;
  level: number;
  isGm: boolean;
  isDead: boolean;
  isSliding: boolean;
  wasAirborne: boolean;
  slideSparkTimer: number;
  gearSig: string;
  labelGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  nameSprite: THREE.Sprite;
  nameBanner: ReturnType<typeof createBannerNameplateTexture>;
  nameSpriteMat: THREE.SpriteMaterial;
  lastUpdatedAt: number;
}

const _tmpVec = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _s1 = new THREE.Vector3();
const _s2 = new THREE.Vector3();
const _s3 = new THREE.Vector3();
const _s4 = new THREE.Vector3();
const _s5 = new THREE.Vector3();

function createRemoteNameplateBanner(name: string, level: number, isGm = false) {
  const cleanName = name.trim().slice(0, 48) || 'Knight';
  return createBannerNameplateTexture({
    text: cleanName,
    subtitle: isGm ? `[GM] Lv.${level}` : `Lv.${level}`,
    variant: 'remote_player',
    isMaxLevel: level >= 50,
    isGm,
    accentHex: isGm ? '#ef4444' : level >= 50 ? '#fbbf24' : '#38bdf8',
  });
}

export class RemotePlayerManager {
  private scene: THREE.Scene;
  private textures: ProceduralTexturePack;
  private arrows?: ArrowProjectileManager;
  private skills?: SkillVFXManager;
  private world?: FantasyWorld;
  private getMonsters?: () => DemonMonster[];
  private entries = new Map<string, RemotePlayerEntry>();

  private hpBgGeo: THREE.PlaneGeometry;
  private hpFillGeo: THREE.PlaneGeometry;
  private hpBgMat: THREE.MeshBasicMaterial;
  private hpFillMat: THREE.MeshBasicMaterial;

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTexturePack,
    arrows?: ArrowProjectileManager,
    skills?: SkillVFXManager,
    world?: FantasyWorld,
    getMonsters?: () => DemonMonster[],
  ) {
    this.scene = scene;
    this.textures = textures;
    this.arrows = arrows;
    this.skills = skills;
    this.world = world;
    this.getMonsters = getMonsters;
    this.hpBgGeo = new THREE.PlaneGeometry(1.06, 0.11);
    this.hpFillGeo = new THREE.PlaneGeometry(0.98, 0.068);
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090d16, side: THREE.DoubleSide });
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide });
  }

  public setVisualSystems(
    arrows: ArrowProjectileManager,
    skills: SkillVFXManager,
    world: FantasyWorld,
    getMonsters: () => DemonMonster[],
  ): void {
    this.arrows = arrows;
    this.skills = skills;
    this.world = world;
    this.getMonsters = getMonsters;
  }

  private buildGearSig(p: NetworkPlayerState): string {
    const g = p.equippedGear;
    return `${p.characterClass ?? 'knight'}:${p.armorEquipped ? 1 : 0}:${p.weaponMode}:${p.isTransformed ? 1 : 0}:${p.weaponUpgradeTier ?? 0}:${p.armorButterflyTier ?? 0}:${g.helm}_${g.armor}_${g.arms}_${g.boots}_${g.ring}_${g.neck}_${g.sword}_${g.bow}_${g.orb}`;
  }

  public getPlayerPosition(playerId: string, out: THREE.Vector3): boolean {
    const entry = this.entries.get(playerId);
    if (!entry) return false;
    out.copy(entry.char.group.position);
    return true;
  }

  public syncSnapshot(players: NetworkPlayerState[], selfId: string | null): void {
    const activeIds = new Set<string>();
    const now = performance.now();

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.id || (selfId && p.id === selfId)) continue;
      activeIds.add(p.id);

      let entry = this.entries.get(p.id);
      if (!entry) {
        const char = new ArticulatedCharacter(this.textures);
        char.group.position.set(p.x, p.y, p.z);
        char.group.rotation.y = p.yaw;
        char.setCharacterClass(p.characterClass === 'mage' ? 'mage' : p.characterClass === 'elf' ? 'elf' : 'knight');
        char.applyEquippedGear(p.equippedGear, p.armorEquipped);
        char.setWeaponMode(p.weaponMode);
        char.syncTransformState(p.isTransformed);
        char.setUpgradeVisualTiers(p.weaponUpgradeTier ?? 0, p.armorButterflyTier ?? 0);
        if (p.isDead) {
          char.triggerDeath();
        }
        this.scene.add(char.group);

        const labelGroup = new THREE.Group();
        labelGroup.position.set(0, p.isTransformed ? 2.45 : 2.24, 0);
        char.group.add(labelGroup);

        const hpBg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
        const hpFillMesh = new THREE.Mesh(this.hpFillGeo, this.hpFillMat);
        hpFillMesh.position.z = 0.004;
        labelGroup.add(hpBg, hpFillMesh);

        const isGm = Boolean(p.isGm);
        const nameBanner = createRemoteNameplateBanner(p.name, p.level, isGm);
        const nameSpriteMat = new THREE.SpriteMaterial({
          map: nameBanner.texture,
          transparent: true,
          depthWrite: false,
        });
        const nameSprite = new THREE.Sprite(nameSpriteMat);
        const nameH = p.level >= 50 ? 0.56 : 0.48;
        const nameRatio = nameBanner.worldWidth / Math.max(0.01, nameBanner.worldHeight);
        nameSprite.position.set(0, p.level >= 50 ? 0.34 : 0.30, 0);
        nameSprite.scale.set(nameH * nameRatio, nameH, 1);
        labelGroup.add(nameSprite);

        entry = {
          id: p.id,
          char,
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          targetYaw: p.yaw,
          aimYaw: p.yaw,
          targetCenter: new THREE.Vector3(p.x, p.y, p.z),
          hasTargetCenter: false,
          vx: p.vx,
          vy: p.vy ?? 0,
          vz: p.vz,
          hp: p.hp,
          maxHp: Math.max(1, p.maxHp),
          name: p.name,
          level: p.level,
          isGm,
          isDead: p.isDead,
          isSliding: p.isSliding,
          wasAirborne: false,
          slideSparkTimer: 0,
          gearSig: this.buildGearSig(p),
          labelGroup,
          hpFillMesh,
          nameSprite,
          nameBanner,
          nameSpriteMat,
          lastUpdatedAt: now,
        };
        this.entries.set(p.id, entry);
      } else {
        entry.targetPos.set(p.x, p.y, p.z);
        entry.targetYaw = p.yaw;
        entry.vx = p.vx;
        entry.vy = p.vy ?? 0;
        entry.vz = p.vz;
        entry.hp = p.hp;
        entry.maxHp = Math.max(1, p.maxHp);
        entry.lastUpdatedAt = now;

        const nextSig = this.buildGearSig(p);
        if (nextSig !== entry.gearSig) {
          entry.gearSig = nextSig;
          const nextClass = p.characterClass === 'mage' ? 'mage' : p.characterClass === 'elf' ? 'elf' : 'knight';
          if (entry.char.characterClass !== nextClass) {
            entry.char.setCharacterClass(nextClass);
          }
          entry.char.applyEquippedGear(p.equippedGear, p.armorEquipped);
          if (entry.char.weaponMode !== p.weaponMode) {
            entry.char.setWeaponMode(p.weaponMode);
          }
          if (entry.char.transformed !== p.isTransformed && !entry.char.isTransforming()) {
            entry.char.syncTransformState(p.isTransformed);
          }
          entry.char.setUpgradeVisualTiers(p.weaponUpgradeTier ?? 0, p.armorButterflyTier ?? 0);
        }

        const nextIsGm = Boolean(p.isGm);
        if (p.name !== entry.name || p.level !== entry.level || nextIsGm !== entry.isGm) {
          entry.name = p.name;
          entry.level = p.level;
          entry.isGm = nextIsGm;
          const nextBanner = createRemoteNameplateBanner(p.name, p.level, nextIsGm);
          entry.nameSpriteMat.map = nextBanner.texture;
          entry.nameSpriteMat.needsUpdate = true;
          const nextH = p.level >= 50 ? 0.56 : 0.48;
          const nextRatio = nextBanner.worldWidth / Math.max(0.01, nextBanner.worldHeight);
          entry.nameSprite.position.y = p.level >= 50 ? 0.34 : 0.30;
          entry.nameSprite.scale.set(nextH * nextRatio, nextH, 1);
          entry.nameBanner.dispose();
          entry.nameBanner = nextBanner;
        }

        if (p.isDead && !entry.isDead) {
          entry.isDead = true;
          entry.char.triggerDeath();
        } else if (!p.isDead && entry.isDead) {
          entry.isDead = false;
          entry.char.revive();
        }

        if (p.isSliding && !entry.isSliding) {
          entry.char.forceTriggerSlide();
        }
        entry.isSliding = p.isSliding;
      }
    }

    for (const id of this.entries.keys()) {
      if (!activeIds.has(id)) {
        this.removePlayer(id);
      }
    }
  }

  public removePlayer(playerId: string): void {
    const entry = this.entries.get(playerId);
    if (!entry) return;
    this.scene.remove(entry.char.group);
    entry.char.dispose();
    entry.nameBanner.dispose();
    entry.nameSpriteMat.dispose();
    this.entries.delete(playerId);
  }

  public playAction(ev: RemoteActionPayload): void {
    const entry = this.entries.get(ev.playerId);
    if (!entry) return;

    if (typeof ev.aimYaw === 'number' && Number.isFinite(ev.aimYaw)) {
      entry.aimYaw = ev.aimYaw;
    } else {
      entry.aimYaw = entry.targetYaw;
    }

    if (
      typeof ev.targetX === 'number' &&
      Number.isFinite(ev.targetX) &&
      typeof ev.targetZ === 'number' &&
      Number.isFinite(ev.targetZ)
    ) {
      entry.targetCenter.set(
        ev.targetX,
        typeof ev.targetY === 'number' && Number.isFinite(ev.targetY)
          ? ev.targetY
          : entry.char.group.position.y,
        ev.targetZ,
      );
      entry.hasTargetCenter = true;
    } else {
      entry.hasTargetCenter = false;
    }

    const pos = entry.char.group.position;
    if (ev.action === 'attack') {
      entry.char.forceTriggerAttack(
        Boolean(ev.isSlideCombo && (entry.char.weaponMode === 'orb' || entry.hasTargetCenter)),
        Boolean(ev.isSlideCombo),
      );
    } else if (ev.action === 'slide') {
      entry.char.forceTriggerSlide();
      entry.slideSparkTimer = 0.05;
      const backDir = _s1.set(-Math.sin(entry.targetYaw), 0.28, -Math.cos(entry.targetYaw)).normalize();
      _s2.set(pos.x, pos.y + 0.14, pos.z);
      this.world?.spawnPunchSparks(_s2, backDir, 14, 0xd9f99d);
    } else if (ev.action === 'jump') {
      entry.char.clearJumpCrouch();
      entry.vy = Math.max(entry.vy, 9.5);
      entry.wasAirborne = true;
      entry.char.setAirborneState(false, entry.vy, false);
      const dustDir = _s1.set(-Math.sin(entry.targetYaw), 0.35, -Math.cos(entry.targetYaw)).normalize();
      _s2.set(pos.x, pos.y + 0.1, pos.z);
      this.world?.spawnPunchSparks(_s2, dustDir, 10, 0xc7f9cc);
    } else if (ev.action === 'plunge') {
      entry.char.triggerPlungeSlash();
    } else if (ev.action === 'air_volley') {
      entry.char.triggerBowAirVolley();
    } else if (ev.action === 'transform') {
      if (entry.char.forceTriggerTransform(ev.toSeraphic)) {
        _s2.set(pos.x, pos.y + 0.9, pos.z);
        const burstHex = entry.char.characterClass === 'mage'
          ? (ev.toSeraphic ? 0xc084fc : 0xa855f7)
          : (ev.toSeraphic ? 0xbae6fd : 0xfde68a);
        this.world?.spawnPunchSparks(
          _s2,
          _up,
          ev.toSeraphic ? 22 : 12,
          burstHex,
        );
      }
    } else if (ev.action === 'skill' && typeof ev.skillId === 'string' && ev.skillId) {
      entry.char.group.rotation.y = entry.aimYaw;
      entry.targetYaw = entry.aimYaw;
      entry.char.triggerSkillById(ev.skillId, { bypassCooldown: true, forceStart: true });
    } else if (
      ev.action === 'skill' &&
      typeof ev.skillSlot === 'number' &&
      ev.skillSlot >= 1 &&
      ev.skillSlot <= 4
    ) {
      entry.char.group.rotation.y = entry.aimYaw;
      entry.targetYaw = entry.aimYaw;
      entry.char.forceTriggerSkill(ev.skillSlot as SkillSlot);
    }
  }

  private resolveSkillTargetCenter(entry: RemotePlayerEntry, defaultForwardDist: number, out: THREE.Vector3): THREE.Vector3 {
    const pos = entry.char.group.position;
    if (entry.hasTargetCenter) {
      return out.copy(entry.targetCenter);
    }
    const facingX = Math.sin(entry.aimYaw);
    const facingZ = Math.cos(entry.aimYaw);
    const tx = pos.x + facingX * defaultForwardDist;
    const tz = pos.z + facingZ * defaultForwardDist;
    const ty = this.world ? this.world.surfaceHeightAt(tx, tz, pos.y) : pos.y;
    return out.set(tx, ty, tz);
  }

  private handleRemoteAttackImpact(entry: RemotePlayerEntry, impact: AttackImpactEvent): void {
    const pos = entry.char.group.position;
    if (impact.weapon === 'bow') {
      const isDivineBow = entry.char.transformed;
      const sparkHex = isDivineBow ? 0xbae6fd : 0x7ef9ff;
      const monsters = this.getMonsters?.() ?? [];
      if (impact.isAerialVolley) {
        const shotIdx = impact.volleyShotIndex ?? 1;
        const spreadAngle = (shotIdx - 1) * 0.14;
        const aimDir = _s1.set(Math.sin(entry.aimYaw), impact.forwardDir.y, Math.cos(entry.aimYaw)).normalize();
        const cosA = Math.cos(spreadAngle);
        const sinA = Math.sin(spreadAngle);
        const rx = aimDir.x * cosA - aimDir.z * sinA;
        const rz = aimDir.x * sinA + aimDir.z * cosA;
        aimDir.set(rx, Math.min(aimDir.y, -0.42), rz).normalize();
        this.world?.spawnPunchSparks(impact.worldOrigin, aimDir, isDivineBow ? 20 : 14, sparkHex);
        this.arrows?.launchArrow(impact.worldOrigin, aimDir, monsters, null, true, isDivineBow, {
          noHoming: true,
          visualOnly: true,
        });
      } else if (impact.isSlideCombo) {
        const shotDir = _s1;
        if (entry.hasTargetCenter) {
          shotDir
            .set(
              entry.targetCenter.x - impact.worldOrigin.x,
              entry.targetCenter.y + 1.15 - impact.worldOrigin.y,
              entry.targetCenter.z - impact.worldOrigin.z,
            )
            .normalize();
        } else {
          shotDir.set(Math.sin(entry.aimYaw), impact.forwardDir.y, Math.cos(entry.aimYaw)).normalize();
        }
        this.world?.spawnPunchSparks(impact.worldOrigin, shotDir, 20, 0xfde047);
        this.arrows?.launchArrow(impact.worldOrigin, shotDir, monsters, null, false, isDivineBow, {
          speed: 42,
          noHoming: true,
          isLightning: true,
          visualOnly: true,
        });
      } else {
        const shotDir = _s1.set(Math.sin(entry.aimYaw), impact.forwardDir.y, Math.cos(entry.aimYaw)).normalize();
        this.world?.spawnPunchSparks(impact.worldOrigin, shotDir, isDivineBow ? 18 : 12, sparkHex);
        this.arrows?.launchArrow(impact.worldOrigin, shotDir, monsters, null, false, isDivineBow, {
          noHoming: true,
          visualOnly: true,
        });
      }
      return;
    } else if (impact.weapon === 'orb') {
      const isDivineOrb = entry.char.transformed;
      const sparkHex = isDivineOrb ? 0xe879f9 : 0xc084fc;
      const monsters = this.getMonsters?.() ?? [];
      const shotDir = _s1;
      if (entry.hasTargetCenter) {
        shotDir
          .set(
            entry.targetCenter.x - impact.worldOrigin.x,
            entry.targetCenter.y + 1.15 - impact.worldOrigin.y,
            entry.targetCenter.z - impact.worldOrigin.z,
          )
          .normalize();
      } else {
        shotDir.set(Math.sin(entry.aimYaw), impact.forwardDir.y, Math.cos(entry.aimYaw)).normalize();
      }
      if (impact.isSlideCombo) {
        const vx = entry.hasTargetCenter ? entry.targetCenter.x : pos.x + Math.sin(entry.aimYaw) * 5.8;
        const vz = entry.hasTargetCenter ? entry.targetCenter.z : pos.z + Math.cos(entry.aimYaw) * 5.8;
        const gy = this.world ? this.world.surfaceHeightAt(vx, vz, pos.y + 1.5) : pos.y;
        this.world?.spawnPunchSparks(impact.worldOrigin, shotDir, 20, 0xa855f7);
        this.skills?.spawnMageBlackHoleVortex(_s2.set(vx, gy, vz), gy, monsters, {
          visualOnly: true,
          radius: 6.2,
          maxAge: 1.25,
        });
        return;
      }
      this.world?.spawnPunchSparks(impact.worldOrigin, shotDir, isDivineOrb ? 18 : 12, sparkHex);
      this.skills?.launchMageBasicOrb(impact.worldOrigin, shotDir, monsters, null, isDivineOrb, {
        noHoming: true,
        visualOnly: true,
      });
      return;
    }

    const sparkTint = entry.char.transformed
      ? 0xbae6fd
      : impact.isSlideCombo || impact.comboStep === 3
        ? 0xfde047
        : 0x8ef9ff;
    this.world?.spawnPunchSparks(
      impact.worldOrigin,
      impact.forwardDir,
      impact.isSlideCombo || impact.comboStep === 3 ? 24 : 16,
      sparkTint,
    );
    if (impact.isSlideCombo) {
      this.world?.spawnSlamShockwave(_s1.set(pos.x, pos.y + 0.14, pos.z), sparkTint);
    }
  }

  private handleRemoteSkillEvent(entry: RemotePlayerEntry, ev: SkillEvent): void {
    if (!this.skills || !this.world) return;
    const pos = entry.char.group.position;
    const yaw = entry.aimYaw;
    const facing = _s1.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const chestOrigin = _s2.set(pos.x, pos.y + 1.25, pos.z);
    const beatIndex = ev.beatIndex ?? 0;
    const monsters = this.getMonsters?.() ?? [];
    const getLeftHandPos = (out: THREE.Vector3) => entry.char.getLeftHandWorldPos(out);
    const getRightHandPos = (out: THREE.Vector3) => entry.char.getRightHandWorldPos(out);

    if (ev.skillId && ev.skillId.startsWith('knight_ds_')) {
      const hitPos = _s3.copy(chestOrigin).addScaledVector(facing, 1.85);
      const gy = this.world.surfaceHeightAt(hitPos.x, hitPos.z, pos.y + 1.5);
      this.skills.spawnDualSwordSkillVfx(
        ev.vfxPreset ?? 'steel_cross_cleave',
        ev.beat,
        hitPos,
        facing,
        { visualOnly: true, groundY: gy, beatIndex },
      );
      return;
    }

    if (ev.skillId && ev.skillId.startsWith('elf_bow_')) {
      const targetCenter = this.resolveSkillTargetCenter(entry, 8.5, _s4);
      const gy = this.world.surfaceHeightAt(targetCenter.x, targetCenter.z, pos.y + 1.5);
      if (ev.beat === 'bow_quick') {
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, false, {
          scale: 1.26,
          speed: 44,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0x34d399,
        });
        this.skills.spawnSlashCrescentBurst(ev.worldOrigin, yaw, 0.08, 0.24, 0x34d399, 0xd1fae5, 0.42, 1.15, 0.22, 9.5);
      } else if (ev.beat === 'bow_volley') {
        for (const off of [-0.12, 0.12]) {
          const c = Math.cos(off);
          const s = Math.sin(off);
          const dir = _s3.set(facing.x * c - facing.z * s, 0.02, facing.x * s + facing.z * c).normalize();
          this.arrows?.launchArrow(ev.worldOrigin, dir, monsters, null, true, false, {
            scale: 1.18,
            speed: 43,
            noHoming: true,
            visualOnly: true,
            sparkTintHex: 0x38bdf8,
          });
        }
      } else if (ev.beat === 'bow_pierce') {
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, false, {
          scale: 1.48,
          speed: 52,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0x7dd3fc,
        });
        this.skills.spawnSlashCrescentBurst(ev.worldOrigin, yaw, 0.0, Math.PI * 0.5, 0x7dd3fc, 0xffffff, 0.52, 1.5, 0.24, 11.0);
      } else if (ev.beat === 'bow_tornado') {
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, false, {
          scale: 1.65,
          speed: 41,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0x2dd4bf,
        });
        this.skills.spawnVortexCyclone(targetCenter, gy, 0x2dd4bf, 0xe0f2fe, 2.8, 1.4, 1, 0.9);
      } else if (ev.beat === 'bow_rain') {
        this.arrows?.launchArrow(ev.worldOrigin, ev.forwardDir, monsters, null, false, false, {
          isSkyShot: true,
          isLightning: true,
          speed: 36,
          maxAge: 0.38,
          visualOnly: true,
          sparkTintHex: 0x38bdf8,
        });
        if (beatIndex === 0) {
          this.skills.spawnSkyArrowRain(targetCenter, null, { visualOnly: true });
        }
      } else if (ev.beat === 'bow_lightning_charge') {
        this.skills.spawnHandChargeAura(0.46, true, { getLeftHandPos, getRightHandPos });
      } else if (ev.beat === 'bow_lightning') {
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
          scale: 2.05,
          speed: 48,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0xfbbf24,
        });
        this.skills.spawnRadialLightningBurst(targetCenter, 4.5, 8, 0xfbbf24);
        this.skills.spawnGroundFissure(targetCenter, yaw, gy, 0xfbbf24, 0xfffbeb, 1.55, 0.56);
      } else if (ev.beat === 'bow_starlight') {
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
          scale: 1.95,
          speed: 46,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0xe0f2fe,
        });
        this.skills.spawnStarlightBurst(targetCenter, gy, facing);
      } else if (ev.beat === 'bow_phoenix') {
        this.skills.spawnWingBurst(ev.worldOrigin, facing, 0xf97316, 0xfde047, 1.24);
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
          scale: 2.35,
          speed: 46,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0xf97316,
        });
        this.skills.spawnGroundFissure(targetCenter, yaw, gy, 0xf97316, 0xfde047, 1.95, 0.72);
      } else if (ev.beat === 'bow_apocalypse') {
        if (beatIndex === 0) {
          this.skills.spawnGodDrop(targetCenter, true, { visualOnly: true });
          this.skills.spawnWingBurst(ev.worldOrigin, facing, 0xfef08a, 0x38bdf8, 1.32);
        }
        this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
          scale: 1.78,
          speed: 46,
          isLightning: true,
          noHoming: true,
          visualOnly: true,
          sparkTintHex: 0xfef08a,
        });
        this.skills.spawnRadialLightningBurst(targetCenter, 6.0, 8, beatIndex === 2 ? 0xfef08a : 0x38bdf8);
      }
      return;
    }

    if (
      ev.kit === 'normal_orb' ||
      ev.kit === 'seraph_orb' ||
      (ev.skillId && ev.skillId.startsWith('mage_'))
    ) {
      const targetCenter = this.resolveSkillTargetCenter(entry, 12.0, _s4);
      const gy = this.world.surfaceHeightAt(targetCenter.x, targetCenter.z, pos.y + 1.5);
      this.skills.spawnMageSkillVfx(
        ev.skillId ?? (ev.kit === 'seraph_orb' ? `mage_seraph_${ev.slot}` : `mage_orb_${ev.slot}`),
        ev.beat,
        ev.worldOrigin,
        facing,
        targetCenter,
        monsters,
        {
          visualOnly: true,
          groundY: gy,
          beatIndex,
          getLeftHandPos,
          getRightHandPos,
        },
      );
      return;
    }

    if (ev.kit === 'normal_sword') {
      if (ev.slot === 1) {
        const hitCenter = _s3.copy(chestOrigin).addScaledVector(facing, 1.9);
        const boltEnd = _s4.set(
          hitCenter.x,
          hitCenter.y + (ev.beat === 'uppercut' ? 1.8 : 0.1),
          hitCenter.z,
        );
        this.skills.spawnLightningBolt(ev.worldOrigin, boltEnd, {
          maxAge: 0.3,
          jag: 0.34,
          width: 0.056,
          branches: 3,
          withLight: true,
        });
        this.skills.spawnPhantomSwordSlash(
          hitCenter,
          yaw,
          ev.beat === 'uppercut' ? -0.35 : 0.18,
          ev.beat === 'uppercut' ? Math.PI * 0.45 : 0.48,
          0x7dd3fc,
          0.9,
          1.45,
          0.3,
          11.0,
        );
        if (ev.beat === 'uppercut') {
          this.skills.spawnRadialLightningBurst(boltEnd, 3.2, 6, 0x38bdf8);
          this.skills.spawnPhantomSwordThrust(chestOrigin, facing, 0x38bdf8, 4.4, 1.15, 0.32);
          this.world.spawnSlamShockwave(_s4.set(hitCenter.x, pos.y + 0.1, hitCenter.z), 0x7dd3fc);
        }
      } else if (ev.slot === 2) {
        const targetPos = this.resolveSkillTargetCenter(entry, 9.5, _s4);
        const apexPos = _s3.set(targetPos.x, targetPos.y + 1.28, targetPos.z);
        this.skills.launchShieldBoomerang(ev.worldOrigin, apexPos, {
          visualOnly: true,
          getLeftHandPos,
        });
      } else if (ev.slot === 3) {
        if (ev.beat === 'shield_raise') {
          this.skills.spawnHandChargeAura(0.45, false, { getLeftHandPos });
          this.skills.spawnLightningBolt(
            ev.worldOrigin,
            _s3.copy(ev.worldOrigin).add(_s4.set(0, 7.5, 0)),
            { maxAge: 0.28, jag: 0.38, width: 0.044, branches: 2, glowHex: 0x7dd3fc },
          );
        } else {
          const tp = this.resolveSkillTargetCenter(entry, 5.5, _s4);
          const skyTop = _s3.set(tp.x, tp.y + 15, tp.z);
          this.skills.spawnLightningBolt(skyTop, tp, {
            maxAge: 0.38,
            jag: 0.48,
            width: 0.068,
            branches: 3,
            withLight: true,
          });
          this.skills.spawnPhantomSwordPlunge(tp, yaw, 0x38bdf8, 1.38, 0.12, 0.12, 0.62);
          this.world.spawnSlamShockwave(tp, 0x38bdf8);
          this.world.spawnPunchSparks(tp, _up, 24, 0x7dd3fc);
        }
      } else {
        if (ev.beat === 'slash1' || ev.beat === 'slash2') {
          const cleaveCenter = _s3.copy(chestOrigin).addScaledVector(facing, 2.2);
          const sgn = ev.beat === 'slash1' ? 1 : -1;
          this.skills.spawnPhantomSwordSlash(cleaveCenter, yaw, 0.18, sgn * 0.52, 0x38bdf8, 1.0, 1.52, 0.28, sgn * 11.5);
          const arcStart = _s4.set(
            cleaveCenter.x - facing.z * 1.8,
            cleaveCenter.y + 0.4,
            cleaveCenter.z + facing.x * 1.8,
          );
          const arcEnd = _s5.set(
            cleaveCenter.x + facing.z * 1.8,
            cleaveCenter.y - 0.3,
            cleaveCenter.z - facing.x * 1.8,
          );
          this.skills.spawnLightningBolt(arcStart, arcEnd, {
            maxAge: 0.24,
            jag: 0.32,
            width: 0.048,
            branches: 2,
          });
        } else {
          this.skills.launchSwordWave(ev.worldOrigin, facing, { visualOnly: true });
          this.skills.spawnPhantomSwordThrust(ev.worldOrigin, facing, 0xbae6fd, 6.2, 1.25, 0.34);
          this.skills.spawnLightningBolt(
            chestOrigin,
            _s3.copy(chestOrigin).addScaledVector(facing, 4.5),
            { maxAge: 0.24, jag: 0.3, width: 0.05, branches: 2, withLight: true },
          );
        }
      }
      return;
    }

    if (ev.kit === 'normal_bow') {
      if (ev.slot === 1) {
        for (const offset of [-0.14, 0, 0.14]) {
          const c = Math.cos(offset);
          const s = Math.sin(offset);
          const dir = _s3.set(facing.x * c - facing.z * s, 0.02, facing.x * s + facing.z * c).normalize();
          this.arrows?.launchArrow(ev.worldOrigin, dir, monsters, null, false, false, {
            scale: 1.24,
            speed: 38,
            isLightning: true,
            noHoming: true,
            visualOnly: true,
          });
        }
        this.skills.spawnRadialLightningBurst(ev.worldOrigin, 2.4, 5, 0x38bdf8);
      } else if (ev.slot === 2) {
        this.arrows?.launchArrow(ev.worldOrigin, ev.forwardDir, monsters, null, false, false, {
          isSkyShot: true,
          isLightning: true,
          speed: 34,
          maxAge: 0.38,
          visualOnly: true,
        });
        if (ev.beatIndex === 0) {
          const center = this.resolveSkillTargetCenter(entry, 8.5, _s4);
          this.skills.spawnSkyArrowRain(center, null, { visualOnly: true });
        }
      } else if (ev.slot === 3) {
        const ix = pos.x + facing.x * 2.4;
        const iz = pos.z + facing.z * 2.4;
        const impactCenter = _s3.set(ix, this.world.surfaceHeightAt(ix, iz, pos.y), iz);
        const topStart = _s4.set(pos.x, pos.y + 2.2, pos.z);
        this.skills.spawnLightningBolt(topStart, impactCenter, {
          maxAge: 0.32,
          jag: 0.3,
          width: 0.056,
          branches: 2,
          withLight: true,
        });
        this.skills.spawnGroundArrowEruption(impactCenter, this.world.surfaceHeightAt);
        this.world.spawnSlamShockwave(impactCenter, 0x38bdf8);
        this.world.spawnPunchSparks(impactCenter, _up, 24, 0x7dd3fc);
      } else {
        const origin = _s3.set(pos.x, pos.y + 1.35, pos.z);
        const count = 6;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + beatIndex * 0.52;
          const dir = _s4.set(Math.sin(ang), 0.02, Math.cos(ang));
          const launchOrigin = _s5.copy(origin).addScaledVector(dir, 0.6);
          this.arrows?.launchArrow(launchOrigin, dir, monsters, null, false, false, {
            scale: 1.18,
            speed: 34,
            isLightning: true,
            noHoming: true,
            visualOnly: true,
          });
        }
        this.skills.spawnRadialLightningBurst(origin, 6.4, 8, 0x38bdf8);
      }
      return;
    }

    if (ev.kit === 'seraph_sword') {
      if (ev.slot === 1) {
        if (ev.beat === 'twirl_charge') {
          this.skills.spawnHandChargeAura(0.45, true, { getLeftHandPos, getRightHandPos });
          const lPos = entry.char.getLeftHandWorldPos(_s3);
          const rPos = entry.char.getRightHandWorldPos(_s4);
          _s5.copy(lPos).addScaledVector(_up, 2.2);
          this.skills.spawnLightningBolt(lPos, _s5, { maxAge: 0.38, jag: 0.28, width: 0.042, glowHex: 0xbae6fd });
          _s5.copy(rPos).addScaledVector(_up, 2.2);
          this.skills.spawnLightningBolt(rPos, _s5, { maxAge: 0.38, jag: 0.28, width: 0.042, glowHex: 0x38bdf8 });
        } else {
          const burstPos = _s3.set(pos.x, pos.y + 1.35, pos.z);
          this.skills.spawnRadialLightningBurst(burstPos, 8.2, 12, 0x7dd3fc);
          this.skills.spawnPhantomSwordOrbit(pos, pos.y, 0x7dd3fc, 6, 2.8, 1, 0.78, 1.05);
          const groundBurst = _s4.set(pos.x, pos.y + 0.15, pos.z);
          this.world.spawnSlamShockwave(groundBurst, 0x7dd3fc);
          this.world.spawnSlamShockwave(groundBurst, 0xffffff);
          this.world.spawnPunchSparks(burstPos, _up, 28, 0xbae6fd);
        }
      } else if (ev.slot === 2) {
        const hitCenter = _s3.copy(chestOrigin).addScaledVector(facing, 2.3);
        const isRight = ev.beat === 'right_slash';
        this.skills.spawnPhantomSwordSlash(
          hitCenter,
          yaw,
          0.16,
          isRight ? -0.52 : 0.52,
          isRight ? 0xfef08a : 0x38bdf8,
          1.05,
          1.62,
          0.32,
          isRight ? -12.5 : 12.5,
        );
        const p1 = _s4.set(hitCenter.x + (isRight ? 2.2 : -2.2), hitCenter.y + 0.8, hitCenter.z + 0.5);
        const p2 = _s5.set(hitCenter.x + (isRight ? -2.2 : 2.2), hitCenter.y - 0.4, hitCenter.z - 0.5);
        this.skills.spawnLightningBolt(p1, p2, { maxAge: 0.32, jag: 0.38, width: 0.06, branches: 3, withLight: true });
        this.world.spawnSlamShockwave(_s4.set(hitCenter.x, pos.y + 0.12, hitCenter.z), 0x7dd3fc);
      } else if (ev.slot === 3) {
        if (ev.beat === 'left_cleave') {
          const cleaveCenter = _s3.copy(chestOrigin).addScaledVector(facing, 2.0);
          this.skills.spawnPhantomSwordSlash(cleaveCenter, yaw, 0.2, 0.48, 0x7dd3fc, 0.98, 1.48, 0.28, 11.5);
          this.skills.spawnLightningBolt(chestOrigin, cleaveCenter, { maxAge: 0.22, jag: 0.25, width: 0.044 });
        } else if (ev.beat === 'dual_plunge_jump') {
          this.world.spawnPunchSparks(chestOrigin, _up, 20, 0xbae6fd);
        } else {
          const groundPos = _s3.set(pos.x, this.world.surfaceHeightAt(pos.x, pos.z, pos.y), pos.z);
          _s4.set(groundPos.x, groundPos.y + 0.6, groundPos.z);
          this.skills.spawnRadialLightningBurst(_s4, 7.2, 10, 0x38bdf8);
          this.skills.spawnPhantomSwordPlunge(groundPos, yaw, 0x38bdf8, 1.75, 0.16, 0.26, 0.72);
          this.skills.spawnPhantomSwordPlunge(groundPos, yaw, 0xfef08a, 1.75, 0.16, -0.26, 0.72);
          for (let b = 0; b < 5; b++) {
            const a = (b / 5) * Math.PI * 2;
            const bx = groundPos.x + Math.cos(a) * 2.5;
            const bz = groundPos.z + Math.sin(a) * 2.5;
            this.skills.spawnLightningBolt(
              _s5.set(bx, groundPos.y + 12, bz),
              _s4.set(bx, groundPos.y, bz),
              { maxAge: 0.38, jag: 0.44, width: 0.062, branches: 2, withLight: b === 0 },
            );
          }
          this.world.spawnSlamShockwave(groundPos, 0x7dd3fc);
          this.world.spawnSlamShockwave(groundPos, 0xfef08a);
          this.world.spawnPunchSparks(groundPos, _up, 30, 0xbae6fd);
        }
      } else {
        if (ev.beat === 'light_slash') {
          const hitCenter = _s3.copy(chestOrigin).addScaledVector(facing, 2.5);
          const sgn = beatIndex % 2 === 0 ? 1 : -1;
          this.skills.spawnPhantomSwordSlash(hitCenter, yaw, 0.14, sgn * 0.56, 0xbae6fd, 1.05, 1.58, 0.28, sgn * 14.0);
          this.skills.spawnPhantomSwordThrust(chestOrigin, facing, 0xfef08a, 5.2, 1.12, 0.28);
          const offX = (Math.random() - 0.5) * 3.4;
          const offZ = (Math.random() - 0.5) * 3.4;
          _s4.set(hitCenter.x - offX, hitCenter.y + 1.4, hitCenter.z - offZ);
          _s5.set(hitCenter.x + offX, hitCenter.y - 0.5, hitCenter.z + offZ);
          this.skills.spawnLightningBolt(_s4, _s5, {
            maxAge: 0.2,
            jag: 0.3,
            width: 0.048,
            branches: 2,
            withLight: beatIndex === 0,
          });
        } else {
          const dropCenter = this.resolveSkillTargetCenter(entry, 4.8, _s4);
          this.skills.spawnGodDrop(dropCenter, false, { visualOnly: true });
        }
      }
      return;
    }

    // seraph_bow
    if (ev.slot === 1) {
      this.skills.spawnWingBurst(ev.worldOrigin, facing);
      this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
        scale: 2.55,
        speed: 45,
        isLightning: true,
        hitRadius: 2.1,
        noHoming: true,
        visualOnly: true,
      });
      this.skills.spawnRadialLightningBurst(ev.worldOrigin, 3.6, 6, 0x7dd3fc);
    } else if (ev.slot === 2) {
      this.arrows?.launchArrow(ev.worldOrigin, ev.forwardDir, monsters, null, false, true, {
        isSkyShot: true,
        isLightning: true,
        scale: 1.5,
        speed: 38,
        maxAge: 0.36,
        visualOnly: true,
      });
      const dropCenter = this.resolveSkillTargetCenter(entry, 8.5, _s4);
      this.skills.spawnGodDrop(dropCenter, true, { visualOnly: true });
    } else if (ev.slot === 3) {
      const scale = beatIndex === 1 ? 1.28 : beatIndex === 2 ? 1.55 : 1.9;
      this.arrows?.launchArrow(ev.worldOrigin, facing, monsters, null, false, true, {
        scale,
        speed: 40,
        isLightning: true,
        hitRadius: beatIndex === 3 ? 1.75 : 1.35,
        noHoming: true,
        visualOnly: true,
      });
      if (beatIndex >= 2) {
        this.skills.spawnRadialLightningBurst(ev.worldOrigin, beatIndex === 3 ? 5.2 : 3.6, 7, 0x38bdf8);
      }
    } else {
      const cageCenter = this.resolveSkillTargetCenter(entry, 6.5, _s4);
      this.skills.spawnHandChargeAura(1.9, true, { getLeftHandPos, getRightHandPos });
      this.skills.spawnLightningCage(cageCenter, cageCenter.y, { visualOnly: true });
    }
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    getSurfaceHeight: (x: number, z: number, curY?: number) => number,
  ): void {
    for (const entry of this.entries.values()) {
      const pos = entry.char.group.position;
      const dx = entry.targetPos.x - pos.x;
      const dz = entry.targetPos.z - pos.z;

      if (dx * dx + dz * dz > 100) {
        pos.copy(entry.targetPos);
        entry.char.group.rotation.y = entry.targetYaw;
      } else {
        pos.x = THREE.MathUtils.damp(pos.x, entry.targetPos.x, 14, dt);
        pos.z = THREE.MathUtils.damp(pos.z, entry.targetPos.z, 14, dt);
        pos.y = THREE.MathUtils.damp(pos.y, entry.targetPos.y, 16, dt);
        entry.char.group.rotation.y +=
          shortestAngleDiff(entry.char.group.rotation.y, entry.targetYaw) * Math.min(1, dt * 14);
      }

      const gy = getSurfaceHeight(pos.x, pos.z, pos.y);
      const airborne = pos.y > gy + 0.24 || entry.vy > 0.65;
      const landedJustNow = entry.wasAirborne && !airborne;
      entry.wasAirborne = airborne;

      if (landedJustNow && entry.char.isPlunging()) {
        entry.char.notifyPlungeLanded();
        if (entry.char.weaponMode === 'orb') {
          const hitSpot = _s1.set(pos.x, gy, pos.z);
          this.world?.spawnSlamShockwave(hitSpot, 0xa855f7);
          this.skills?.spawnMageStaffSlamLightning(hitSpot, gy, entry.char.transformed);
        } else {
          this.world?.spawnSlamShockwave(_s1.set(pos.x, gy, pos.z), 0x7ef9ff);
          this.world?.spawnPunchSparks(_s1.set(pos.x, gy + 0.35, pos.z), _up, 22, 0xfde047);
        }
      }
      entry.char.setAirborneState(!airborne, entry.vy, landedJustNow);

      if (entry.char.isSliding()) {
        entry.slideSparkTimer -= dt;
        if (entry.slideSparkTimer <= 0) {
          entry.slideSparkTimer = 0.08;
          const backDir = _s1.set(-Math.sin(entry.targetYaw), 0.3, -Math.cos(entry.targetYaw)).normalize();
          _s2.set(pos.x, pos.y + 0.12, pos.z);
          this.world?.spawnPunchSparks(_s2, backDir, 4, 0xd9f99d);
        }
      }

      const speed = Math.hypot(entry.vx, entry.vz);
      const moveIntensity = THREE.MathUtils.clamp(speed / 7.4, 0, 1);
      const isRunning = speed > 4.2;

      entry.char.update(
        dt,
        entry.isDead ? 0 : moveIntensity,
        isRunning,
        (impact) => this.handleRemoteAttackImpact(entry, impact),
        (skillEv) => this.handleRemoteSkillEvent(entry, skillEv),
      );

      if (entry.char.consumeTransformBurstEvent()) {
        const isMage = entry.char.characterClass === 'mage';
        if (entry.char.transformed) {
          this.world?.spawnSlamShockwave(_s1.set(pos.x, pos.y + 0.06, pos.z), isMage ? 0xc084fc : 0x7dd3fc);
          this.world?.spawnPunchSparks(_s1.set(pos.x, pos.y + 1.25, pos.z), _up, 32, isMage ? 0xe879f9 : 0xfef08a);
        } else {
          this.world?.spawnPunchSparks(_s1.set(pos.x, pos.y + 1.15, pos.z), _up, 16, isMage ? 0xc084fc : 0xbae6fd);
        }
      }

      const ratio = THREE.MathUtils.clamp(entry.hp / Math.max(1, entry.maxHp), 0, 1);
      entry.hpFillMesh.scale.x = Math.max(0.001, ratio);
      entry.hpFillMesh.position.x = -(1 - ratio) * 0.49;

      _tmpVec.copy(cameraPos);
      entry.labelGroup.position.y = entry.char.transformed ? 2.45 : 2.24;
      entry.labelGroup.lookAt(_tmpVec);
    }
  }

  public clear(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.removePlayer(id);
    }
  }

  public dispose(): void {
    this.clear();
    this.hpBgGeo.dispose();
    this.hpFillGeo.dispose();
    this.hpBgMat.dispose();
    this.hpFillMat.dispose();
  }
}
