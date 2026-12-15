import React, { useState } from 'react';
import { Bug, Lock, Play, Sparkles } from 'lucide-react';
import type { WeaponMode } from '../../game/character';
import type { CharacterClass } from '../../game/mapData';
import type { QualityLevel, SkillHotbarsConfig } from '../../game/settings';
import { getSkillById, getSkillsForClassAndForm } from '../../game/skillConfig';
import type { SkillKitId, SkillSlot } from '../../game/skills';
import { DIVINE_ELIXIR_ICON_URL, resolveAssetUrl } from '../../config/assetManifest';
import { SkillIconBadge } from './BagItemIcon';
import { formatCountdown } from './OrnateModalFrame';

const VFX_QUALITY_OPTIONS: ReadonlyArray<{ id: QualityLevel; label: string }> = [
  { id: 'low', label: 'ต่ำ' },
  { id: 'medium', label: 'กลาง' },
  { id: 'high', label: 'สูง' },
];

type HotbarSlotDrag = {
  kind: 'slot';
  fromIndex: number;
  form: 'normal' | 'seraph';
};

interface CombatControlsProps {
  chatSlot?: React.ReactNode;
  characterClass?: CharacterClass;
  learnedSkills?: string[];
  skillHotbars?: SkillHotbarsConfig;
  skillCooldownsById?: Record<string, number>;
  vfxQuality?: QualityLevel;
  weaponMode: WeaponMode;
  isTransformed: boolean;
  isDivine: boolean;
  transformScrolls?: number;
  transformRemainingSec?: number;
  isSliding: boolean;
  isAirborne: boolean;
  isPlunging: boolean;
  armorEquipped: boolean;
  comboStep: number;
  hasLockedTarget?: boolean;
  autoAttackActive?: boolean;
  hpPotions?: number;
  divineElixirs?: number;
  hpPotionCooldown?: number;
  hpPotionMaxCooldown?: number;
  hpPotionHotRemaining?: number;
  divineElixirCooldown?: number;
  divineElixirMaxCooldown?: number;
  divineElixirHotRemaining?: number;
  playerHp?: number;
  playerMaxHp?: number;
  skillKit: SkillKitId;
  skillCooldowns: [number, number, number, number];
  skillMaxCooldowns: [number, number, number, number];
  onToggleTransform: () => void;
  onSkillTrigger: (slot: SkillSlot) => void;
  onSkillTriggerById?: (skillId: string) => void;
  onSkillBarSlotTrigger?: (slotIndex: number) => void;
  onAssignHotbarSlot?: (
    characterClass: CharacterClass,
    form: 'normal' | 'seraph',
    slotIndex: number,
    skillId: string,
  ) => void;
  onSwapHotbarSlots?: (
    characterClass: CharacterClass,
    form: 'normal' | 'seraph',
    fromIndex: number,
    toIndex: number,
  ) => void;
  onDebugSkillTrigger?: (skillId: string) => void;
  onDebugAllSkillsCombo?: () => void;
  onVfxQualityChange?: (quality: QualityLevel) => void;
  onUseHpPotion?: () => void;
  onUseDivineElixir?: () => void;
  onSlide: () => void;
  onJump: () => void;
  onPunch: () => void;
}

export const CombatControls: React.FC<CombatControlsProps> = React.memo(({
  chatSlot,
  characterClass = 'knight',
  learnedSkills = ['knight_ds_1'],
  skillHotbars,
  skillCooldownsById = {},
  vfxQuality = 'high',
  weaponMode,
  isTransformed,
  isDivine,
  transformScrolls = 0,
  transformRemainingSec = 0,
  isSliding,
  isAirborne,
  isPlunging,
  armorEquipped,
  comboStep,
  autoAttackActive = false,
  hpPotions = 0,
  divineElixirs = 0,
  hpPotionCooldown = 0,
  hpPotionMaxCooldown = 5,
  hpPotionHotRemaining = 0,
  divineElixirCooldown = 0,
  divineElixirMaxCooldown = 10,
  divineElixirHotRemaining = 0,
  playerHp = 100,
  playerMaxHp = 100,
  skillCooldowns,
  skillMaxCooldowns,
  onToggleTransform,
  onSkillTrigger,
  onSkillTriggerById,
  onSkillBarSlotTrigger,
  onAssignHotbarSlot,
  onSwapHotbarSlots,
  onDebugSkillTrigger,
  onDebugAllSkillsCombo,
  onVfxQualityChange,
  onUseHpPotion,
  onUseDivineElixir,
  onSlide,
  onJump,
  onPunch,
}) => {
  const [attackPressed, setAttackPressed] = useState(false);
  const [jumpPressed, setJumpPressed] = useState(false);
  const [slidePressed, setSlidePressed] = useState(false);
  const [transformPressed, setTransformPressed] = useState(false);
  const [potionPressed, setPotionPressed] = useState(false);
  const [elixirPressed, setElixirPressed] = useState(false);
  const [pressedSlotIdx, setPressedSlotIdx] = useState<number | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<HotbarSlotDrag | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);

  const isBow = characterClass === 'elf' || weaponMode === 'bow';
  const isOrb = characterClass === 'mage' || weaponMode === 'orb';
  const isRanged = isBow || isOrb;
  const activeForm: 'normal' | 'seraph' = isTransformed ? 'seraph' : 'normal';
  const defaultSkills = getSkillsForClassAndForm(characterClass, activeForm);
  const hotbarSkillIds: string[] = skillHotbars
    ? skillHotbars[characterClass][activeForm]
    : defaultSkills.map((s) => s.id);

  const debugNormalSkills = getSkillsForClassAndForm(characterClass, 'normal');
  const debugSeraphSkills = getSkillsForClassAndForm(characterClass, 'seraph');

  const hpCdActive = hpPotionCooldown > 0.05;
  const hpCdRatio = Math.min(1, Math.max(0, hpPotionCooldown / Math.max(0.1, hpPotionMaxCooldown)));
  const hpHotActive = hpPotionHotRemaining > 0.05;
  const canDrinkHpPotion = hpPotions > 0 && playerHp < playerMaxHp && !hpCdActive;

  const elixirCdActive = divineElixirCooldown > 0.05;
  const elixirCdRatio = Math.min(1, Math.max(0, divineElixirCooldown / Math.max(0.1, divineElixirMaxCooldown)));
  const elixirHotActive = divineElixirHotRemaining > 0.05;
  const canDrinkElixir = divineElixirs > 0 && playerHp < playerMaxHp && !elixirCdActive;

  const canActivateTransform = isTransformed || transformScrolls > 0;

  return (
    <div className="pointer-events-none flex shrink-0 items-end gap-2 landscape:gap-3">
      {/* Left Wing of Right Cluster: Chat Panel Stacked Directly Above Enlarged Skill Hotbar */}
      <div className="flex flex-col items-stretch gap-1.5 landscape:gap-2">
        {chatSlot && <div className="flex w-full justify-center">{chatSlot}</div>}

        {/* Enlarged, Extended Ornate Skill Hotbar */}
        <div
          className={`pointer-events-auto flex min-w-[clamp(264px,34vw,470px)] items-center justify-between gap-[clamp(5px,0.85vw,10px)] rounded-xl border px-3 pb-2 pt-1.5 backdrop-blur-xs ${
            isDivine
              ? 'border-sky-400/75 bg-sky-950/75 shadow-[0_8px_24px_rgba(56,189,248,0.42)]'
              : 'border-[#b48947]/80 bg-stone-950/82 shadow-[0_8px_24px_rgba(0,0,0,0.88)]'
          }`}
          aria-label={isTransformed ? 'แถบสกิลแปลงร่าง 4 ช่อง' : 'แถบสกิลหลัก'}
        >
          {hotbarSkillIds.map((skillId, idx) => {
            const sk = getSkillById(skillId);
            const slotNum = idx + 1;
            const isSeraphSkill = sk?.form === 'seraph';
            const isLearned = Boolean(sk && (isSeraphSkill || learnedSkills.includes(sk.id)));

            let cd = 0;
            let maxCd = 1;
            if (sk) {
              if (isSeraphSkill && sk.legacySlot) {
                cd = skillCooldowns[sk.legacySlot - 1] ?? 0;
                maxCd = Math.max(0.1, skillMaxCooldowns[sk.legacySlot - 1] ?? sk.cooldown);
              } else {
                cd = skillCooldownsById[sk.id] ?? 0;
                maxCd = Math.max(0.1, sk.cooldown);
              }
            }
            const onCd = cd > 0.05;
            const cdRatio = Math.min(1, Math.max(0, cd / maxCd));
            const isPressed = pressedSlotIdx === idx;

            return (
              <button
                key={`${activeForm}_${idx}`}
                type="button"
                draggable={Boolean(sk)}
                onPointerDown={(e) => {
                  // Do NOT call e.preventDefault() so browser HTML5 drag-and-drop stays active
                  e.stopPropagation();
                  setPressedSlotIdx(idx);
                }}
                onPointerUp={() => setPressedSlotIdx(null)}
                onPointerLeave={() => setPressedSlotIdx(null)}
                onPointerCancel={() => setPressedSlotIdx(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onSkillBarSlotTrigger) {
                    onSkillBarSlotTrigger(idx);
                  } else if (sk && onSkillTriggerById) {
                    onSkillTriggerById(sk.id);
                  } else if (slotNum >= 1 && slotNum <= 4) {
                    onSkillTrigger(slotNum as SkillSlot);
                  }
                }}
                onDragStart={(e) => {
                  if (!sk) return;
                  const payload: HotbarSlotDrag = {
                    kind: 'slot',
                    fromIndex: idx,
                    form: activeForm,
                  };
                  setDraggingSlot(payload);
                  e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  let rawPayload: { kind?: string; fromIndex?: number; skillId?: string; form?: string } | null =
                    draggingSlot;
                  if (!rawPayload) {
                    try {
                      rawPayload = JSON.parse(e.dataTransfer.getData('text/plain')) as {
                        kind?: string;
                        fromIndex?: number;
                        skillId?: string;
                        form?: string;
                      };
                    } catch {
                      rawPayload = null;
                    }
                  }
                  setDraggingSlot(null);
                  if (!rawPayload) return;
                  if (
                    rawPayload.kind === 'slot' &&
                    typeof rawPayload.fromIndex === 'number' &&
                    rawPayload.fromIndex !== idx &&
                    onSwapHotbarSlots
                  ) {
                    onSwapHotbarSlots(characterClass, activeForm, rawPayload.fromIndex, idx);
                  } else if (rawPayload.kind === 'skill' && rawPayload.skillId && onAssignHotbarSlot) {
                    onAssignHotbarSlot(characterClass, activeForm, idx, rawPayload.skillId);
                  }
                }}
                title={
                  sk
                    ? isLearned
                      ? `[${slotNum}] ${sk.nameTh} (ลากเพื่อสลับช่อง)`
                      : `[${slotNum}] ${sk.nameTh} · เรียนที่ NPC อาจารย์สกิล (Lv.${sk.level})`
                    : `ช่องสกิลว่าง [${slotNum}]`
                }
                aria-label={sk ? `สกิล ${slotNum}: ${sk.nameTh}` : `ช่องสกิลว่าง ${slotNum}`}
                className={`tactile-hud-btn relative aspect-[142/137] h-[clamp(44px,9.6dvh,62px)] w-[clamp(46px,10.0dvh,64px)] shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300 ${
                  !sk
                    ? 'opacity-75'
                    : isLearned && isDivine
                      ? 'drop-shadow-[0_0_8px_rgba(56,189,248,0.65)]'
                      : ''
                }`}
                style={{ transform: isPressed ? 'scale(0.89)' : 'scale(1)' }}
              >
                {/* Sliced Ornate Slot Frame Background */}
                <img
                  src="/ui/hud_4390/skill_slot_frame.png"
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-contain"
                />

                {/* Inner Skill Artwork (true color rendered cleanly inside frame) */}
                <span className="pointer-events-none absolute inset-[13.5%] z-10 block overflow-hidden rounded-[3px] bg-stone-950">
                  {sk ? (
                    <SkillIconBadge
                      icon={sk.icon}
                      alt={sk.nameTh}
                      className="h-full w-full"
                    />
                  ) : null}

                  {sk && !isLearned && (
                    <span className="absolute right-0.5 top-0.5 z-10 inline-flex items-center gap-[1px] rounded border border-amber-400/50 bg-stone-950/90 px-1 py-[1px] text-[8px] font-black leading-none text-amber-200 shadow-sm">
                      <Lock className="h-2.5 w-2.5 text-amber-300" aria-hidden="true" />
                      <span>{sk.level}</span>
                    </span>
                  )}

                  {sk && isLearned && onCd && (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 origin-bottom bg-black/72"
                        style={{ transform: `scaleY(${cdRatio})` }}
                      />
                      <span className="font-display absolute inset-0 z-10 flex items-center justify-center text-xs font-extrabold tabular-nums text-sky-100 drop-shadow-[0_1px_3px_rgba(0,0,0,1)]">
                        {cd.toFixed(1)}
                      </span>
                    </>
                  )}
                </span>

                {/* Bottom-Center Rotated Diamond Slot Index Badge */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute -bottom-[6px] left-1/2 z-20 flex h-[16px] w-[16px] -translate-x-1/2 rotate-45 items-center justify-center rounded-[2px] ${
                    isDivine ? 'knight-slot-diamond-divine' : 'knight-slot-diamond'
                  }`}
                >
                  <span className="font-display -rotate-45 text-[9px] font-black leading-none text-amber-100">
                    {slotNum}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Potions Column neatly beside the Skill Hotbar */}
      {(onUseHpPotion || onUseDivineElixir) && (
        <div className="flex flex-col items-center gap-1.5 pb-1">
          {onUseDivineElixir && (
            <button
              type="button"
              disabled={!canDrinkElixir}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!canDrinkElixir) return;
                setElixirPressed(true);
                onUseDivineElixir();
              }}
              onPointerUp={() => setElixirPressed(false)}
              onPointerLeave={() => setElixirPressed(false)}
              onPointerCancel={() => setElixirPressed(false)}
              aria-label={`ฟื้นฟูเซราฟิมสวรรค์ (G) · ฟื้น 50% นาน 3 วิ · คงเหลือ ${divineElixirs}`}
              title={`ฟื้นฟูเซราฟิมสวรรค์ [G] · ฟื้น HP 50% นาน 3 วิ (คูลดาวน์ 10 วิ · คงเหลือ ${divineElixirs})`}
              className={`tactile-hud-btn knight-hud-circle-ring pointer-events-auto relative aspect-square w-[clamp(32px,7.5dvh,46px)] shrink-0 rounded-full p-1 focus-visible:outline-2 focus-visible:outline-sky-300 ${
                elixirHotActive
                  ? 'knight-hud-circle-ring-divine brightness-120'
                  : canDrinkElixir
                    ? 'brightness-110 drop-shadow-[0_0_10px_rgba(56,189,248,0.55)] hover:brightness-120'
                    : 'cursor-not-allowed opacity-65 grayscale-[30%]'
              }`}
              style={{ transform: elixirPressed ? 'scale(0.89)' : 'scale(1)' }}
            >
              <span className="pointer-events-none relative block h-full w-full overflow-hidden rounded-full">
                <img
                  src={resolveAssetUrl(DIVINE_ELIXIR_ICON_URL)}
                  alt=""
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className={`block h-full w-full select-none object-contain ${
                    elixirCdActive ? 'brightness-40 saturate-50' : ''
                  }`}
                />
                {elixirCdActive && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 origin-bottom bg-black/70"
                      style={{ transform: `scaleY(${elixirCdRatio})` }}
                    />
                    <span className="font-display absolute inset-0 z-10 flex items-center justify-center text-[clamp(9.5px,1.2vw,12.5px)] font-extrabold tabular-nums text-sky-100 drop-shadow-[0_1px_3px_rgba(0,0,0,1)]">
                      {divineElixirCooldown.toFixed(1)}
                    </span>
                  </>
                )}
              </span>
              <span
                aria-hidden="true"
                className="font-display pointer-events-none absolute -top-1 right-0 rounded border border-sky-300/85 bg-stone-950/95 px-1 text-[7px] font-extrabold leading-tight text-sky-200"
              >
                G
              </span>
              <span className="font-display pointer-events-none absolute -bottom-1 right-0 rounded border border-amber-300/85 bg-stone-950/95 px-1 text-[8px] font-extrabold leading-tight tabular-nums text-amber-100">
                {divineElixirs}
              </span>
            </button>
          )}

          {onUseHpPotion && (
            <button
              type="button"
              disabled={!canDrinkHpPotion}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!canDrinkHpPotion) return;
                setPotionPressed(true);
                onUseHpPotion();
              }}
              onPointerUp={() => setPotionPressed(false)}
              onPointerLeave={() => setPotionPressed(false)}
              onPointerCancel={() => setPotionPressed(false)}
              aria-label={`ยาฟื้นพลัง HP (H) · ฟื้น 20% นาน 5 วิ · คงเหลือ ${hpPotions}`}
              title={`ยาฟื้นพลัง HP [H] · ฟื้น 20% นาน 5 วิ (คูลดาวน์ 5 วิ · คงเหลือ ${hpPotions})`}
              className={`tactile-hud-btn knight-hud-circle-ring pointer-events-auto relative aspect-square w-[clamp(32px,7.5dvh,46px)] shrink-0 rounded-full p-1 focus-visible:outline-2 focus-visible:outline-rose-300 ${
                hpHotActive
                  ? 'brightness-120 drop-shadow-[0_0_14px_rgba(74,222,128,0.9)]'
                  : canDrinkHpPotion
                    ? 'brightness-110 drop-shadow-[0_0_10px_rgba(244,63,94,0.55)] hover:brightness-120'
                    : 'cursor-not-allowed opacity-65 grayscale-[30%]'
              }`}
              style={{ transform: potionPressed ? 'scale(0.89)' : 'scale(1)' }}
            >
              <span className="pointer-events-none relative block h-full w-full overflow-hidden rounded-full">
                <img
                  src={resolveAssetUrl('/ui/btn-potion.webp')}
                  alt=""
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className={`block h-full w-full select-none object-contain ${
                    hpCdActive ? 'brightness-40 saturate-50' : ''
                  }`}
                />
                {hpCdActive && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 origin-bottom bg-black/65"
                      style={{ transform: `scaleY(${hpCdRatio})` }}
                    />
                    <span className="font-display absolute inset-0 z-10 flex items-center justify-center text-[clamp(9.5px,1.2vw,12.5px)] font-extrabold tabular-nums text-emerald-100 drop-shadow-[0_1px_3px_rgba(0,0,0,1)]">
                      {hpPotionCooldown.toFixed(1)}
                    </span>
                  </>
                )}
              </span>
              <span
                aria-hidden="true"
                className="font-display pointer-events-none absolute -top-1 right-0 rounded border border-emerald-300/80 bg-stone-950/95 px-1 text-[7px] font-extrabold leading-tight text-emerald-200"
              >
                H
              </span>
              <span className="font-display pointer-events-none absolute -bottom-1 right-0 rounded border border-amber-300/85 bg-stone-950/95 px-1 text-[8px] font-extrabold leading-tight tabular-nums text-amber-100">
                {hpPotions}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Right Wing: Curved Radial Action Cluster matching 4390.png */}
      <div className="relative flex items-end gap-1 pb-0.5 landscape:gap-1.5">
        {/* Lower-Left Satellite: Slide (C) */}
        <div className="relative flex flex-col items-center pb-0.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSlidePressed(true);
              onSlide();
            }}
            onPointerUp={() => setSlidePressed(false)}
            onPointerLeave={() => setSlidePressed(false)}
            onPointerCancel={() => setSlidePressed(false)}
            aria-label="สไลด์ (C)"
            className={`tactile-hud-btn pointer-events-auto relative aspect-[223/207] w-[clamp(52px,12.2dvh,78px)] shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-amber-300 ${
              isSliding
                ? 'brightness-125 drop-shadow-[0_0_14px_rgba(52,211,153,0.9)]'
                : 'drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] hover:brightness-110'
            }`}
            style={{ transform: slidePressed ? 'scale(0.89)' : 'scale(1)' }}
          >
            <img
              src="/ui/hud_4390/btn_slide.png"
              alt="สไลด์"
              draggable={false}
              className="pointer-events-none block h-full w-full select-none object-contain"
            />
            <span
              aria-hidden="true"
              className="font-display pointer-events-none absolute right-1 top-0.5 rounded border border-amber-300/80 bg-stone-950/95 px-1 text-[7.5px] font-extrabold text-amber-200"
            >
              C
            </span>
          </button>
        </div>

        {/* Diagonal Upper Satellite: Jump */}
        <div className="relative -mr-2 -translate-y-8 flex flex-col items-center sm:-translate-y-10">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setJumpPressed(true);
              onJump();
            }}
            onPointerUp={() => setJumpPressed(false)}
            onPointerLeave={() => setJumpPressed(false)}
            onPointerCancel={() => setJumpPressed(false)}
            aria-label="กระโดด"
            className={`tactile-hud-btn pointer-events-auto relative aspect-[221/218] w-[clamp(52px,12.2dvh,78px)] shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-sky-300 ${
              isAirborne || isPlunging
                ? 'brightness-125 drop-shadow-[0_0_14px_rgba(103,232,249,0.9)]'
                : 'drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] hover:brightness-110'
            }`}
            style={{ transform: jumpPressed ? 'scale(0.89)' : 'scale(1)' }}
          >
            <img
              src="/ui/hud_4390/btn_jump.png"
              alt="กระโดด"
              draggable={false}
              className="pointer-events-none block h-full w-full select-none object-contain"
            />
          </button>
        </div>

        {/* Far-Right Column: Transform Medallion stacked above Large Attack Medallion */}
        <div className="flex flex-col items-center gap-0.5">
          <div className="relative flex flex-col items-center">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setTransformPressed(true);
                onToggleTransform();
              }}
              onPointerUp={() => setTransformPressed(false)}
              onPointerLeave={() => setTransformPressed(false)}
              onPointerCancel={() => setTransformPressed(false)}
              aria-pressed={isTransformed}
              aria-label={
                isTransformed
                  ? `คืนร่างปกติ (R) · เหลือ ${formatCountdown(Math.ceil(transformRemainingSec))}`
                  : `แปลงร่างเทวปีก (R) · ใบคัมภีร์ ${transformScrolls} ใบ`
              }
              title={
                isTransformed
                  ? `คืนร่าง (R) · เหลือ ${formatCountdown(Math.ceil(transformRemainingSec))}`
                  : `แปลงร่างเทวปีก (R) · ใช้ใบคัมภีร์ 1 ใบ (มี ${transformScrolls} ใบ)`
              }
              className={`tactile-hud-btn pointer-events-auto relative aspect-[221/206] w-[clamp(54px,12.6dvh,82px)] shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-sky-300 ${
                isDivine
                  ? 'brightness-120 drop-shadow-[0_0_16px_rgba(56,189,248,0.9)]'
                  : canActivateTransform
                    ? 'drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] hover:brightness-110'
                    : 'opacity-65 grayscale-[45%] drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]'
              }`}
              style={{ transform: transformPressed ? 'scale(0.9)' : 'scale(1)' }}
            >
              <img
                src="/ui/hud_4390/btn_transform.png"
                alt="แปลงร่าง"
                draggable={false}
                className="pointer-events-none block h-full w-full select-none object-contain"
              />
              <span
                aria-hidden="true"
                className={`font-display pointer-events-none absolute right-1 top-0.5 rounded border px-1 text-[7.5px] font-extrabold leading-tight ${
                  isDivine
                    ? 'border-sky-200 bg-sky-950/95 text-sky-200'
                    : 'border-amber-300/80 bg-stone-950/95 text-amber-200'
                }`}
              >
                R
              </span>
              {!isTransformed ? (
                <span
                  aria-hidden="true"
                  className={`font-display pointer-events-none absolute left-1 top-0.5 rounded border px-1 text-[7.5px] font-extrabold leading-tight tabular-nums ${
                    transformScrolls > 0
                      ? 'border-amber-300/85 bg-stone-950/95 text-amber-100'
                      : 'border-rose-400/70 bg-rose-950/95 text-rose-200'
                  }`}
                >
                  x{transformScrolls}
                </span>
              ) : transformRemainingSec > 0 ? (
                <span
                  aria-hidden="true"
                  className="font-display pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap rounded border border-sky-300/90 bg-sky-950/95 px-1.5 text-[7.5px] font-extrabold text-sky-100 tabular-nums"
                >
                  {formatCountdown(Math.ceil(transformRemainingSec))}
                </span>
              ) : null}
            </button>
          </div>

          <div className="relative flex flex-col items-center">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setAttackPressed(true);
                onPunch();
              }}
              onPointerUp={() => setAttackPressed(false)}
              onPointerLeave={() => setAttackPressed(false)}
              onPointerCancel={() => setAttackPressed(false)}
              aria-label={
                isOrb
                  ? 'โจมตีระยะไกล (ยิงเวทจากคฑา)'
                  : isBow
                    ? 'โจมตีระยะไกล (ยิงธนู)'
                    : armorEquipped || isDivine
                      ? 'โจมตี (ฟันดาบคู่)'
                      : 'โจมตี'
              }
              className={`tactile-hud-btn pointer-events-auto relative aspect-[308/310] w-[clamp(72px,17.2dvh,112px)] shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-amber-300 ${
                isSliding
                  ? 'brightness-125 drop-shadow-[0_0_16px_rgba(52,211,153,0.9)]'
                  : autoAttackActive
                    ? 'brightness-115 drop-shadow-[0_0_16px_rgba(251,191,36,0.9)]'
                    : isPlunging
                      ? 'drop-shadow-[0_0_14px_rgba(103,232,249,0.8)]'
                      : isDivine
                        ? 'drop-shadow-[0_0_16px_rgba(56,189,248,0.85)]'
                        : 'drop-shadow-[0_5px_14px_rgba(0,0,0,0.9)] hover:brightness-110'
              }`}
              style={{ transform: attackPressed ? 'scale(0.90)' : 'scale(1)' }}
            >
              <img
                src="/ui/hud_4390/btn_attack.png"
                alt="โจมตี"
                draggable={false}
                className="pointer-events-none block h-full w-full select-none object-contain"
              />

              {isSliding ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded border border-emerald-300/90 bg-stone-950/95 px-1.5 py-[1px] text-[7.5px] font-extrabold text-emerald-200 shadow"
                >
                  {isRanged ? 'หันยิง!' : 'หมุนฟัน!'}
                </span>
              ) : autoAttackActive ? (
                <span
                  aria-hidden="true"
                  className="font-display pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded border border-amber-300/90 bg-stone-950/95 px-1.5 py-[1px] text-[7.5px] font-extrabold tracking-wider text-amber-200 shadow"
                >
                  AUTO
                </span>
              ) : null}

              {!isRanged && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-[22%] left-1/2 flex -translate-x-1/2 items-center gap-1"
                >
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`h-1.5 w-1.5 rotate-45 transition-colors duration-150 ${
                        comboStep === step
                          ? isDivine
                            ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.95)]'
                            : 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.95)]'
                          : 'bg-amber-200/25'
                      }`}
                    />
                  ))}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
