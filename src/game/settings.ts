export type QualityLevel = 'low' | 'medium' | 'high';
export type TargetFps = 'max' | 30 | 45 | 60 | 90 | 120 | 144;

export const FPS_OPTIONS: readonly TargetFps[] = ['max', 60, 90, 120, 144, 30] as const;

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );
  const touchTablet =
    navigator.maxTouchPoints > 1 && Math.min(window.screen.width, window.screen.height) <= 1024;
  return uaMobile || touchTablet;
}

function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

export interface GameSettings {
  quality: QualityLevel;
  targetFps: TargetFps;
  hdrEnabled: boolean;
  freezeScenery: boolean;
  showProfiler: boolean;
  masterVolume: number;
  bgmVolume: number;
  sfxVolume: number;
  sfxMuted: boolean;
  vocalMuted: boolean;
}

export function getDefaultGameSettings(): GameSettings {
  const mobile = isMobileDevice();
  return {
    quality: mobile ? 'medium' : 'high',
    targetFps: 'max',
    hdrEnabled: !mobile,
    freezeScenery: false,
    showProfiler: false,
    masterVolume: 0.9,
    bgmVolume: 0.4,
    sfxVolume: 0.9,
    sfxMuted: false,
    vocalMuted: false,
  };
}

export const DEFAULT_GAME_SETTINGS: GameSettings = getDefaultGameSettings();

const STORAGE_KEY = 'aetherknight_settings_v2';

export function loadGameSettings(): GameSettings {
  const defaults = getDefaultGameSettings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const quality: QualityLevel =
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : defaults.quality;
    const targetFps: TargetFps = 'max';
    return {
      quality,
      targetFps,
      hdrEnabled: typeof parsed.hdrEnabled === 'boolean' ? parsed.hdrEnabled : defaults.hdrEnabled,
      freezeScenery:
        typeof parsed.freezeScenery === 'boolean' ? parsed.freezeScenery : defaults.freezeScenery,
      showProfiler:
        typeof parsed.showProfiler === 'boolean' ? parsed.showProfiler : defaults.showProfiler,
      masterVolume: clampVolume(parsed.masterVolume, defaults.masterVolume),
      bgmVolume: clampVolume(parsed.bgmVolume, defaults.bgmVolume),
      sfxVolume: clampVolume(parsed.sfxVolume, defaults.sfxVolume),
      sfxMuted: false,
      vocalMuted: false,
    };
  } catch {
    return defaults;
  }
}

export function saveGameSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export interface ClassSkillHotbar {
  normal: string[]; // 9 slots for Normal skills
  seraph: string[]; // 4 slots for Transformation skills
}

export interface SkillHotbarsConfig {
  knight: ClassSkillHotbar;
  elf: ClassSkillHotbar;
  mage: ClassSkillHotbar;
}

export function getDefaultSkillHotbars(): SkillHotbarsConfig {
  return {
    knight: {
      normal: Array.from({ length: 9 }, (_, i) => `knight_ds_${i + 1}`),
      seraph: Array.from({ length: 4 }, (_, i) => `knight_seraph_${i + 1}`),
    },
    elf: {
      normal: Array.from({ length: 9 }, (_, i) => `elf_bow_${i + 1}`),
      seraph: Array.from({ length: 4 }, (_, i) => `elf_seraph_${i + 1}`),
    },
    mage: {
      normal: Array.from({ length: 9 }, (_, i) => `mage_orb_${i + 1}`),
      seraph: Array.from({ length: 4 }, (_, i) => `mage_seraph_${i + 1}`),
    },
  };
}

export const DEFAULT_SKILL_HOTBARS: SkillHotbarsConfig = getDefaultSkillHotbars();

const VALID_KNIGHT_NORMAL_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.knight.normal);
const VALID_KNIGHT_SERAPH_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.knight.seraph);
const VALID_ELF_NORMAL_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.elf.normal);
const VALID_ELF_SERAPH_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.elf.seraph);
const VALID_MAGE_NORMAL_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.mage.normal);
const VALID_MAGE_SERAPH_SKILLS = new Set(DEFAULT_SKILL_HOTBARS.mage.seraph);

function sanitizeBarSlots(
  raw: unknown,
  validSet: ReadonlySet<string>,
  defaults: readonly string[],
  length: number,
): string[] {
  const out = new Array<string>(length).fill('');
  const used = new Set<string>();
  if (Array.isArray(raw)) {
    for (let i = 0; i < length; i++) {
      const candidate = raw[i];
      if (typeof candidate === 'string' && validSet.has(candidate) && !used.has(candidate)) {
        out[i] = candidate;
        used.add(candidate);
      }
    }
    // Preserve explicitly cleared empty slots only if caller passed valid array; if completely empty, seed defaults
    const hasAnyValid = out.some((v) => v.length > 0);
    if (!hasAnyValid) {
      return [...defaults];
    }
    return out;
  }
  return [...defaults];
}

export function sanitizeSkillHotbars(raw: unknown): SkillHotbarsConfig {
  const d = getDefaultSkillHotbars();
  if (!raw || typeof raw !== 'object') return d;
  const src = raw as Partial<SkillHotbarsConfig>;
  return {
    knight: {
      normal: sanitizeBarSlots(src.knight?.normal, VALID_KNIGHT_NORMAL_SKILLS, d.knight.normal, 9),
      seraph: sanitizeBarSlots(src.knight?.seraph, VALID_KNIGHT_SERAPH_SKILLS, d.knight.seraph, 4),
    },
    elf: {
      normal: sanitizeBarSlots(src.elf?.normal, VALID_ELF_NORMAL_SKILLS, d.elf.normal, 9),
      seraph: sanitizeBarSlots(src.elf?.seraph, VALID_ELF_SERAPH_SKILLS, d.elf.seraph, 4),
    },
    mage: {
      normal: sanitizeBarSlots(src.mage?.normal, VALID_MAGE_NORMAL_SKILLS, d.mage.normal, 9),
      seraph: sanitizeBarSlots(src.mage?.seraph, VALID_MAGE_SERAPH_SKILLS, d.mage.seraph, 4),
    },
  };
}

export interface PlayerPreferences {
  cameraPreset: 'close' | 'standard' | 'scenic';
  atmosphere: 'day' | 'twilight';
  muted: boolean;
  sfxMuted?: boolean;
  vocalMuted?: boolean;
  quality: QualityLevel;
  targetFps: TargetFps;
  hdrEnabled: boolean;
  freezeScenery: boolean;
  showProfiler: boolean;
  masterVolume: number;
  bgmVolume: number;
  sfxVolume: number;
  skillHotbars?: SkillHotbarsConfig;
}

const PREFS_KEY_PREFIX = 'aetherknight_user_prefs_v1_';

export function sanitizePlayerPreferences(raw: unknown, userId = ''): PlayerPreferences {
  const base = loadGameSettings();
  const defaults: PlayerPreferences = {
    cameraPreset: 'standard',
    atmosphere: 'day',
    muted: false,
    sfxMuted: base.sfxMuted,
    vocalMuted: base.vocalMuted,
    quality: base.quality,
    targetFps: base.targetFps,
    hdrEnabled: base.hdrEnabled,
    freezeScenery: base.freezeScenery,
    showProfiler: base.showProfiler,
    masterVolume: base.masterVolume,
    bgmVolume: base.bgmVolume,
    sfxVolume: base.sfxVolume,
    skillHotbars: getDefaultSkillHotbars(),
  };
  let candidate = raw;
  if ((!candidate || typeof candidate !== 'object') && userId) {
    try {
      const localRaw = window.localStorage.getItem(`${PREFS_KEY_PREFIX}${userId}`);
      if (localRaw) candidate = JSON.parse(localRaw);
    } catch {
      // Ignore malformed local preferences
    }
  }
  if (!candidate || typeof candidate !== 'object') return defaults;
  const parsed = candidate as Partial<PlayerPreferences>;
  return {
    cameraPreset:
      parsed.cameraPreset === 'close' ||
      parsed.cameraPreset === 'standard' ||
      parsed.cameraPreset === 'scenic'
        ? parsed.cameraPreset
        : defaults.cameraPreset,
    atmosphere:
      parsed.atmosphere === 'day' || parsed.atmosphere === 'twilight'
        ? parsed.atmosphere
        : defaults.atmosphere,
    muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
    sfxMuted: false,
    vocalMuted: false,
    quality:
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : defaults.quality,
    targetFps: 'max',
    hdrEnabled: typeof parsed.hdrEnabled === 'boolean' ? parsed.hdrEnabled : defaults.hdrEnabled,
    freezeScenery:
      typeof parsed.freezeScenery === 'boolean' ? parsed.freezeScenery : defaults.freezeScenery,
    showProfiler:
      typeof parsed.showProfiler === 'boolean' ? parsed.showProfiler : defaults.showProfiler,
    masterVolume: clampVolume(parsed.masterVolume, defaults.masterVolume),
    bgmVolume: clampVolume(parsed.bgmVolume, defaults.bgmVolume),
    sfxVolume: clampVolume(parsed.sfxVolume, defaults.sfxVolume),
    skillHotbars: sanitizeSkillHotbars(parsed.skillHotbars),
  };
}

export function loadPlayerPreferences(userId: string): PlayerPreferences {
  return sanitizePlayerPreferences(null, userId);
}

export function savePlayerPreferences(userId: string, prefs: PlayerPreferences): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(`${PREFS_KEY_PREFIX}${userId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

