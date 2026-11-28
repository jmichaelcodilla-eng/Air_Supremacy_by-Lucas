export type MusicIntensity = 'hangar' | 'patrol' | 'combat' | 'boss' | 'victory_duck' | 'paused';

export type AudioState =
  | 'HANGAR'
  | 'STATE_NORMAL'
  | 'STATE_BOSS_WARNING'
  | 'STATE_BOSS_COMBAT'
  | 'STATE_VICTORY'
  | 'VICTORY_BRIEFING'
  | 'PAUSED';

export interface Explosion3DOptions {
  kind: 'air' | 'missile' | 'tank' | 'boss' | 'player';
  x: number;
  z: number;
  listenerX?: number;
  listenerZ?: number;
  velocity?: number;
}

type SfxPoolName = 'explosion' | 'weapon' | 'droneMissile' | 'pickup';

const SFX_POOL_CAPS: Record<SfxPoolName, number> = {
  explosion: 9,
  weapon: 7,
  droneMissile: 6,
  pickup: 4,
};

const PRIORITY_LOW = 1;
const PRIORITY_NORMAL = 2;
const PRIORITY_HIGH = 3;
const PRIORITY_CRITICAL = 4;

interface ActiveVoiceEntry {
  endsAtMs: number;
  priority: number;
  stopFn: () => void;
}

/**
 * Centralized Adaptive Military Audio Engine (Lookahead Sample-Accurate Web Audio Scheduler):
 * - Android lifecycle auto-resume listeners (visibilitychange, pageshow, focus, touchstart, pointerdown)
 * - Separate crossfading normalMusicGain & bossMusicGain buses isolated from SFX bursts
 * - Fixed capped SFX voice pools with priority preemption & 55-80ms retrigger cooldowns
 * - Real-time music ducking during explosions, Tactical Bomb strikes, and electric laser surges
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private musicBus: GainNode | null = null;
  private normalMusicGain: GainNode | null = null;
  private bossMusicGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ambientNode: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;

  private pools: Record<SfxPoolName, ActiveVoiceEntry[]> = {
    explosion: [],
    weapon: [],
    droneMissile: [],
    pickup: [],
  };
  private lifecycleBound = false;

  // Sample-accurate Web Audio Lookahead Sequencer (never stalls/stops randomly)
  private schedulerId: number | null = null;
  private nextNoteTime = 0;
  private seqStep = 0;
  private readonly scheduleAheadTime = 0.14;
  private readonly lookaheadMs = 25;

  private audioState: AudioState = 'HANGAR';
  private normalIntensity: 'patrol' | 'combat' = 'patrol';
  private victoryTimeoutId: number | null = null;
  private muted = false;
  private ambientActive = false;
  private lastShotAt = 0;
  private lastDroneMissileAt = 0;
  private lastExplosionAt = 0;
  private lastLaserDuckAt = 0;
  private lastSonicBoomAt = 0;

  constructor() {
    this.bindAndroidLifecycleListeners();
  }

  private onLifecycleWake = () => {
    if (this.muted) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && this.schedulerId === null && this.shouldScheduleMusic()) {
      this.startScheduler();
    }
  };

  private bindAndroidLifecycleListeners() {
    if (this.lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.lifecycleBound = true;
    document.addEventListener('visibilitychange', this.onLifecycleWake);
    window.addEventListener('pageshow', this.onLifecycleWake);
    window.addEventListener('focus', this.onLifecycleWake);
    window.addEventListener('touchstart', this.onLifecycleWake, { passive: true });
    window.addEventListener('pointerdown', this.onLifecycleWake, { passive: true });
  }

  private unbindAndroidLifecycleListeners() {
    if (!this.lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.lifecycleBound = false;
    document.removeEventListener('visibilitychange', this.onLifecycleWake);
    window.removeEventListener('pageshow', this.onLifecycleWake);
    window.removeEventListener('focus', this.onLifecycleWake);
    window.removeEventListener('touchstart', this.onLifecycleWake);
    window.removeEventListener('pointerdown', this.onLifecycleWake);
  }

  private acquireVoice(
    poolName: SfxPoolName,
    priority: number,
    durationMs: number,
    stopFn: () => void
  ): boolean {
    const now = performance.now();
    const pool = this.pools[poolName];
    // Prune expired voices cleanly
    for (let i = pool.length - 1; i >= 0; i--) {
      if (pool[i].endsAtMs <= now) {
        pool.splice(i, 1);
      }
    }

    const cap = SFX_POOL_CAPS[poolName];
    if (pool.length >= cap) {
      let victimIdx = -1;
      let lowestPriority = Infinity;
      let earliestEnd = Infinity;
      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        if (v.priority < lowestPriority || (v.priority === lowestPriority && v.endsAtMs < earliestEnd)) {
          lowestPriority = v.priority;
          earliestEnd = v.endsAtMs;
          victimIdx = i;
        }
      }
      if (victimIdx !== -1 && priority >= lowestPriority) {
        const [victim] = pool.splice(victimIdx, 1);
        try {
          victim.stopFn();
        } catch {
          // ignore
        }
      } else {
        return false;
      }
    }

    pool.push({
      endsAtMs: now + durationMs,
      priority,
      stopFn,
    });
    return true;
  }

  private createOutdoorImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 1.35;
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.45);
        const slap = i === Math.floor(ctx.sampleRate * 0.085) ? 0.45 : 0;
        const white = (Math.random() * 2 - 1) * env + slap;
        lp = lp * 0.62 + white * 0.38;
        data[i] = lp * 0.65;
      }
    }
    return impulse;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 2.0);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  public ensureResumed() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx && this.schedulerId === null && this.shouldScheduleMusic()) {
      this.startScheduler();
    }
  }

  private shouldScheduleMusic(): boolean {
    return (
      !this.muted &&
      (this.audioState === 'HANGAR' ||
        this.audioState === 'STATE_NORMAL' ||
        this.audioState === 'STATE_BOSS_COMBAT' ||
        this.audioState === 'VICTORY_BRIEFING')
    );
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 5.0;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.56;
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 14000;

      this.normalMusicGain = this.ctx.createGain();
      this.normalMusicGain.gain.value = 1.0;

      this.bossMusicGain = this.ctx.createGain();
      this.bossMusicGain.gain.value = 0.0;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.34;

      this.duckGain = this.ctx.createGain();
      this.duckGain.gain.value = 1.0;

      this.normalMusicGain.connect(this.musicFilter);
      this.bossMusicGain.connect(this.musicFilter);
      this.musicFilter.connect(this.musicBus);
      this.musicBus.connect(this.duckGain);
      this.duckGain.connect(this.compressor);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.88;
      this.sfxBus.connect(this.compressor);

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createOutdoorImpulse(this.ctx);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.32;
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.compressor);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.56, this.ctx.currentTime, 0.04);
    }
    if (muted) {
      this.stopScheduler();
      this.stopAmbient();
    } else {
      if (this.ambientActive) this.startAmbient();
      if (this.shouldScheduleMusic()) {
        this.startScheduler();
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setAmbient(enabled: boolean) {
    this.ambientActive = enabled;
    if (enabled && !this.muted) {
      this.startAmbient();
    } else {
      this.stopAmbient();
    }
  }

  private startAmbient() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer || this.ambientNode) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 210;

    const gain = ctx.createGain();
    gain.gain.value = 0.1;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start();

    this.ambientNode = src;
    this.ambientGain = gain;
  }

  private stopAmbient() {
    if (this.ambientNode) {
      try {
        this.ambientNode.stop();
        this.ambientNode.disconnect();
      } catch {
        // ignore
      }
      this.ambientNode = null;
    }
    if (this.ambientGain) {
      this.ambientGain.disconnect();
      this.ambientGain = null;
    }
  }

  /**
   * Real-time audio ducking so explosions, Tactical Bombs, and electric lasers stay crisp over music.
   */
  public duckMusic(durationSec = 0.55, depth = 0.45) {
    if (this.muted || !this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(this.duckGain.gain.value, now);
    this.duckGain.gain.linearRampToValueAtTime(Math.max(0.18, depth), now + 0.03);
    this.duckGain.gain.setTargetAtTime(1.0, now + 0.08, Math.max(0.12, durationSec * 0.42));
  }

  /**
   * Backward-compatible adapter to centralized AudioState machine.
   */
  public setMusicState(intensity: MusicIntensity) {
    if (intensity === 'paused') {
      this.setAudioState('PAUSED');
    } else if (intensity === 'hangar') {
      this.setAudioState('HANGAR');
    } else if (intensity === 'victory_duck') {
      this.setAudioState('VICTORY_BRIEFING');
    } else if (intensity === 'boss') {
      this.setAudioState('STATE_BOSS_COMBAT');
    } else {
      this.normalIntensity = intensity === 'combat' ? 'combat' : 'patrol';
      if (this.audioState === 'STATE_NORMAL') {
        this.applyNormalFilterAndGain();
      } else if (
        this.audioState !== 'STATE_BOSS_WARNING' &&
        this.audioState !== 'STATE_VICTORY'
      ) {
        this.setAudioState('STATE_NORMAL');
      }
    }
  }

  /**
   * Centralized Adaptive Audio State Machine (prevents overlapping tracks cleanly):
   * - HANGAR: warm subdued standby pulse
   * - STATE_NORMAL: 120 BPM dynamic stage track (patrol / combat)
   * - STATE_BOSS_WARNING: 1.5s fade-out of normal music -> radar lock-on ping, subtle rumble, metallic klaxon
   * - STATE_BOSS_COMBAT: distinct 140 BPM high-drama Warlord boss battle track
   * - STATE_VICTORY: cuts boss music immediately -> 2.5s triumphant brass victory stinger -> resumes STATE_NORMAL
   * - VICTORY_BRIEFING: softened warm score during 5-boss theater debrief modal
   * - PAUSED: holds cleanly at muted background floor
   */
  public setAudioState(next: AudioState) {
    if (this.victoryTimeoutId !== null && next !== 'STATE_VICTORY') {
      window.clearTimeout(this.victoryTimeoutId);
      this.victoryTimeoutId = null;
    }

    const prev = this.audioState;
    this.audioState = next;
    if (this.muted) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.musicBus || !this.musicFilter) return;
    const now = ctx.currentTime;

    if (next === 'PAUSED') {
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(0.06, now, 0.18);
      this.musicFilter.frequency.setTargetAtTime(750, now, 0.18);
      this.stopScheduler();
      return;
    }

    if (next === 'HANGAR') {
      this.normalMusicGain?.gain.setTargetAtTime(1.0, now, 0.2);
      this.bossMusicGain?.gain.setTargetAtTime(0.0, now, 0.2);
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(0.18, now, 0.28);
      this.musicFilter.frequency.setTargetAtTime(1350, now, 0.28);
      if (prev !== 'HANGAR') this.seqStep = 0;
      this.startScheduler();
      return;
    }

    if (next === 'VICTORY_BRIEFING') {
      this.normalMusicGain?.gain.setTargetAtTime(1.0, now, 0.25);
      this.bossMusicGain?.gain.setTargetAtTime(0.0, now, 0.25);
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(0.16, now, 0.35);
      this.musicFilter.frequency.setTargetAtTime(1400, now, 0.35);
      this.startScheduler();
      return;
    }

    if (next === 'STATE_BOSS_WARNING') {
      // Smooth 1.5-second fade out of normal stage music, then siren/klaxon
      this.stopScheduler();
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
      this.musicBus.gain.linearRampToValueAtTime(0.001, now + 1.5);
      this.musicFilter.frequency.setTargetAtTime(420, now, 0.6);
      this.playBossWarningSequence();
      return;
    }

    if (next === 'STATE_VICTORY') {
      // Cut Boss Battle track immediately upon Warlord explosion & fire triumphant brass stinger
      this.stopScheduler();
      this.bossMusicGain?.gain.setTargetAtTime(0.0, now, 0.05);
      this.normalMusicGain?.gain.setTargetAtTime(1.0, now, 0.15);
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(0.001, now);
      this.playVictoryStinger();
      this.victoryTimeoutId = window.setTimeout(() => {
        this.victoryTimeoutId = null;
        if (this.audioState === 'STATE_VICTORY') {
          this.normalIntensity = 'patrol';
          this.setAudioState('STATE_NORMAL');
        }
      }, 2600);
      return;
    }

    if (next === 'STATE_BOSS_COMBAT') {
      this.seqStep = 0;
      this.normalMusicGain?.gain.setTargetAtTime(0.0, now, 0.25);
      this.bossMusicGain?.gain.setTargetAtTime(1.0, now, 0.25);
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(Math.max(0.05, this.musicBus.gain.value), now);
      this.musicBus.gain.linearRampToValueAtTime(0.38, now + 0.45);
      this.musicFilter.frequency.setTargetAtTime(15000, now, 0.35);
      this.startScheduler();
      return;
    }

    // STATE_NORMAL
    if (prev !== 'STATE_NORMAL') {
      this.seqStep = 0;
    }
    this.normalMusicGain?.gain.setTargetAtTime(1.0, now, 0.25);
    this.bossMusicGain?.gain.setTargetAtTime(0.0, now, 0.25);
    this.applyNormalFilterAndGain();
    this.startScheduler();
  }

  private applyNormalFilterAndGain() {
    if (!this.ctx || !this.musicBus || !this.musicFilter) return;
    const now = this.ctx.currentTime;
    const targetGain = this.normalIntensity === 'combat' ? 0.34 : 0.27;
    const targetCutoff = this.normalIntensity === 'combat' ? 11500 : 4800;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setTargetAtTime(targetGain, now, 0.38);
    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.38);
  }

  public startBossMusic() {
    this.setAudioState('STATE_BOSS_COMBAT');
  }

  public stopBossMusic() {
    if (this.audioState === 'STATE_BOSS_COMBAT') {
      this.setAudioState('STATE_NORMAL');
    }
  }

  private startScheduler() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.schedulerId !== null) return;
    this.nextNoteTime = ctx.currentTime + 0.04;
    this.schedulerId = window.setInterval(() => {
      if (this.muted || !this.ctx || !this.shouldScheduleMusic()) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
        return;
      }
      // Recover cleanly if tab was backgrounded so notes don't pile up
      if (this.nextNoteTime < this.ctx.currentTime - 0.35) {
        this.nextNoteTime = this.ctx.currentTime + 0.03;
      }
      while (this.nextNoteTime < this.ctx.currentTime + this.scheduleAheadTime) {
        this.scheduleStepAt(this.nextNoteTime);
        const stepSec = this.audioState === 'STATE_BOSS_COMBAT' ? 0.10714 : 0.125; // 140 BPM boss vs 120 BPM normal
        this.nextNoteTime += stepSec;
      }
    }, this.lookaheadMs);
  }

  private stopScheduler() {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private scheduleStepAt(t: number) {
    if (!this.ctx || !this.musicFilter) return;
    const step = this.seqStep % 32;
    this.seqStep++;
    const state = this.audioState;

    // Dark Phrygian D Minor progression (D1=36.71, F1=43.65, G1=49.00, Bb1=58.27, A1=55.00, Eb1=38.89)
    const normalProg = [36.71, 36.71, 43.65, 36.71, 49.0, 49.0, 58.27, 55.0];
    const bossProg = [36.71, 38.89, 43.65, 36.71, 49.0, 58.27, 55.0, 38.89];
    const barRoot = (state === 'STATE_BOSS_COMBAT' ? bossProg : normalProg)[Math.floor(step / 4) % 8];

    if (state === 'HANGAR') {
      if (step % 8 === 0) {
        this.playReeseBass(barRoot * 2, t, 0.72, 0.11);
      }
      if (step % 4 === 0) {
        this.playStaccatoString(step % 16 === 0 ? 293.66 : 349.23, t, 0.32, 0.045);
      }
      return;
    }

    if (state === 'STATE_BOSS_COMBAT') {
      // 140 BPM High-Drama Warlord Boss Track (tight toned-down bass, rapid war drums, brass braams, urgent strings)
      if (step % 2 === 0) {
        this.playReeseBass(barRoot * 2, t, 0.095, 0.14);
      }
      if (step % 4 === 0 || step === 14 || step === 30) {
        this.playIndustrialKick(t, 0.42);
      }
      if (step % 8 === 4 || step % 16 === 14) {
        this.playIndustrialSnare(t, 0.36);
      }
      this.playTacticalHat(t, step % 2 === 0 ? 0.085 : 0.045);

      const bossStrings = [
        293.66, 349.23, 440.0, 466.16, 587.33, 466.16, 440.0, 349.23,
        311.13, 392.0, 466.16, 523.25, 622.25, 587.33, 466.16, 440.0,
      ];
      this.playStaccatoString(bossStrings[step % bossStrings.length], t, 0.09, 0.14);

      if (step === 0 || step === 12 || step === 24) {
        this.playCinematicBrass(barRoot * 2, t, 0.62, 0.22);
      }
      return;
    }

    // STATE_NORMAL or VICTORY_BRIEFING (120 BPM balanced combat soundtrack)
    const isCombat = state === 'STATE_NORMAL' && this.normalIntensity === 'combat';
    const isBriefing = state === 'VICTORY_BRIEFING';

    if (step % 2 === 0) {
      this.playReeseBass(barRoot * 2, t, 0.17, isCombat ? 0.13 : 0.1);
    }
    if (step % 4 === 0) {
      this.playIndustrialKick(t, isCombat ? 0.38 : 0.3);
    }
    if (!isBriefing && isCombat && step % 8 === 4) {
      this.playIndustrialSnare(t, 0.3);
    }
    if (isCombat || isBriefing) {
      this.playTacticalHat(t, step % 2 === 0 ? 0.07 : 0.035);
    } else if (step % 2 === 1) {
      this.playTacticalHat(t, 0.035);
    }

    const stringNotes = [
      293.66, 349.23, 392.0, 440.0, 466.16, 440.0, 392.0, 349.23,
      293.66, 311.13, 349.23, 440.0, 587.33, 523.25, 466.16, 440.0,
    ];
    if ((isCombat && step % 2 === 0) || step % 4 === 2) {
      this.playStaccatoString(stringNotes[step % stringNotes.length], t, 0.13, isCombat ? 0.1 : 0.065);
    }
    if (isCombat && step === 0) {
      this.playCinematicBrass(barRoot * 2, t, 0.58, 0.14);
    }
  }

  private getActiveMusicTarget(): AudioNode {
    if (this.audioState === 'STATE_BOSS_COMBAT' && this.bossMusicGain) {
      return this.bossMusicGain;
    }
    return this.normalMusicGain ?? this.musicFilter!;
  }

  private playReeseBass(freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 1.005, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(140, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + 0.03);
    filter.frequency.exponentialRampToValueAtTime(95, t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.getActiveMusicTarget());

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.02);
    osc2.stop(t + dur + 0.02);
  }

  private playIndustrialKick(t: number, vol: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.085);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(gain);
    gain.connect(this.getActiveMusicTarget());
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private playIndustrialSnare(t: number, vol: number) {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1750, t);
    bp.Q.value = 1.1;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.getActiveMusicTarget());
    if (this.reverbSend) nGain.connect(this.reverbSend);
    noise.start(t);
    noise.stop(t + 0.16);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(210, t);
    body.frequency.exponentialRampToValueAtTime(115, t + 0.075);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(vol * 0.55, t);
    bGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    body.connect(bGain);
    bGain.connect(this.getActiveMusicTarget());
    body.start(t);
    body.stop(t + 0.095);
  }

  private playTacticalHat(t: number, vol: number) {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6400, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.getActiveMusicTarget());
    src.start(t);
    src.stop(t + 0.048);
  }

  private playStaccatoString(freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 1.005, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1550, t);
    bp.Q.value = 1.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(gain);
    gain.connect(this.getActiveMusicTarget());
    if (this.reverbSend) gain.connect(this.reverbSend);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.02);
    osc2.stop(t + dur + 0.02);
  }

  private playCinematicBrass(freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc3.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 1.498, t);
    osc3.frequency.setValueAtTime(freq * 2.004, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, t);
    filter.frequency.exponentialRampToValueAtTime(1650, t + 0.09);
    filter.frequency.exponentialRampToValueAtTime(380, t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.055);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc1.connect(filter);
    osc2.connect(filter);
    osc3.connect(filter);
    filter.connect(gain);
    gain.connect(this.getActiveMusicTarget());
    if (this.reverbSend) gain.connect(this.reverbSend);

    osc1.start(t);
    osc2.start(t);
    osc3.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
    osc3.stop(t + dur + 0.03);
  }

  /**
   * Tactical radar lock-on ping, subtle low rumble, and metallic warning klaxon for Warlord boss warnings.
   */
  private playBossWarningSequence() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const baseTime = ctx.currentTime;

    // Subtle deep approach rumble (toned down cleanly)
    const rumble = ctx.createOscillator();
    rumble.type = 'triangle';
    rumble.frequency.setValueAtTime(74, baseTime);
    rumble.frequency.linearRampToValueAtTime(52, baseTime + 2.4);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.001, baseTime);
    rGain.gain.linearRampToValueAtTime(0.14, baseTime + 0.45);
    rGain.gain.exponentialRampToValueAtTime(0.001, baseTime + 2.5);
    rumble.connect(rGain);
    rGain.connect(this.sfxBus);
    rumble.start(baseTime);
    rumble.stop(baseTime + 2.55);

    // 3x Radar Lock-On Pings + Metallic Klaxon Alerts
    for (let i = 0; i < 3; i++) {
      const t = baseTime + i * 0.72;

      // Radar lock-on ping
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1760, t);
      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.16, t);
      pGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      ping.connect(pGain);
      pGain.connect(this.sfxBus);
      if (this.reverbSend) pGain.connect(this.reverbSend);
      ping.start(t);
      ping.stop(t + 0.18);

      // Metallic warning klaxon sweep
      const klaxon = ctx.createOscillator();
      klaxon.type = 'sawtooth';
      klaxon.frequency.setValueAtTime(410, t + 0.08);
      klaxon.frequency.linearRampToValueAtTime(660, t + 0.34);
      klaxon.frequency.linearRampToValueAtTime(410, t + 0.62);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(920, t + 0.08);
      bp.Q.value = 2.0;

      const kGain = ctx.createGain();
      kGain.gain.setValueAtTime(0.001, t + 0.08);
      kGain.gain.linearRampToValueAtTime(0.22, t + 0.13);
      kGain.gain.exponentialRampToValueAtTime(0.001, t + 0.64);

      klaxon.connect(bp);
      bp.connect(kGain);
      kGain.connect(this.sfxBus);
      if (this.reverbSend) kGain.connect(this.reverbSend);
      klaxon.start(t + 0.08);
      klaxon.stop(t + 0.66);
    }
  }

  public playWarningSiren() {
    this.setAudioState('STATE_BOSS_WARNING');
  }

  /**
   * 2.5-second triumphant military brass victory stinger when a Supreme Warlord is defeated.
   */
  public playVictoryStinger() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const base = ctx.currentTime;
    const fanfare = [
      { freq: 293.66, start: 0.0, dur: 0.24, vol: 0.16 }, // D4
      { freq: 349.23, start: 0.2, dur: 0.24, vol: 0.17 }, // F4
      { freq: 440.0, start: 0.4, dur: 0.28, vol: 0.18 },  // A4
      { freq: 587.33, start: 0.66, dur: 1.75, vol: 0.24 }, // D5 Triumph Hold
    ];

    fanfare.forEach((n) => {
      const t = base + n.start;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'triangle';
      o1.frequency.setValueAtTime(n.freq, t);
      o2.frequency.setValueAtTime(n.freq * 1.498, t);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, t);
      lp.frequency.exponentialRampToValueAtTime(2400, t + 0.1);
      lp.frequency.exponentialRampToValueAtTime(950, t + n.dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(n.vol, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + n.dur);

      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus!);
      if (this.reverbSend) g.connect(this.reverbSend);
      o1.start(t);
      o2.start(t);
      o1.stop(t + n.dur + 0.04);
      o2.stop(t + n.dur + 0.04);
    });
  }

  /**
   * High-impact Tactical Bomb Strike sound: metallic trigger click, warhead release whoosh,
   * cascading stereo detonations, and real-time music ducking.
   */
  public playTacticalBombStrike() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    this.duckMusic(1.6, 0.28);

    const t = ctx.currentTime;
    // Tactile metallic switch click
    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1150, t);
    click.frequency.exponentialRampToValueAtTime(280, t + 0.045);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.24, t);
    cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    click.connect(cGain);
    cGain.connect(this.sfxBus);
    click.start(t);
    click.stop(t + 0.055);

    // 4 staggered cascading stereo 3D detonations across the arena
    const offsets = [-9, 8, -4, 5];
    offsets.forEach((ox, idx) => {
      window.setTimeout(() => {
        if (!this.muted) {
          this.playExplosion3D({
            kind: idx === 0 ? 'boss' : 'missile',
            x: ox,
            z: -12 + idx * 4,
            listenerX: 0,
            listenerZ: 6,
            velocity: 24,
          });
        }
      }, idx * 140);
    });
  }

  /**
   * Electric-blue high-energy arc surge with subtle real-time music ducking.
   */
  public playElectricLaserSurge() {
    const nowMs = performance.now();
    if (nowMs - this.lastLaserDuckAt < 380) return;
    this.lastLaserDuckAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    this.duckMusic(0.32, 0.72);

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1280, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.14);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100, t);
    bp.Q.value = 2.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  /**
   * Compact pneumatic launch & thruster ignition transient for Stealth Drone homing missiles.
   */
  public playDroneMissile() {
    const nowMs = performance.now();
    if (nowMs - this.lastDroneMissileAt < 65) return;
    this.lastDroneMissileAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;

    const t = ctx.currentTime;
    const voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(0.11, t);
    voiceBus.connect(this.sfxBus);

    const allowed = this.acquireVoice('droneMissile', PRIORITY_NORMAL, 160, () => {
      voiceBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.015);
    });
    if (!allowed) {
      voiceBus.disconnect();
      return;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.exponentialRampToValueAtTime(900, t + 0.13);
    bp.Q.value = 1.6;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.55, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(voiceBus);
    noise.start(t);
    noise.stop(t + 0.15);

    const ign = ctx.createOscillator();
    ign.type = 'triangle';
    ign.frequency.setValueAtTime(520, t);
    ign.frequency.exponentialRampToValueAtTime(160, t + 0.09);
    const iGain = ctx.createGain();
    iGain.gain.setValueAtTime(0.42, t);
    iGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    ign.connect(iGain);
    iGain.connect(voiceBus);
    ign.start(t);
    ign.stop(t + 0.11);
  }

  /**
   * Punchy mechanical rotary cannon / railgun transient (pooled & 75ms cooldown guarded).
   */
  public playShot(styleIndex = 0) {
    const nowMs = performance.now();
    if (nowMs - this.lastShotAt < 75) return;
    this.lastShotAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    const t = ctx.currentTime;

    const voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(1.0, t);
    voiceBus.connect(this.sfxBus);

    const allowed = this.acquireVoice('weapon', PRIORITY_LOW, 65, () => {
      voiceBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.01);
    });
    if (!allowed) {
      voiceBus.disconnect();
      return;
    }

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    const baseFreq = 165 + (styleIndex % 3) * 28;
    thump.frequency.setValueAtTime(baseFreq, t);
    thump.frequency.exponentialRampToValueAtTime(58, t + 0.042);

    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.08, t);
    tGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    thump.connect(tGain);
    tGain.connect(voiceBus);
    thump.start(t);
    thump.stop(t + 0.05);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100 + styleIndex * 180, t);
    bp.Q.value = 1.4;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.058, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.038);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(voiceBus);
    noise.start(t);
    noise.stop(t + 0.042);
  }

  /**
   * Warm harmonic crystalline resonance for 'P' Power, 'F' Overdrive, '1UP' Life, and 'D' Drone crystals.
   */
  public playPowerUp(kind: 'P' | 'F' | 'LIFE' | 'B' | 'DRONE' = 'P') {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const t0 = ctx.currentTime;
    const voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(1.0, t0);
    voiceBus.connect(this.sfxBus);

    const allowed = this.acquireVoice('pickup', PRIORITY_HIGH, 420, () => {
      voiceBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
    });
    if (!allowed) {
      voiceBus.disconnect();
      return;
    }

    const chord =
      kind === 'LIFE'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : kind === 'DRONE'
          ? [587.33, 739.99, 880, 1174.66]
          : kind === 'F'
            ? [440, 554.37, 659.25, 880]
            : [440, 587.33, 659.25, 880];

    chord.forEach((freq, idx) => {
      const t = t0 + idx * 0.035;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);

      osc.connect(gain);
      gain.connect(voiceBus);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playCoin() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime;
    const voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(1.0, t);
    voiceBus.connect(this.sfxBus);

    if (!this.acquireVoice('pickup', PRIORITY_LOW, 160, () => voiceBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.015))) {
      voiceBus.disconnect();
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1318.51, t + 0.05);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(gain);
    gain.connect(voiceBus);
    if (this.reverbSend) gain.connect(this.reverbSend);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  public playPlayerScatter() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    const t = ctx.currentTime;
    const voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(1.0, t);
    voiceBus.connect(this.sfxBus);
    this.acquireVoice('pickup', PRIORITY_CRITICAL, 340, () => voiceBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02));

    const freqs = [1480, 1975, 2489, 3135];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.018);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.24 + idx * 0.02);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, t + idx * 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(voiceBus);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(t + idx * 0.018);
      osc.stop(t + 0.3);
    });
  }

  /**
   * Multi-layered realistic 3D spatialized explosion with fixed pool capping, priority preemption,
   * 60ms retrigger guard, stereo panning, sub-bass punch, and real-time music ducking.
   */
  public playExplosion3D(opts: Explosion3DOptions) {
    const isMajor = opts.kind === 'boss' || opts.kind === 'player';
    const nowMs = performance.now();
    if (!isMajor && nowMs - this.lastExplosionAt < 60) return;
    this.lastExplosionAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    const t = ctx.currentTime;

    const priority = isMajor
      ? PRIORITY_CRITICAL
      : opts.kind === 'tank' || opts.kind === 'missile'
        ? PRIORITY_HIGH
        : PRIORITY_NORMAL;

    const lx = opts.listenerX ?? 0;
    const lz = opts.listenerZ ?? 8;
    const dx = opts.x - lx;
    const dz = opts.z - lz;
    const dist = Math.hypot(dx, dz);
    const velBoost = Math.min(25, opts.velocity ?? 10);

    const distGain = isMajor
      ? 1.0
      : Math.max(0.18, Math.min(1.0, 1.0 / (1.0 + dist * 0.044)));
    const airCutoff = Math.max(850, Math.min(10200, 9800 - dist * 160 + velBoost * 40));
    const panVal = Math.max(-0.88, Math.min(0.88, dx / 15.5));

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(panVal, t);

    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.setValueAtTime(airCutoff, t);

    const blastOut = ctx.createGain();
    blastOut.gain.setValueAtTime(distGain, t);

    const allowed = this.acquireVoice('explosion', priority, isMajor ? 1100 : 650, () => {
      blastOut.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.025);
    });
    if (!allowed) {
      airFilter.disconnect();
      panner.disconnect();
      blastOut.disconnect();
      return;
    }

    if (isMajor) {
      this.duckMusic(0.95, 0.36);
    } else if (opts.kind === 'tank' || opts.kind === 'missile') {
      this.duckMusic(0.4, 0.65);
    }

    airFilter.connect(panner);
    panner.connect(blastOut);
    blastOut.connect(this.sfxBus);
    if (this.reverbSend) {
      const revSend = ctx.createGain();
      revSend.gain.value = isMajor ? 0.8 : 0.42 + Math.min(0.35, dist * 0.012);
      blastOut.connect(revSend);
      revSend.connect(this.reverbSend);
    }

    // LAYER 1: Sharp High-Pressure Supersonic Crack
    const crackDur = isMajor ? 0.14 : 0.085;
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;
    const crackHp = ctx.createBiquadFilter();
    crackHp.type = 'bandpass';
    crackHp.frequency.setValueAtTime(opts.kind === 'tank' ? 1450 : 2700, t);
    crackHp.Q.value = 0.85;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(isMajor ? 0.68 : 0.46, t);
    crackGain.gain.exponentialRampToValueAtTime(0.001, t + crackDur);
    crackSrc.connect(crackHp);
    crackHp.connect(crackGain);
    crackGain.connect(airFilter);
    crackSrc.start(t);
    crackSrc.stop(t + crackDur + 0.01);

    // LAYER 2: Balanced Controlled Sub-Bass Punch (toned down cleanly so it never overpowers)
    const subDur = isMajor ? 0.62 : opts.kind === 'tank' ? 0.45 : 0.34;
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(isMajor ? 105 : opts.kind === 'tank' ? 92 : 118, t);
    subOsc.frequency.exponentialRampToValueAtTime(34, t + subDur * 0.85);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(isMajor ? 0.56 : opts.kind === 'tank' ? 0.44 : 0.34, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + subDur);

    subOsc.connect(subGain);
    subGain.connect(airFilter);
    subOsc.start(t);
    subOsc.stop(t + subDur + 0.02);

    // LAYER 3: Tank Armor Tearing Metal Crunch
    if (opts.kind === 'tank') {
      [215, 342, 498].forEach((metalFreq, idx) => {
        const mOsc = ctx.createOscillator();
        mOsc.type = 'sawtooth';
        mOsc.frequency.setValueAtTime(metalFreq, t + 0.015 * idx);
        mOsc.frequency.exponentialRampToValueAtTime(metalFreq * 0.48, t + 0.32);

        const mBp = ctx.createBiquadFilter();
        mBp.type = 'bandpass';
        mBp.frequency.value = metalFreq * 1.4;
        mBp.Q.value = 3.2;

        const mGain = ctx.createGain();
        mGain.gain.setValueAtTime(0.2, t + 0.015 * idx);
        mGain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);

        mOsc.connect(mBp);
        mBp.connect(mGain);
        mGain.connect(airFilter);
        mOsc.start(t + 0.015 * idx);
        mOsc.stop(t + 0.36);
      });
    }

    // Fiery whoosh & debris tail
    const tailDur = isMajor ? 1.05 : 0.62;
    const tailSrc = ctx.createBufferSource();
    tailSrc.buffer = this.noiseBuffer;

    const tailFilter = ctx.createBiquadFilter();
    tailFilter.type = 'bandpass';
    tailFilter.frequency.setValueAtTime(opts.kind === 'tank' ? 820 : 1320, t);
    tailFilter.frequency.exponentialRampToValueAtTime(195, t + tailDur);
    tailFilter.Q.value = 0.75;

    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.01, t);
    tailGain.gain.linearRampToValueAtTime(isMajor ? 0.5 : 0.34, t + 0.028);
    tailGain.gain.exponentialRampToValueAtTime(0.001, t + tailDur);

    tailSrc.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(airFilter);
    tailSrc.start(t);
    tailSrc.stop(t + tailDur + 0.02);

    // Crackling shrapnel debris
    const sparkCount = isMajor ? 5 : 3;
    for (let s = 0; s < sparkCount; s++) {
      const delay = 0.06 + s * (isMajor ? 0.14 : 0.09) + Math.random() * 0.05;
      const spSrc = ctx.createBufferSource();
      spSrc.buffer = this.noiseBuffer;
      const spBp = ctx.createBiquadFilter();
      spBp.type = 'bandpass';
      spBp.frequency.value = 2600 + Math.random() * 1900;
      spBp.Q.value = 2.4;
      const spGain = ctx.createGain();
      spGain.gain.setValueAtTime(0.22 * (1 - s / (sparkCount + 1)), t + delay);
      spGain.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.065);
      spSrc.connect(spBp);
      spBp.connect(spGain);
      spGain.connect(airFilter);
      spSrc.start(t + delay);
      spSrc.stop(t + delay + 0.075);
    }
  }

  /**
   * Deep sub-bass sonic thump & air-pressure shock whoosh when breaking supersonic vapor cone threshold.
   */
  public playSonicBoomThump(panX = 0) {
    const nowMs = performance.now();
    if (nowMs - this.lastSonicBoomAt < 1100) return;
    this.lastSonicBoomAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || !this.noiseBuffer) return;
    const t = ctx.currentTime;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-0.75, Math.min(0.75, panX / 16)), t);

    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(1.0, t);
    panner.connect(boomGain);
    boomGain.connect(this.sfxBus);

    const allowed = this.acquireVoice('explosion', PRIORITY_NORMAL, 420, () => {
      boomGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
    });
    if (!allowed) {
      panner.disconnect();
      boomGain.disconnect();
      return;
    }

    this.duckMusic(0.32, 0.76);

    // Sub-bass sonic boom chest thump (74 Hz -> 27 Hz)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(74, t);
    subOsc.frequency.exponentialRampToValueAtTime(27, t + 0.36);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.01, t);
    subGain.gain.linearRampToValueAtTime(0.46, t + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    subOsc.connect(subGain);
    subGain.connect(panner);
    subOsc.start(t);
    subOsc.stop(t + 0.4);

    // Transonic air-pressure condensation whoosh
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1550, t);
    bp.frequency.exponentialRampToValueAtTime(260, t + 0.24);
    bp.Q.value = 0.9;

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.01, t);
    airGain.gain.linearRampToValueAtTime(0.28, t + 0.018);
    airGain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

    airSrc.connect(bp);
    bp.connect(airGain);
    airGain.connect(panner);
    airSrc.start(t);
    airSrc.stop(t + 0.27);
  }

  public playExplosion(heavy = false) {
    this.playExplosion3D({
      kind: heavy ? 'boss' : 'air',
      x: 0,
      z: 0,
      listenerX: 0,
      listenerZ: 6,
    });
  }

  public shutdown() {
    this.unbindAndroidLifecycleListeners();
    if (this.victoryTimeoutId !== null) {
      window.clearTimeout(this.victoryTimeoutId);
      this.victoryTimeoutId = null;
    }
    this.stopScheduler();
    this.stopAmbient();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.musicBus = null;
      this.normalMusicGain = null;
      this.bossMusicGain = null;
      this.duckGain = null;
      this.musicFilter = null;
      this.sfxBus = null;
      this.reverbNode = null;
      this.reverbSend = null;
    }
  }
}

export { SoundEngine as AudioManager };
