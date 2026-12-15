import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Hammer, Pickaxe, ShoppingBag, Sparkles, Users, Volume2, VolumeX } from 'lucide-react';
import type { AtmosphereMode, CameraPreset, HudSnapshot } from '../game/GameEngine';
import type { BagItemId } from '../game/inventory';
import type { CharacterClass, MapBiome, PortalDef } from '../game/mapData';
import type { GameSettings, SkillHotbarsConfig } from '../game/settings';
import type { ArmorSetTier, GearPieceSlot, GearSlotTier } from '../game/progression';
import type { SkillSlot } from '../game/skills';
import type { ChatChannel, ChatMessage } from '../shared/multiplayer';
import { resolveAssetUrl } from '../config/assetManifest';
import { AssetFailureBanner } from './AssetFailureBanner';
import { MapLoadingOverlay } from './MapLoadingOverlay';
import { CharacterInfoModal } from './hud/CharacterInfoModal';
import { ChatRoomBox } from './hud/ChatRoomBox';
import { CombatControls } from './hud/CombatControls';
import { InventoryModal } from './hud/InventoryModal';
import { KnightMenuModal, type KnightMenuTab } from './hud/KnightMenuModal';
import { PerfProfilerOverlay } from './hud/PerfProfilerOverlay';
import { SettingsModal } from './hud/SettingsModal';
import { SkillMasterModal } from './hud/SkillMasterModal';
import {
  BossStatusFrame,
  DamagePopupsLayer,
  EntryFullscreenModal,
  LevelUpBanner,
  LootDropBanner,
  PlayerStatusFrame,
  RespawnModal,
} from './hud/StatusBars';
import { VirtualJoystick } from './hud/VirtualJoystick';

export interface PortalTransitionState {
  active: boolean;
  targetMapId: string;
  targetMapName: string;
  targetBiome?: MapBiome;
  progressPct: number;
  statusLabel: string;
}

export interface GameHUDProps {
  hud: HudSnapshot;
  playerName?: string;
  chatMessages: ChatMessage[];
  cameraPreset: CameraPreset;
  atmosphere: AtmosphereMode;
  armorEquipped: boolean;
  muted: boolean;
  isFullscreen: boolean;
  entryPromptOpen: boolean;
  portalTransition: PortalTransitionState;
  settings: GameSettings;
  onSettingsChange: (next: GameSettings) => void;
  onEnterLandscapeFullscreen: () => void;
  onDismissEntryPrompt: () => void;
  onUsePortal: (portal: PortalDef) => void;
  onJoystickMove: (x: number, y: number) => void;
  onPunch: () => void;
  onJump: () => void;
  onSlide: () => void;
  onToggleTransform: () => void;
  onSkillTrigger: (slot: SkillSlot) => void;
  onUseHpPotion: () => void;
  onUseDivineElixir: () => void;
  onSendChat: (channel: ChatChannel, text: string) => void;
  onCameraPresetChange: (preset: CameraPreset) => void;
  onZoomStep: (delta: number) => void;
  onSetZoom: (mult: number) => void;
  onToggleFullscreen: () => void;
  onAtmosphereChange: (mode: AtmosphereMode) => void;
  onToggleArmor: () => void;
  onUseItem: (itemId: BagItemId) => boolean;
  onEquipArmorSet: (tier: ArmorSetTier) => { ok: boolean; message: string };
  onEquipGearPiece: (piece: GearPieceSlot, tier: GearSlotTier) => { ok: boolean; message: string };
  onBuyShopItem: (itemId: 'hp_potion' | 'divine_elixir' | 'warp_scroll' | 'mining_gloves' | 'transform_scroll') => boolean;
  onBuyShopGear: (tier: ArmorSetTier, target: GearPieceSlot | 'full_set') => { ok: boolean; message: string };
  onSellInventoryItem: (itemId: BagItemId, sellAll?: boolean) => boolean;
  onOpenBlacksmith: () => void;
  openShopCounter?: number;
  onOpenShop: () => void;
  openSkillMasterCounter?: number;
  onLearnSkill?: (skillId: string) => { ok: boolean; message?: string };
  onSkillTriggerById?: (skillId: string) => void;
  skillHotbars?: SkillHotbarsConfig;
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
  onResetSkillHotbars?: () => void;
  onDebugSkillTrigger?: (skillId: string) => void;
  onDebugAllSkillsCombo?: () => void;
  onStartMining: () => void;
  onToggleAutoMining: () => void;
  onToggleMute: () => void;
  onSwitchCharacter?: () => void;
  onSwitchAccount?: () => void;
  onRespawn: () => void;
  onSetGrassCullDistance: (meters: number) => void;
  onSetGrassLodDistance: (meters: number) => void;
  onSetGrassEnabled: (enabled: boolean) => void;
  isGmAccount?: boolean;
  onGmAddLevels?: (delta: number) => void;
  onGmSetLevel?: (level: number) => void;
  onGmAddGold?: (amount: number) => void;
  onGmSpawnAllItems?: () => void;
  onGmSpawnItem?: (itemId: BagItemId, qty: number) => void;
  onGmMaxUpgrades?: () => void;
}

type TopRightMenuItem = {
  key: 'reward' | 'bag' | 'character' | 'skills' | 'quests' | 'shop' | 'rank' | 'settings';
  targetId: 'bag' | 'character' | KnightMenuTab | 'settings';
  label: string;
  iconSrc: string;
};

const TOP_RIGHT_STRIP: ReadonlyArray<TopRightMenuItem> = [
  { key: 'reward', targetId: 'quests', label: 'รางวัลและภารกิจ (Reward)', iconSrc: '/ui/hud_4390/menu_reward.png' },
  { key: 'bag', targetId: 'bag', label: 'กระเป๋าและอุปกรณ์', iconSrc: '/ui/hud_4390/menu_bag.png' },
  { key: 'character', targetId: 'character', label: 'ข้อมูลตัวละคร', iconSrc: '/ui/hud_4390/menu_character.png' },
  { key: 'skills', targetId: 'skills', label: 'สกิลประจำอาชีพ', iconSrc: '/ui/hud_4390/menu_skills.png' },
  { key: 'quests', targetId: 'quests', label: 'เควสต์และภารกิจ', iconSrc: '/ui/hud_4390/menu_quests.png' },
  { key: 'shop', targetId: 'shop', label: 'ร้านค้า', iconSrc: '/ui/hud_4390/menu_shop.png' },
  { key: 'rank', targetId: 'rank', label: 'กิลด์และเกียรติยศ', iconSrc: '/ui/hud_4390/menu_guild.png' },
  { key: 'settings', targetId: 'settings', label: 'ตั้งค่าเกม', iconSrc: '/ui/hud_4390/menu_settings.png' },
];

export const GameHUD: React.FC<GameHUDProps> = React.memo(({
  hud,
  playerName,
  chatMessages,
  armorEquipped,
  muted,
  isFullscreen,
  entryPromptOpen,
  portalTransition,
  settings,
  onSettingsChange,
  onEnterLandscapeFullscreen,
  onDismissEntryPrompt,
  onUsePortal,
  onJoystickMove,
  onPunch,
  onJump,
  onSlide,
  onToggleTransform,
  onSkillTrigger,
  onUseHpPotion,
  onUseDivineElixir,
  onSendChat,
  onZoomStep,
  onSetZoom,
  onToggleFullscreen,
  onToggleArmor,
  onUseItem,
  onEquipArmorSet,
  onEquipGearPiece,
  onBuyShopItem,
  onBuyShopGear,
  onSellInventoryItem,
  onOpenBlacksmith,
  openShopCounter = 0,
  onOpenShop,
  openSkillMasterCounter = 0,
  onLearnSkill,
  onSkillTriggerById,
  skillHotbars,
  onSkillBarSlotTrigger,
  onAssignHotbarSlot,
  onSwapHotbarSlots,
  onResetSkillHotbars,
  onDebugSkillTrigger,
  onDebugAllSkillsCombo,
  onStartMining,
  onToggleAutoMining,
  onToggleMute,
  onSwitchCharacter,
  onSwitchAccount,
  onRespawn,
  onSetGrassCullDistance,
  onSetGrassLodDistance,
  onSetGrassEnabled,
  isGmAccount = false,
  onGmAddLevels,
  onGmSetLevel,
  onGmAddGold,
  onGmSpawnAllItems,
  onGmSpawnItem,
  onGmMaxUpgrades,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [characterOpen, setCharacterOpen] = useState(false);
  const [knightModalTab, setKnightModalTab] = useState<KnightMenuTab | null>(null);
  const [skillMasterOpen, setSkillMasterOpen] = useState(false);
  const [floorAnnouncement, setFloorAnnouncement] = useState<{
    key: number;
    floor: number;
    title: string;
    subtitle: string;
    direction: 'down' | 'up' | 'enter';
  } | null>(null);
  const prevTempleFloorRef = useRef<number | null>(null);
  const floorBannerIdRef = useRef(0);

  const activeTempleFloor = hud.templeFloor?.floor ?? null;
  useEffect(() => {
    if (activeTempleFloor === null) {
      prevTempleFloorRef.current = null;
      setFloorAnnouncement(null);
      return;
    }
    if (portalTransition.active) return;

    const prev = prevTempleFloorRef.current;
    if (prev === activeTempleFloor) return;

    prevTempleFloorRef.current = activeTempleFloor;
    const direction: 'down' | 'up' | 'enter' =
      prev === null ? 'enter' : activeTempleFloor > prev ? 'down' : 'up';
    const subtitle =
      direction === 'down'
        ? `ลงสู่ชั้น ${activeTempleFloor} · วิหารแห่งฟาโร`
        : direction === 'up'
          ? `กลับขึ้นมาชั้น ${activeTempleFloor} · วิหารแห่งฟาโร`
          : `เข้าสู่ชั้น ${activeTempleFloor} · วิหารแห่งฟาโร`;

    const id = ++floorBannerIdRef.current;
    setFloorAnnouncement({
      key: id,
      floor: activeTempleFloor,
      title: `ชั้น ${activeTempleFloor}`,
      subtitle,
      direction,
    });
  }, [activeTempleFloor, portalTransition.active]);

  useEffect(() => {
    if (!floorAnnouncement) return;
    const timer = window.setTimeout(() => {
      setFloorAnnouncement((curr) => (curr && curr.key === floorAnnouncement.key ? null : curr));
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [floorAnnouncement]);

  useEffect(() => {
    if (openShopCounter > 0) {
      setSettingsOpen(false);
      setBagOpen(false);
      setCharacterOpen(false);
      setSkillMasterOpen(false);
      setKnightModalTab('npc_shop');
    }
  }, [openShopCounter]);

  useEffect(() => {
    if (openSkillMasterCounter > 0) {
      setSettingsOpen(false);
      setBagOpen(false);
      setCharacterOpen(false);
      setKnightModalTab(null);
      setSkillMasterOpen(true);
    }
  }, [openSkillMasterCounter]);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeBag = useCallback(() => setBagOpen(false), []);
  const closeCharacter = useCallback(() => setCharacterOpen(false), []);
  const closeKnightModal = useCallback(() => setKnightModalTab(null), []);
  const closeSkillMaster = useCallback(() => setSkillMasterOpen(false), []);

  // Keyboard shortcut: B / I = Bag & 8-Slot Equipment Window
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'KeyB' || e.code === 'KeyI') {
        e.preventDefault();
        setSettingsOpen(false);
        setCharacterOpen(false);
        setKnightModalTab(null);
        setBagOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleStripPick = useCallback((id: 'bag' | 'character' | KnightMenuTab | 'settings') => {
    setSkillMasterOpen(false);
    if (id === 'settings') {
      setBagOpen(false);
      setCharacterOpen(false);
      setKnightModalTab(null);
      setSettingsOpen((prev) => !prev);
      return;
    }
    setSettingsOpen(false);
    if (id === 'bag') {
      setCharacterOpen(false);
      setKnightModalTab(null);
      setBagOpen((prev) => !prev);
      return;
    }
    if (id === 'character') {
      setBagOpen(false);
      setKnightModalTab(null);
      setCharacterOpen((prev) => !prev);
      return;
    }
    setBagOpen(false);
    setCharacterOpen(false);
    setKnightModalTab((prev) => (prev === id ? null : id));
  }, []);

  const isDivine = hud.isTransformed || hud.isTransforming;
  const totalConsumables = hud.inventory.hpPotions + hud.inventory.divineElixirs;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Floating Combat Damage Numbers */}
      <DamagePopupsLayer popups={hud.damagePopups} />

      {/* Level Up Banner Overlay (Fixed, never pushes HUD) */}
      <LevelUpBanner
        visible={hud.levelUpFlash}
        playerLevel={hud.playerLevel}
        playerAtk={hud.playerAtk}
        playerDef={hud.playerDef}
        playerMaxHp={hud.playerMaxHp}
      />

      {/* Rare Gear Piece Drop Notification */}
      <LootDropBanner popup={hud.recentLootPopup} characterClass={hud.characterClass} />

      {/* Pharaoh Temple Floor Transition Announcement */}
      {floorAnnouncement && !portalTransition.active && (
        <div
          key={floorAnnouncement.key}
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[clamp(74px,13dvh,118px)] z-30 -translate-x-1/2 transition-all duration-200"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-amber-300/80 bg-gradient-to-b from-stone-900/95 via-stone-950/95 to-black/95 px-5 py-2.5 text-center shadow-[0_12px_32px_rgba(245,158,11,0.35)]">
            {floorAnnouncement.direction === 'down' ? (
              <ArrowDown className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            ) : floorAnnouncement.direction === 'up' ? (
              <ArrowUp className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden="true" />
            ) : (
              <Sparkles className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            )}
            <div className="flex flex-col items-center">
              <span className="font-display text-lg font-black tracking-wide text-amber-200 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] sm:text-xl">
                {floorAnnouncement.title}
              </span>
              <span className="text-[11px] font-bold tracking-wide text-amber-100/85 sm:text-xs">
                {floorAnnouncement.subtitle}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Compact Asset Failure Alert (Fixed overlay, never pushes top/center HUD) */}
      <div className="pointer-events-none fixed left-2 top-[clamp(96px,17dvh,138px)] z-30">
        <AssetFailureBanner compact />
      </div>

      {/* Subtle Crimson Damage Vignette */}
      {(hud.hurtFlash > 0.02 || hud.isDead) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 transition-opacity duration-300"
          style={{
            opacity: hud.isDead ? 0.62 : hud.hurtFlash * 0.45,
            boxShadow: 'inset 0 0 110px 32px rgba(153, 27, 27, 0.92)',
          }}
        />
      )}

      {/* Map Transition Overlay showing Map Scene, Map Name & Steady Bottom Loading Line */}
      {portalTransition.active && (
        <MapLoadingOverlay
          mapId={portalTransition.targetMapId}
          mapName={portalTransition.targetMapName}
          biome={portalTransition.targetBiome}
          progressPct={portalTransition.progressPct}
          statusLabel={portalTransition.statusLabel}
        />
      )}

      {/* Immediate Landscape Fullscreen Entry Prompt */}
      {entryPromptOpen && !isFullscreen && !hud.isDead && (
        <EntryFullscreenModal
          isDivine={isDivine}
          onEnterLandscapeFullscreen={onEnterLandscapeFullscreen}
          onDismiss={onDismissEntryPrompt}
        />
      )}

      {/* Fallen Knight Respawn Overlay */}
      {hud.isDead && (
        <RespawnModal
          canRespawn={hud.canRespawn}
          isDivine={isDivine}
          onRespawn={onRespawn}
        />
      )}

      {/* Bag & Independent 8-Slot Equipment Window */}
      {bagOpen && (
        <InventoryModal
          inventory={hud.inventory}
          characterClass={hud.characterClass}
          weaponMode={hud.weaponMode}
          armorEquipped={armorEquipped}
          equippedSet={hud.equippedSet}
          equippedGear={hud.equippedGear}
          isDivine={isDivine}
          playerLevel={hud.playerLevel}
          playerHp={hud.playerHp}
          playerMaxHp={hud.playerMaxHp}
          playerAtk={hud.playerAtk}
          playerDef={hud.playerDef}
          onClose={closeBag}
          onUseItem={onUseItem}
          onEquipArmorSet={onEquipArmorSet}
          onEquipGearPiece={onEquipGearPiece}
          onToggleArmor={onToggleArmor}
          onOpenShop={() => {
            setBagOpen(false);
            setKnightModalTab('npc_shop');
          }}
        />
      )}

      {/* Detailed Character Info / Capabilities / EXP Modal */}
      {characterOpen && (
        <CharacterInfoModal
          playerName={playerName}
          characterClass={hud.characterClass}
          learnedSkills={hud.learnedSkills}
          playerLevel={hud.playerLevel}
          playerHp={hud.playerHp}
          playerMaxHp={hud.playerMaxHp}
          playerExp={hud.playerExp}
          playerExpToNext={hud.playerExpToNext}
          playerAtk={hud.playerAtk}
          playerDef={hud.playerDef}
          weaponMode={hud.weaponMode}
          armorEquipped={armorEquipped}
          equippedSet={hud.equippedSet}
          equippedGear={hud.equippedGear}
          isDivine={isDivine}
          skillKit={hud.skillKit}
          monstersSlain={hud.monstersSlain}
          bossesSlain={hud.bossesSlain}
          manaHits={hud.manaHits}
          highestDamage={hud.highestDamage}
          currentMapName={hud.currentMapName}
          coords={hud.coords}
          inventory={hud.inventory}
          isGmAccount={isGmAccount}
          onClose={closeCharacter}
          onOpenBag={() => {
            setCharacterOpen(false);
            setBagOpen(true);
          }}
        />
      )}

      {/* Knight Menu Codex / Quests / Merchant Shop / Honor Rank Modal */}
      {knightModalTab && (
        <KnightMenuModal
          initialTab={knightModalTab}
          characterClass={hud.characterClass}
          learnedSkills={hud.learnedSkills}
          skillHotbars={skillHotbars ?? hud.skillHotbars}
          onAssignHotbarSlot={onAssignHotbarSlot}
          onSwapHotbarSlots={onSwapHotbarSlots}
          onResetSkillHotbars={onResetSkillHotbars}
          inventory={hud.inventory}
          equippedSet={hud.equippedSet}
          playerLevel={hud.playerLevel}
          playerAtk={hud.playerAtk}
          playerDef={hud.playerDef}
          playerMaxHp={hud.playerMaxHp}
          monstersSlain={hud.monstersSlain}
          bossesSlain={hud.bossesSlain}
          manaHits={hud.manaHits}
          highestDamage={hud.highestDamage}
          skillKit={hud.skillKit}
          weaponMode={hud.weaponMode}
          isDivine={isDivine}
          onClose={closeKnightModal}
          onOpenBag={() => {
            setKnightModalTab(null);
            setBagOpen(true);
          }}
          onBuyItem={onBuyShopItem}
          onBuyGear={onBuyShopGear}
          onSellItem={onSellInventoryItem}
        />
      )}

      {/* Skill Master NPC Modal */}
      {skillMasterOpen && onLearnSkill && (
        <SkillMasterModal
          characterClass={hud.characterClass}
          playerLevel={hud.playerLevel}
          playerGold={hud.inventory.gold}
          learnedSkills={hud.learnedSkills}
          skillHotbars={skillHotbars ?? hud.skillHotbars}
          onAssignHotbarSlot={onAssignHotbarSlot}
          onSwapHotbarSlots={onSwapHotbarSlots}
          onResetSkillHotbars={onResetSkillHotbars}
          onClose={closeSkillMaster}
          onLearnSkill={onLearnSkill}
        />
      )}

      {/* Settings Backdrop & Centered Ornate Modal */}
      {settingsOpen && (
        <SettingsModal
          zoomMultiplier={hud.zoomMultiplier}
          muted={muted}
          isFullscreen={isFullscreen}
          settings={settings}
          onClose={closeSettings}
          onSettingsChange={onSettingsChange}
          onZoomStep={onZoomStep}
          onSetZoom={onSetZoom}
          onToggleMute={onToggleMute}
          onToggleFullscreen={onToggleFullscreen}
          onSwitchCharacter={onSwitchCharacter}
          onSwitchAccount={onSwitchAccount}
          isGmAccount={isGmAccount}
          playerLevel={hud.playerLevel}
          playerGold={hud.inventory.gold}
          onGmAddLevels={onGmAddLevels}
          onGmSetLevel={onGmSetLevel}
          onGmAddGold={onGmAddGold}
          onGmSpawnAllItems={onGmSpawnAllItems}
          onGmSpawnItem={onGmSpawnItem}
          onGmMaxUpgrades={onGmMaxUpgrades}
        />
      )}

      {/* 3D Frame Debugger & Performance Profiler Overlay */}
      {settings.showProfiler && (
        <PerfProfilerOverlay
          perf={hud.perf}
          settings={settings}
          onSettingsChange={onSettingsChange}
          onSetGrassCullDistance={onSetGrassCullDistance}
          onSetGrassLodDistance={onSetGrassLodDistance}
          onSetGrassEnabled={onSetGrassEnabled}
          onClose={() => onSettingsChange({ ...settings, showProfiler: false })}
        />
      )}

      {/* TOP BAR (Locked at top, unaffected by center/bottom HUD or temporary banners) */}
      <div className="hud-safe-pad pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-1 !pb-0 max-[519px]:flex-wrap">
        <div className="flex shrink-0 flex-col items-start gap-0.5">
          <PlayerStatusFrame
            playerName={playerName}
            characterClass={hud.characterClass}
            playerLevel={hud.playerLevel}
            playerHp={hud.playerHp}
            playerMaxHp={hud.playerMaxHp}
            playerExp={hud.playerExp}
            playerExpToNext={hud.playerExpToNext}
            playerAtk={hud.playerAtk}
            playerDef={hud.playerDef}
            monstersSlain={hud.monstersSlain}
            bossesSlain={hud.bossesSlain}
            highestDamage={hud.highestDamage}
            isDivine={isDivine}
            isGmAccount={isGmAccount}
          />
          <div className="flex flex-wrap items-center gap-1.5 px-1.5 text-[10px] font-bold tracking-wide text-amber-200/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <span>{hud.currentMapName}</span>
            {hud.templeFloor && (
              <span
                title={hud.templeFloor.hint}
                className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-stone-950/80 px-1.5 py-[1px] text-[9px] font-extrabold text-amber-200"
              >
                <span>{hud.templeFloor.label}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded border border-emerald-400/35 bg-stone-950/75 px-1.5 py-[1px] text-[9px] font-extrabold text-emerald-200 tabular-nums">
              <Users className="h-2.5 w-2.5 text-emerald-300" aria-hidden="true" />
              <span>ออนไลน์ {hud.onlineCount}</span>
            </span>
          </div>
          {hud.templeFloor && (
            <div className="px-1.5 text-[9px] font-semibold text-amber-200/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              {hud.templeFloor.hint}
            </div>
          )}
        </div>

        <BossStatusFrame lockedTarget={hud.lockedTarget} />

        {/* Top-Right 2x4 Ornate Golden Medallion Grid (from 4390.png) + Mute Toggle */}
        <div className="pointer-events-none relative order-2 flex shrink-0 items-start gap-1.5 landscape:order-3 sm:gap-2">
          <div className="flex items-start gap-1 pt-1 sm:gap-1.5">
            <div className="relative flex flex-col items-center">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleMute();
                }}
                title={muted ? 'ปิดเสียงเกม (กดเพื่อเปิดเสียง)' : 'เปิดเสียงเกม (กดเพื่อปิดเสียง)'}
                aria-label={muted ? 'เปิดเสียงเกม' : 'ปิดเสียงเกม'}
                aria-pressed={!muted}
                className={`tactile-hud-btn knight-hud-circle-ring pointer-events-auto relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-all focus-visible:outline-2 focus-visible:outline-amber-300 landscape:h-[clamp(26px,4.6dvh,36px)] landscape:w-[clamp(26px,4.6dvh,36px)] sm:h-9 sm:w-9 ${
                  muted
                    ? 'border-rose-400/75 text-rose-200 hover:brightness-115'
                    : 'text-amber-200 hover:scale-105 hover:brightness-115'
                }`}
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                )}
              </button>
              <span className="knight-hud-ribbon pointer-events-none -mt-1.5 z-10 whitespace-nowrap rounded-[3px] px-1.5 py-[0.5px] text-[7.5px] font-extrabold leading-tight text-amber-100 sm:text-[8px]">
                {muted ? 'ปิดเสียง' : 'เสียง'}
              </span>
            </div>
          </div>

          <div
            className="pointer-events-none grid shrink-0 grid-cols-4 gap-x-1 gap-y-0.5 sm:gap-x-1.5 sm:gap-y-1"
            aria-label="เมนูหลักมุมขวาบน"
          >
            {TOP_RIGHT_STRIP.map((item) => {
              const isActive =
                (item.key === 'bag' && bagOpen) ||
                (item.key === 'character' && characterOpen) ||
                (item.key === 'settings' && settingsOpen) ||
                (item.key === item.targetId && knightModalTab === item.targetId);

              return (
                <button
                  key={item.key}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleStripPick(item.targetId);
                  }}
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={isActive}
                  className={`tactile-hud-btn pointer-events-auto relative flex h-[clamp(38px,6.8dvh,56px)] w-[clamp(40px,7.2dvh,60px)] shrink-0 items-center justify-center rounded-xl transition-all focus-visible:outline-2 focus-visible:outline-amber-300 ${
                    isActive
                      ? 'scale-105 brightness-120 drop-shadow-[0_0_12px_rgba(251,191,36,0.92)]'
                      : 'hover:scale-105 hover:brightness-112 drop-shadow-[0_3px_8px_rgba(0,0,0,0.8)]'
                  }`}
                >
                  <img
                    src={item.iconSrc}
                    alt=""
                    draggable={false}
                    className={`h-full w-full select-none object-contain ${
                      item.key === 'settings' && settingsOpen ? 'scale-105' : ''
                    }`}
                  />
                  {item.key === 'bag' && totalConsumables > 0 && (
                    <span className="font-display pointer-events-none absolute right-0.5 top-0 rounded border border-amber-300/85 bg-stone-950/95 px-1 text-[7.5px] font-extrabold leading-tight tabular-nums text-amber-200">
                      {totalConsumables}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* CENTER OVERLAY PROMPTS (Fixed center, never shifts top/bottom HUD) */}
      <div className="pointer-events-none fixed left-1/2 top-1/2 z-30 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
        {/* Nearby Warp Portal Tap Button */}
        {hud.nearbyPortal && !portalTransition.active && (
          <div
            className="pointer-events-auto flex justify-center"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onUsePortal(hud.nearbyPortal!)}
              className="knight-ornate-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold text-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.4)] hover:brightness-110 sm:text-sm"
            >
              <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <span>เข้าประตูวาป: {hud.nearbyPortal.label}</span>
            </button>
          </div>
        )}

        {/* Nearby Blacksmith NPC Prompt */}
        {hud.nearbyBlacksmith && !portalTransition.active && (
          <div
            className="pointer-events-auto flex justify-center"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onOpenBlacksmith}
              className="knight-ornate-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold text-amber-100 shadow-[0_8px_24px_rgba(245,158,11,0.35)] hover:brightness-110 sm:text-sm"
            >
              <Hammer className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span>คุยกับช่างตีเหล็ก [E]</span>
            </button>
          </div>
        )}

        {/* Nearby Shopkeeper NPC Prompt */}
        {hud.nearbyShopNpc && !portalTransition.active && (
          <div
            className="pointer-events-auto flex justify-center"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onOpenShop}
              className="knight-ornate-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold text-sky-100 shadow-[0_8px_24px_rgba(56,189,248,0.35)] hover:brightness-110 sm:text-sm"
            >
              <ShoppingBag className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <span>คุยกับร้านค้าจิปาถะ [E]</span>
            </button>
          </div>
        )}

        {/* Nearby Skill Master NPC Prompt */}
        {hud.nearbySkillMaster && !portalTransition.active && (
          <div
            className="pointer-events-auto flex justify-center"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setBagOpen(false);
                setCharacterOpen(false);
                setKnightModalTab(null);
                setSkillMasterOpen(true);
              }}
              className="knight-ornate-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold text-purple-100 shadow-[0_8px_24px_rgba(168,85,247,0.4)] hover:brightness-110 sm:text-sm"
            >
              <BookOpen className="h-4 w-4 text-purple-300" aria-hidden="true" />
              <span>คุยกับอาจารย์สกิล [E]</span>
            </button>
          </div>
        )}

        {/* Crystal Mine Interactive Prompt & Auto-Mining Progress */}
        {(hud.mining.nearbyOreId || hud.mining.active || hud.mining.toast) && !portalTransition.active && (
          <div
            className="pointer-events-auto relative flex w-[min(92vw,360px)] flex-col gap-1.5 rounded-xl border border-sky-400/65 bg-stone-950/92 px-3.5 py-2.5 text-amber-100 shadow-[0_10px_28px_rgba(14,165,233,0.35)]"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {hud.mining.toast && (
              <div className="pointer-events-none absolute -top-9 left-1/2 z-10 max-w-[92vw] -translate-x-1/2 whitespace-nowrap rounded-md border border-emerald-400/60 bg-emerald-950/95 px-3 py-1 text-center text-[10.5px] font-bold text-emerald-200 shadow-lg">
                {hud.mining.toast}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-sky-200">
                <Pickaxe className="h-4 w-4 text-sky-300" aria-hidden="true" />
                <span>{hud.mining.nearbyOreName ?? 'กองแร่ผนึกคริสตั้น'}</span>
              </span>
              <span className="flex items-center gap-1.5 rounded border border-sky-400/35 bg-stone-900 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 tabular-nums">
                <img
                  src={resolveAssetUrl('/ui/drops/crystal-seal-ore.webp')}
                  alt=""
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="h-4 w-4 shrink-0 rounded-sm object-contain"
                />
                <span>ผนึกคริสตั้น: {hud.inventory.crystalSeals.toLocaleString()}</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-amber-100/80">
                เวลาขุด: <strong className="text-sky-300">{hud.mining.durationSec.toFixed(0)} วิ / ชิ้น</strong>
              </span>
              {hud.mining.gloveDurability > 0 ? (
                <span className="font-bold text-emerald-300 tabular-nums">
                  ถุงมือขุดแร่ ({hud.mining.gloveDurability}/100)
                </span>
              ) : (
                <span className="text-amber-200/70">ไม่มีถุงมือขุดแร่</span>
              )}
            </div>

            {hud.mining.active && (
              <div className="space-y-1">
                <div className="h-2.5 w-full overflow-hidden rounded-full border border-sky-400/45 bg-stone-900">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 via-cyan-300 to-amber-300 transition-[width] duration-100"
                    style={{ width: `${Math.round(hud.mining.progress * 100)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-bold text-sky-200 tabular-nums">
                  <span>{hud.mining.autoMode ? 'กำลังขุดแร่อัตโนมัติ...' : 'กำลังขุดแร่...'}</span>
                  <span>{Math.round(hud.mining.progress * 100)}%</span>
                </div>
              </div>
            )}

            {hud.mining.nearbyOreId && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={onStartMining}
                  className="knight-ornate-btn min-w-fit flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-[11px] font-extrabold text-sky-100 hover:brightness-110"
                >
                  ขุดแร่ [E]
                </button>
                <button
                  type="button"
                  onClick={onToggleAutoMining}
                  className={`knight-ornate-btn min-w-fit flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-[11px] font-extrabold hover:brightness-110 ${
                    hud.mining.autoMode
                      ? 'knight-ornate-btn-active text-rose-200'
                      : 'text-amber-100'
                  }`}
                >
                  {hud.mining.autoMode ? 'หยุดออโต้ขุด' : 'ออโต้ขุด'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM HUD (Locked at bottom, unaffected by top/center HUD) */}
      <div className="hud-safe-pad pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 !pt-0">
        <VirtualJoystick isDivine={isDivine} onJoystickMove={onJoystickMove} />

        <CombatControls
          chatSlot={
            <ChatRoomBox
              messages={chatMessages}
              wsConnected={hud.wsConnected}
              onlineCount={hud.onlineCount}
              onSendChat={onSendChat}
            />
          }
          characterClass={hud.characterClass}
          learnedSkills={hud.learnedSkills}
          skillHotbars={skillHotbars ?? hud.skillHotbars}
          skillCooldownsById={hud.skillCooldownsById}
          vfxQuality={hud.vfxQuality}
          weaponMode={hud.weaponMode}
          isTransformed={hud.isTransformed}
          isDivine={isDivine}
          transformScrolls={hud.inventory.transformScrolls}
          transformRemainingSec={hud.transformRemainingSec}
          isSliding={hud.isSliding}
          isAirborne={hud.isAirborne}
          isPlunging={hud.isPlunging}
          armorEquipped={armorEquipped}
          comboStep={hud.comboStep}
          hasLockedTarget={hud.hasLockedTarget}
          autoAttackActive={hud.autoAttackActive}
          hpPotions={hud.inventory.hpPotions}
          divineElixirs={hud.inventory.divineElixirs}
          hpPotionCooldown={hud.hpPotionCooldown}
          hpPotionMaxCooldown={hud.hpPotionMaxCooldown}
          hpPotionHotRemaining={hud.hpPotionHotRemaining}
          divineElixirCooldown={hud.divineElixirCooldown}
          divineElixirMaxCooldown={hud.divineElixirMaxCooldown}
          divineElixirHotRemaining={hud.divineElixirHotRemaining}
          playerHp={hud.playerHp}
          playerMaxHp={hud.playerMaxHp}
          skillKit={hud.skillKit}
          skillCooldowns={hud.skillCooldowns}
          skillMaxCooldowns={hud.skillMaxCooldowns}
          onToggleTransform={onToggleTransform}
          onSkillTrigger={onSkillTrigger}
          onSkillTriggerById={onSkillTriggerById}
          onSkillBarSlotTrigger={onSkillBarSlotTrigger}
          onAssignHotbarSlot={onAssignHotbarSlot}
          onSwapHotbarSlots={onSwapHotbarSlots}
          onDebugSkillTrigger={onDebugSkillTrigger}
          onDebugAllSkillsCombo={onDebugAllSkillsCombo}
          onVfxQualityChange={(q) => onSettingsChange({ ...settings, quality: q })}
          onUseHpPotion={onUseHpPotion}
          onUseDivineElixir={onUseDivineElixir}
          onSlide={onSlide}
          onJump={onJump}
          onPunch={onPunch}
        />
      </div>
    </div>
  );
});

export default GameHUD;
