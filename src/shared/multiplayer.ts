import type { CharacterClass } from '../game/mapData.ts';
import type {
  ArmorSetTier,
  EquippedGearMap,
  GearPieceSlot,
  MonsterKind,
  UpgradeVisualTier,
} from '../game/progression.ts';

export type ChatChannel = 'all' | 'system' | 'world' | 'guild' | 'party';

export const VALID_CHAT_CHANNELS: ReadonlySet<ChatChannel> = new Set([
  'all',
  'system',
  'world',
  'guild',
  'party',
]);

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  senderLevel: number;
  isGm?: boolean;
  mapId?: string;
  text: string;
  createdAt: number;
}

export interface NetworkPlayerState {
  id: string;
  name: string;
  level: number;
  isGm?: boolean;
  mapId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy?: number;
  vz: number;
  hp: number;
  maxHp: number;
  characterClass?: CharacterClass;
  weaponMode: 'sword' | 'bow' | 'orb';
  armorEquipped: boolean;
  equippedSet: ArmorSetTier;
  equippedGear: EquippedGearMap;
  weaponUpgradeTier?: UpgradeVisualTier;
  armorButterflyTier?: UpgradeVisualTier;
  isTransformed: boolean;
  isSliding: boolean;
  isDead: boolean;
  actionName?: string;
  actionSeq?: number;
}

export type NetworkMonsterAIState = 'patrol' | 'chase' | 'windup' | 'attack' | 'hitstun' | 'dead';

export interface NetworkMonsterState {
  id: string;
  kind: MonsterKind;
  name: string;
  level: number;
  isBoss: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: NetworkMonsterAIState;
  targetPlayerId: string | null;
  bossSlamMode: boolean;
}

export type WorldDropKind =
  | 'gold'
  | 'hp_potion'
  | 'exp_potion'
  | 'mana_shard'
  | 'ancient_key'
  | 'magic_scroll'
  | 'beast_trophy'
  | 'boss_core'
  | 'gear_piece'
  | 'upgrade_stone_normal'
  | 'upgrade_stone_high'
  | 'upgrade_stone_super';

export interface NetworkWorldDrop {
  id: string;
  mapId: string;
  kind: WorldDropKind;
  amount: number;
  gearTier?: ArmorSetTier;
  gearPiece?: GearPieceSlot;
  upgradePlus?: number;
  x: number;
  y: number;
  z: number;
  createdAt: number;
  ownerHintId?: string;
}

export type ClientToServerMessage =
  | { type: 'join_world'; player: NetworkPlayerState }
  | { type: 'switch_map'; mapId: string; x: number; y: number; z: number; yaw: number }
  | { type: 'player_state'; player: NetworkPlayerState }
  | {
      type: 'player_action';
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
  | {
      type: 'crystal_hit';
      mapId: string;
      crystalIdx: number;
      dirX: number;
      dirZ: number;
      tintHex?: number;
    }
  | {
      type: 'monster_hit';
      mapId: string;
      monsterId: string;
      damage: number;
      isCrit: boolean;
      knockX: number;
      knockZ: number;
    }
  | { type: 'pickup_drop'; mapId: string; dropId: string }
  | { type: 'chat_send'; channel: ChatChannel; text: string; isGm?: boolean }
  | { type: 'ping'; t: number };

export type ServerToClientMessage =
  | {
      type: 'world_init';
      selfId: string;
      mapId: string;
      serverTime: number;
      onlineTotal: number;
      players: NetworkPlayerState[];
      monsters: NetworkMonsterState[];
      drops: NetworkWorldDrop[];
      bossNextSpawnSec: number;
      chatHistory: ChatMessage[];
    }
  | {
      type: 'world_tick';
      mapId: string;
      serverTime: number;
      onlineTotal: number;
      players: NetworkPlayerState[];
      monsters: NetworkMonsterState[];
      bossNextSpawnSec: number;
    }
  | { type: 'player_left'; playerId: string }
  | {
      type: 'player_event';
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
  | {
      type: 'crystal_hit';
      mapId: string;
      playerId: string;
      crystalIdx: number;
      dirX: number;
      dirZ: number;
      tintHex: number;
    }
  | {
      type: 'monster_hit_ack';
      mapId: string;
      monsterId: string;
      attackerId: string;
      damage: number;
      isCrit: boolean;
      hp: number;
      maxHp: number;
      killed: boolean;
      xpReward?: number;
    }
  | {
      type: 'monster_attack';
      mapId: string;
      monsterId: string;
      targetPlayerId: string;
      x: number;
      y: number;
      z: number;
      atk: number;
      level: number;
      attackMult: number;
      isBossSlam: boolean;
      isRanged?: boolean;
      vfxColorHex?: number;
    }
  | { type: 'monster_respawn'; mapId: string; monster: NetworkMonsterState }
  | { type: 'drop_spawn'; mapId: string; drop: NetworkWorldDrop }
  | { type: 'drop_removed'; mapId: string; dropId: string; claimedById?: string }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'pong'; t: number; serverTime: number };
