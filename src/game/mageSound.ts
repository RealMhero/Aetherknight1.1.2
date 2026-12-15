import { playCombatSynthLayer, soundManager } from './soundManager';

export type MageSoundKey =
  | 'mage_basic_attack'
  | 'mage_skill_lv1_arcane_bolt'
  | 'mage_skill_lv10_chain_spark'
  | 'mage_skill_lv15_abyssal_lance'
  | 'mage_skill_lv20_tempest_ring'
  | 'mage_skill_lv25_violet_nova'
  | 'mage_skill_lv30_storm_vortex'
  | 'mage_skill_lv35_thunder_cataclysm'
  | 'mage_skill_lv40_sovereign_aegis_burst'
  | 'mage_skill_lv50_astral_apocalypse'
  | 'mage_transform_enter'
  | 'mage_orb_pulse';

const COOLDOWN_MS: Record<MageSoundKey, number> = {
  mage_basic_attack: 95,
  mage_skill_lv1_arcane_bolt: 110,
  mage_skill_lv10_chain_spark: 120,
  mage_skill_lv15_abyssal_lance: 130,
  mage_skill_lv20_tempest_ring: 130,
  mage_skill_lv25_violet_nova: 150,
  mage_skill_lv30_storm_vortex: 150,
  mage_skill_lv35_thunder_cataclysm: 170,
  mage_skill_lv40_sovereign_aegis_burst: 170,
  mage_skill_lv50_astral_apocalypse: 220,
  mage_transform_enter: 280,
  mage_orb_pulse: 140,
};

let audioCtx: AudioContext | null = null;
let compressorNode: DynamicsCompressorNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let sfxMix = {
  muted: false,
  sfxMuted: false,
  masterVolume: 0.9,
  sfxVolume: 0.9,
};
let subscribed = false;
const lastPlayedAt = new Map<MageSoundKey, number>();
let lastHitPlayedAt = 0;

function ensureMixSubscription(): void {
  if (subscribed) return;
  subscribed = true;
  const syncFromSettings = () => {
    const cur = soundManager.getAudioSettings();
    sfxMix = {
      muted: Boolean(cur.muted),
      sfxMuted: Boolean(cur.sfxMuted),
      masterVolume: cur.masterVolume,
      sfxVolume: cur.sfxVolume,
    };
  };
  syncFromSettings();
  soundManager.subscribeAudioSettings((cur) => {
    sfxMix = {
      muted: Boolean(cur.muted),
      sfxMuted: Boolean(cur.sfxMuted),
      masterVolume: cur.masterVolume,
      sfxVolume: cur.sfxVolume,
    };
  });
}

function getEffectiveGain(): number {
  ensureMixSubscription();
  if (sfxMix.muted || sfxMix.sfxMuted) return 0;
  return Math.max(0, Math.min(1, sfxMix.masterVolume * sfxMix.sfxVolume));
}

function getAudioContext(): { ctx: AudioContext; out: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 14;
      comp.ratio.value = 4.0;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      comp.connect(audioCtx.destination);
      compressorNode = comp;
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return { ctx: audioCtx, out: compressorNode ?? audioCtx.destination };
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) {
    return noiseBuf;
  }
  const len = Math.floor(ctx.sampleRate * 0.9);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    ch[i] = Math.random() * 2 - 1;
  }
  noiseBuf = buf;
  return buf;
}

function scheduleTone(
  ctx: AudioContext,
  out: AudioNode,
  masterGain: number,
  opts: {
    delay?: number;
    duration: number;
    type: OscillatorType;
    f0: number;
    f1: number;
    peakGain: number;
    filterType?: BiquadFilterType;
    filterFreq0?: number;
    filterFreq1?: number;
    q?: number;
    pan?: number;
  },
): void {
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const t1 = t0 + Math.max(0.03, opts.duration);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(Math.max(24, opts.f0), t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(24, opts.f1), t1);

  const level = Math.max(0.0001, opts.peakGain * masterGain);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(level, t0 + Math.min(0.015, opts.duration * 0.22));
  gain.gain.exponentialRampToValueAtTime(0.0001, t1);

  if (opts.filterType) {
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.value = opts.q ?? 2.4;
    filter.frequency.setValueAtTime(opts.filterFreq0 ?? 1400, t0);
    filter.frequency.exponentialRampToValueAtTime(opts.filterFreq1 ?? 600, t1);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }

  let tail: AudioNode = gain;
  if (opts.pan && Math.abs(opts.pan) > 0.03 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, opts.pan)), t0);
    tail.connect(panner);
    tail = panner;
  }

  tail.connect(out);
  osc.start(t0);
  osc.stop(t1 + 0.02);
}

function scheduleElectricNoise(
  ctx: AudioContext,
  out: AudioNode,
  masterGain: number,
  opts: {
    delay?: number;
    duration: number;
    bandFreq0: number;
    bandFreq1: number;
    q?: number;
    peakGain: number;
    pan?: number;
  },
): void {
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const t1 = t0 + Math.max(0.03, opts.duration);
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = opts.q ?? 4.2;
  filter.frequency.setValueAtTime(opts.bandFreq0, t0);
  filter.frequency.exponentialRampToValueAtTime(opts.bandFreq1, t1);

  const gain = ctx.createGain();
  const level = Math.max(0.0001, opts.peakGain * masterGain);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(level, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t1);

  src.connect(filter);
  filter.connect(gain);

  let tail: AudioNode = gain;
  if (opts.pan && Math.abs(opts.pan) > 0.03 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, opts.pan)), t0);
    tail.connect(panner);
    tail = panner;
  }

  tail.connect(out);
  src.start(t0);
  src.stop(t1 + 0.02);
}

export function playMageSound(key: MageSoundKey, volumeScale = 1.0): boolean {
  const effective = getEffectiveGain() * Math.max(0, Math.min(1.5, volumeScale));
  if (effective <= 0.002) return false;

  const now = performance.now();
  const prev = lastPlayedAt.get(key) ?? 0;
  if (now - prev < COOLDOWN_MS[key]) return false;
  lastPlayedAt.set(key, now);

  const audio = getAudioContext();
  if (!audio) return false;
  const { ctx, out } = audio;

  const pitchJitter = 0.96 + Math.random() * 0.08;

  switch (key) {
    case 'mage_basic_attack':
      soundManager.playSfx('lightning_strike_bolt', {
        volume: 0.34 * volumeScale,
        playbackRate: 1.42 * pitchJitter,
        offset: 0.02,
        duration: 0.16,
        cooldownMs: 75,
      });
      soundManager.playSfx('bow_starlight_burst', {
        volume: 0.32 * volumeScale,
        playbackRate: 1.32,
        offset: 0.04,
        duration: 0.18,
        cooldownMs: 85,
      });
      scheduleTone(ctx, out, effective, {
        duration: 0.16,
        type: 'triangle',
        f0: 820 * pitchJitter,
        f1: 310,
        peakGain: 0.21,
        filterType: 'bandpass',
        filterFreq0: 2300,
        filterFreq1: 760,
      });
      scheduleElectricNoise(ctx, out, effective, {
        duration: 0.13,
        bandFreq0: 4100,
        bandFreq1: 1750,
        q: 5.8,
        peakGain: 0.16,
      });
      playCombatSynthLayer('arcane_chime', { volume: 0.28 * volumeScale, pitch: 1.12 });
      return true;

    case 'mage_orb_pulse':
      soundManager.playSfx('bow_starlight_burst', {
        volume: 0.36 * volumeScale,
        playbackRate: 1.16 * pitchJitter,
        duration: 0.24,
        cooldownMs: 110,
      });
      playCombatSynthLayer('arcane_chime', { volume: 0.22 * volumeScale, pitch: 0.96 });
      scheduleTone(ctx, out, effective, {
        duration: 0.2,
        type: 'sine',
        f0: 540 * pitchJitter,
        f1: 1080,
        peakGain: 0.16,
      });
      scheduleElectricNoise(ctx, out, effective, {
        delay: 0.02,
        duration: 0.12,
        bandFreq0: 2900,
        bandFreq1: 4500,
        q: 6,
        peakGain: 0.1,
      });
      return true;

    case 'mage_skill_lv1_arcane_bolt':
      soundManager.playSfx('lightning_strike_bolt', {
        volume: 0.64 * volumeScale,
        playbackRate: 1.16 * pitchJitter,
        duration: 0.38,
      });
      soundManager.playSfx('bow_starlight_burst', {
        volume: 0.44 * volumeScale,
        playbackRate: 1.24,
        duration: 0.28,
      });
      playCombatSynthLayer('sub_punch', { volume: 0.48 * volumeScale });
      playCombatSynthLayer('arcane_chime', { volume: 0.36 * volumeScale, delayMs: 25, pitch: 1.15 });
      scheduleTone(ctx, out, effective, {
        duration: 0.24,
        type: 'sawtooth',
        f0: 880 * pitchJitter,
        f1: 240,
        peakGain: 0.22,
        filterType: 'lowpass',
        filterFreq0: 3400,
        filterFreq1: 680,
      });
      scheduleElectricNoise(ctx, out, effective, {
        duration: 0.18,
        bandFreq0: 4400,
        bandFreq1: 1800,
        q: 4.5,
        peakGain: 0.18,
      });
      return true;

    case 'mage_skill_lv10_chain_spark':
      soundManager.playSfx('lightning_strike_bolt', {
        volume: 0.74 * volumeScale,
        playbackRate: 1.08,
        duration: 0.52,
      });
      soundManager.playSfx('bow_lightning_charge', {
        volume: 0.5 * volumeScale,
        delayMs: 70,
        duration: 0.36,
      });
      playCombatSynthLayer('lightning_crack', { volume: 0.46 * volumeScale, delayMs: 40 });
      for (let i = 0; i < 3; i++) {
        scheduleTone(ctx, out, effective, {
          delay: i * 0.075,
          duration: 0.14,
          type: 'square',
          f0: (1080 + i * 160) * pitchJitter,
          f1: 440,
          peakGain: 0.14,
          filterType: 'bandpass',
          filterFreq0: 2500,
          filterFreq1: 1100,
          pan: (i - 1) * 0.35,
        });
        scheduleElectricNoise(ctx, out, effective, {
          delay: i * 0.075,
          duration: 0.12,
          bandFreq0: 4600,
          bandFreq1: 2200,
          q: 5,
          peakGain: 0.15,
          pan: (i - 1) * 0.35,
        });
      }
      return true;

    case 'mage_skill_lv15_abyssal_lance':
      soundManager.playSfx('lightning_strike_bolt', {
        volume: 0.7 * volumeScale,
        playbackRate: 0.94 * pitchJitter,
        duration: 0.45,
      });
      soundManager.playSfx('slam_heavy_echo', {
        volume: 0.62 * volumeScale,
        delayMs: 75,
        duration: 0.36,
        playbackRate: 1.14,
      });
      playCombatSynthLayer('sub_punch', { volume: 0.58 * volumeScale, delayMs: 65 });
      playCombatSynthLayer('lightning_crack', { volume: 0.44 * volumeScale, delayMs: 40, pitch: 0.88 });
      scheduleTone(ctx, out, effective, {
        duration: 0.28,
        type: 'sawtooth',
        f0: 190 * pitchJitter,
        f1: 620,
        peakGain: 0.2,
        filterType: 'bandpass',
        filterFreq0: 800,
        filterFreq1: 2600,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.09,
        duration: 0.24,
        type: 'triangle',
        f0: 1220,
        f1: 190,
        peakGain: 0.24,
      });
      scheduleElectricNoise(ctx, out, effective, {
        delay: 0.07,
        duration: 0.22,
        bandFreq0: 3800,
        bandFreq1: 950,
        q: 3.5,
        peakGain: 0.2,
      });
      return true;

    case 'mage_skill_lv20_tempest_ring':
      soundManager.playSfx('vfx_sprite_burst', {
        volume: 0.68 * volumeScale,
        playbackRate: 1.16,
        duration: 0.48,
      });
      soundManager.playSfx('lightning_strike_bolt', {
        volume: 0.7 * volumeScale,
        delayMs: 120,
      });
      playCombatSynthLayer('wind_whoosh', { volume: 0.52 * volumeScale, pitch: 1.08 });
      playCombatSynthLayer('heavy_boom', { volume: 0.5 * volumeScale, delayMs: 120 });
      scheduleTone(ctx, out, effective, {
        duration: 0.34,
        type: 'triangle',
        f0: 340 * pitchJitter,
        f1: 860,
        peakGain: 0.2,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.14,
        duration: 0.28,
        type: 'sine',
        f0: 180,
        f1: 58,
        peakGain: 0.28,
      });
      scheduleElectricNoise(ctx, out, effective, {
        delay: 0.08,
        duration: 0.28,
        bandFreq0: 2200,
        bandFreq1: 4400,
        q: 4.5,
        peakGain: 0.18,
      });
      return true;

    case 'mage_skill_lv25_violet_nova':
      soundManager.playSfx('vfx_sprite_burst', {
        volume: 0.78 * volumeScale,
        duration: 0.62,
      });
      soundManager.playSfx('slam_heavy_echo', {
        volume: 0.66 * volumeScale,
        delayMs: 145,
        playbackRate: 0.92,
      });
      playCombatSynthLayer('heavy_boom', { volume: 0.62 * volumeScale, delayMs: 145 });
      playCombatSynthLayer('arcane_chime', { volume: 0.42 * volumeScale, pitch: 0.92 });
      scheduleTone(ctx, out, effective, {
        duration: 0.22,
        type: 'sine',
        f0: 420 * pitchJitter,
        f1: 1120,
        peakGain: 0.18,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.16,
        duration: 0.36,
        type: 'sawtooth',
        f0: 240,
        f1: 44,
        peakGain: 0.28,
        filterType: 'lowpass',
        filterFreq0: 2100,
        filterFreq1: 240,
      });
      scheduleElectricNoise(ctx, out, effective, {
        delay: 0.15,
        duration: 0.3,
        bandFreq0: 3500,
        bandFreq1: 900,
        q: 3,
        peakGain: 0.22,
      });
      return true;

    case 'mage_skill_lv30_storm_vortex':
      soundManager.playSfx('lightning_storm_heavy', {
        volume: 0.76 * volumeScale,
        playbackRate: 1.04,
        duration: 0.85,
      });
      soundManager.playSfx('vfx_sprite_burst', {
        volume: 0.64 * volumeScale,
        delayMs: 90,
        playbackRate: 0.96,
      });
      playCombatSynthLayer('wind_whoosh', { volume: 0.58 * volumeScale, pitch: 0.92 });
      playCombatSynthLayer('lightning_crack', { volume: 0.56 * volumeScale, delayMs: 110 });
      scheduleTone(ctx, out, effective, {
        duration: 0.55,
        type: 'sawtooth',
        f0: 145 * pitchJitter,
        f1: 310,
        peakGain: 0.2,
        filterType: 'bandpass',
        filterFreq0: 480,
        filterFreq1: 1800,
        q: 2.8,
      });
      for (let i = 0; i < 4; i++) {
        scheduleElectricNoise(ctx, out, effective, {
          delay: i * 0.11,
          duration: 0.14,
          bandFreq0: 2400 + i * 400,
          bandFreq1: 1200,
          q: 4.2,
          peakGain: 0.16,
          pan: i % 2 === 0 ? -0.35 : 0.35,
        });
      }
      return true;

    case 'mage_skill_lv35_thunder_cataclysm':
      soundManager.playSfx('lightning_storm_heavy', {
        volume: 0.86 * volumeScale,
      });
      soundManager.playSfx('boss_slam_impact', {
        volume: 0.72 * volumeScale,
        delayMs: 140,
      });
      playCombatSynthLayer('heavy_boom', { volume: 0.68 * volumeScale, delayMs: 120 });
      playCombatSynthLayer('lightning_crack', { volume: 0.6 * volumeScale });
      scheduleTone(ctx, out, effective, {
        duration: 0.44,
        type: 'sawtooth',
        f0: 320 * pitchJitter,
        f1: 42,
        peakGain: 0.3,
        filterType: 'lowpass',
        filterFreq0: 2600,
        filterFreq1: 220,
      });
      scheduleElectricNoise(ctx, out, effective, {
        duration: 0.36,
        bandFreq0: 4800,
        bandFreq1: 750,
        q: 2.8,
        peakGain: 0.26,
      });
      return true;

    case 'mage_skill_lv40_sovereign_aegis_burst':
      soundManager.playSfx('bow_starlight_burst', {
        volume: 0.78 * volumeScale,
        playbackRate: 1.06,
      });
      soundManager.playSfx('lightning_storm_heavy', {
        volume: 0.76 * volumeScale,
        delayMs: 125,
      });
      soundManager.playSfx('slam_heavy_echo', {
        volume: 0.66 * volumeScale,
        delayMs: 155,
      });
      playCombatSynthLayer('divine_chord', { volume: 0.56 * volumeScale });
      playCombatSynthLayer('arcane_chime', { volume: 0.52 * volumeScale, delayMs: 40 });
      playCombatSynthLayer('heavy_boom', { volume: 0.64 * volumeScale, delayMs: 145 });
      scheduleTone(ctx, out, effective, {
        duration: 0.32,
        type: 'triangle',
        f0: 390 * pitchJitter,
        f1: 1040,
        peakGain: 0.2,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.14,
        duration: 0.38,
        type: 'sawtooth',
        f0: 290,
        f1: 54,
        peakGain: 0.28,
        filterType: 'lowpass',
        filterFreq0: 2200,
        filterFreq1: 300,
      });
      return true;

    case 'mage_skill_lv50_astral_apocalypse':
      soundManager.playSfx('vfx_sprite_burst', {
        volume: 0.84 * volumeScale,
      });
      soundManager.playSfx('lightning_storm_heavy', {
        volume: 0.88 * volumeScale,
        delayMs: 185,
      });
      soundManager.playSfx('boss_slam_impact', {
        volume: 0.82 * volumeScale,
        delayMs: 240,
      });
      playCombatSynthLayer('divine_chord', { volume: 0.62 * volumeScale, pitch: 0.88 });
      playCombatSynthLayer('heavy_boom', { volume: 0.78 * volumeScale, delayMs: 220 });
      scheduleTone(ctx, out, effective, {
        duration: 0.38,
        type: 'triangle',
        f0: 260 * pitchJitter,
        f1: 1320,
        peakGain: 0.2,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.24,
        duration: 0.52,
        type: 'sawtooth',
        f0: 220,
        f1: 36,
        peakGain: 0.32,
        filterType: 'lowpass',
        filterFreq0: 2800,
        filterFreq1: 200,
      });
      scheduleElectricNoise(ctx, out, effective, {
        delay: 0.22,
        duration: 0.44,
        bandFreq0: 4600,
        bandFreq1: 680,
        q: 2.6,
        peakGain: 0.26,
      });
      return true;

    case 'mage_transform_enter':
      soundManager.playSfx('lightning_storm_heavy', {
        volume: 0.78 * volumeScale,
        duration: 0.9,
      });
      soundManager.playSfx('bow_starlight_burst', {
        volume: 0.76 * volumeScale,
        delayMs: 85,
      });
      playCombatSynthLayer('divine_chord', { volume: 0.65 * volumeScale });
      playCombatSynthLayer('arcane_chime', { volume: 0.58 * volumeScale, delayMs: 80 });
      scheduleTone(ctx, out, effective, {
        duration: 0.52,
        type: 'triangle',
        f0: 240,
        f1: 960,
        peakGain: 0.22,
      });
      scheduleTone(ctx, out, effective, {
        delay: 0.1,
        duration: 0.45,
        type: 'sine',
        f0: 480,
        f1: 1440,
        peakGain: 0.18,
      });
      return true;
  }
}

export function playMageHitImpactSound(isCrit: boolean, isHeavy: boolean, pan = 0): void {
  const effective = getEffectiveGain();
  if (effective <= 0.002) return;
  const now = performance.now();
  if (now - lastHitPlayedAt < 65) return;
  lastHitPlayedAt = now;

  if (isHeavy || isCrit) {
    soundManager.playSfx('lightning_strike_bolt', {
      volume: isCrit ? 0.66 : 0.56,
      pan,
      duration: 0.34,
      playbackRate: isCrit ? 1.18 : 1.04,
      cooldownMs: 65,
    });
    playCombatSynthLayer('sub_punch', { volume: isCrit ? 0.68 : 0.52, pan });
    playCombatSynthLayer('arcane_chime', { volume: 0.38, pan, pitch: isCrit ? 1.2 : 1.0 });
  } else {
    soundManager.playSfx('impact_snap_hit', {
      volume: 0.54,
      pan,
      duration: 0.22,
      playbackRate: 1.15,
      cooldownMs: 60,
    });
    playCombatSynthLayer('lightning_crack', { volume: 0.42, pan });
  }
}

export function playMageSkillSoundById(skillId: string | null | undefined, slot?: number): boolean {
  switch (skillId) {
    case 'mage_orb_1':
      return playMageSound('mage_skill_lv1_arcane_bolt');
    case 'mage_orb_2':
      return playMageSound('mage_skill_lv10_chain_spark');
    case 'mage_orb_3':
      return playMageSound('mage_skill_lv15_abyssal_lance');
    case 'mage_orb_4':
      return playMageSound('mage_skill_lv20_tempest_ring');
    case 'mage_orb_5':
      return playMageSound('mage_skill_lv25_violet_nova');
    case 'mage_orb_6':
      return playMageSound('mage_skill_lv30_storm_vortex');
    case 'mage_orb_7':
      return playMageSound('mage_skill_lv35_thunder_cataclysm');
    case 'mage_orb_8':
      return playMageSound('mage_skill_lv40_sovereign_aegis_burst');
    case 'mage_orb_9':
      return playMageSound('mage_skill_lv50_astral_apocalypse');
    case 'mage_seraph_1':
      return playMageSound('mage_skill_lv20_tempest_ring', 1.1);
    case 'mage_seraph_2':
      return playMageSound('mage_skill_lv30_storm_vortex', 1.1);
    case 'mage_seraph_3':
      return playMageSound('mage_skill_lv35_thunder_cataclysm', 1.15);
    case 'mage_seraph_4':
      return playMageSound('mage_skill_lv50_astral_apocalypse', 1.2);
    default:
      if (slot === 1) return playMageSound('mage_skill_lv1_arcane_bolt');
      if (slot === 2) return playMageSound('mage_skill_lv10_chain_spark');
      if (slot === 3) return playMageSound('mage_skill_lv25_violet_nova');
      return playMageSound('mage_skill_lv50_astral_apocalypse');
  }
}
