import { GameMode, WeaponId } from '../types';

interface MusicTheme {
  bpm: number;
  bass: number[]; // MIDI note numbers (0 = rest)
  marimba: number[];
  lead: number[];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  marimbaGain: number;
  leadGain: number;
  kickGain: number;
}

const MUSIC_THEMES: Record<GameMode, MusicTheme> = {
  // HUB: Light, breezy, sunny island marimba chill groove (104 BPM, C major pentatonic)
  hub: {
    bpm: 104,
    bass: [48, 0, 0, 0, 55, 0, 0, 0, 53, 0, 0, 0, 55, 0, 50, 0],
    marimba: [72, 0, 76, 79, 0, 76, 81, 0, 79, 0, 76, 74, 72, 0, 74, 0],
    lead: [84, 0, 0, 0, 79, 0, 0, 0, 81, 0, 0, 0, 79, 0, 0, 0],
    leadWave: 'sine',
    bassWave: 'sine',
    marimbaGain: 0.14,
    leadGain: 0.06,
    kickGain: 0.1
  },
  // ADVENTURE: Energetic upbeat climbing rhythm & bright bouncy synth (130 BPM, G major)
  adventure: {
    bpm: 130,
    bass: [43, 0, 43, 50, 48, 0, 50, 47, 45, 0, 48, 50, 52, 0, 50, 47],
    marimba: [67, 71, 74, 79, 76, 74, 71, 74, 69, 72, 76, 81, 79, 76, 74, 71],
    lead: [79, 83, 86, 0, 88, 86, 83, 79, 81, 84, 86, 0, 91, 88, 86, 83],
    leadWave: 'triangle',
    bassWave: 'triangle',
    marimbaGain: 0.16,
    leadGain: 0.13,
    kickGain: 0.22
  },
  // SKY WAR: Heroic high-speed arcade dogfight anthem (144 BPM, D major / mixolydian)
  skywar: {
    bpm: 144,
    bass: [50, 50, 57, 50, 55, 55, 57, 50, 48, 48, 55, 48, 57, 57, 55, 53],
    marimba: [74, 78, 81, 86, 81, 78, 74, 78, 72, 76, 79, 84, 81, 79, 76, 74],
    lead: [86, 0, 86, 88, 90, 0, 86, 0, 84, 86, 88, 0, 90, 88, 86, 81],
    leadWave: 'triangle',
    bassWave: 'triangle',
    marimbaGain: 0.15,
    leadGain: 0.14,
    kickGain: 0.24
  },
  // ZOMBIES: Spooky-fun driving arcade volcano pulse (134 BPM, A minor)
  zombies: {
    bpm: 134,
    bass: [45, 0, 45, 48, 50, 0, 48, 45, 43, 0, 43, 47, 48, 0, 47, 43],
    marimba: [69, 72, 76, 72, 77, 76, 72, 71, 69, 72, 76, 81, 79, 76, 72, 71],
    lead: [81, 0, 84, 81, 83, 0, 79, 0, 76, 79, 81, 0, 84, 83, 81, 0],
    leadWave: 'triangle',
    bassWave: 'triangle',
    marimbaGain: 0.16,
    leadGain: 0.13,
    kickGain: 0.23
  },
  // BOSS: Epic dramatic Titan showdown power-fifths (150 BPM, E minor)
  boss: {
    bpm: 150,
    bass: [40, 40, 47, 40, 43, 40, 45, 47, 40, 40, 48, 47, 45, 43, 42, 47],
    marimba: [64, 67, 71, 76, 71, 67, 74, 71, 64, 67, 72, 76, 74, 72, 71, 67],
    lead: [76, 0, 79, 83, 84, 0, 83, 79, 81, 0, 83, 86, 88, 86, 83, 79],
    leadWave: 'triangle',
    bassWave: 'triangle',
    marimbaGain: 0.15,
    leadGain: 0.15,
    kickGain: 0.28
  }
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private activeThemeGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.65;
  private crystalStreak = 0;
  private lastCrystalTime = 0;
  private pageHidden = false;

  // Dynamic procedural arcade music state
  private musicEnabled = true;
  private musicMode: GameMode | 'none' = 'none';
  private musicStep = 0;
  private musicTimer: ReturnType<typeof setInterval> | null = null;

  // Loopable plane engine nodes
  private planeOsc1: OscillatorNode | null = null;
  private planeOsc2: OscillatorNode | null = null;
  private planeGain: GainNode | null = null;
  private planeRunning = false;

  constructor() {
    this.bindLifecycleListeners();
  }

  /** Immediately suspend audio & stop loops when user leaves tab, minimizes browser, or removes Quest 3! */
  private bindLifecycleListeners(): void {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.handleBackgrounded();
        } else {
          this.handleForegrounded();
        }
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        this.handleBackgrounded();
      });
      window.addEventListener('pageshow', () => {
        if (typeof document === 'undefined' || !document.hidden) {
          this.handleForegrounded();
        }
      });
    }
  }

  private handleBackgrounded(): void {
    this.pageHidden = true;
    this.stopMusicLoop();
    this.fadeOutActiveTheme();
    this.setPlaneEngine(false);
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  private handleForegrounded(): void {
    this.pageHidden = false;
    if (!this.ctx) return;
    if (!this.muted && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.musicEnabled && !this.muted && this.musicMode !== 'none' && !this.musicTimer) {
      this.startMusicLoop();
    }
  }

  /** Lazy-initialize & unlock Web Audio on first user interaction or XR session start */
  public unlock(): void {
    if (this.pageHidden) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();

      // Warm Quest-3 ear-speaker safety ceiling: smooth lowpass + soft DynamicsCompressor
      const warmthFilter = this.ctx.createBiquadFilter();
      warmthFilter.type = 'lowpass';
      warmthFilter.frequency.value = 5200;
      warmthFilter.Q.value = 0.6;

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 22;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(warmthFilter);
      warmthFilter.connect(compressor);
      compressor.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.2 : 0;
      this.musicGain.connect(this.masterGain);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.musicMode !== 'none' && this.musicEnabled && !this.musicTimer) {
      this.startMusicLoop();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
    if (muted) {
      this.setPlaneEngine(false);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  // === DYNAMIC PROCEDURAL ARCADE MUSIC SYNTHESIZER ===
  public getMusicMode(): GameMode | 'none' {
    return this.musicMode;
  }

  public setMusicMode(mode: GameMode | 'none'): void {
    if (this.musicMode === mode && (mode === 'none' || this.musicTimer !== null)) {
      return;
    }
    this.musicMode = mode;
    this.musicStep = 0;
    this.stopMusicLoop();
    // Immediately silence any ringing notes from the previous theme (e.g. Hub lobby music!)
    this.fadeOutActiveTheme();
    if (mode !== 'none' && this.musicEnabled && !this.pageHidden && this.ctx) {
      this.startMusicLoop();
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.2 : 0, this.ctx.currentTime, 0.04);
    }
    if (!enabled) {
      this.stopMusicLoop();
      this.fadeOutActiveTheme();
    } else if (this.musicMode !== 'none' && !this.pageHidden && this.ctx) {
      this.startMusicLoop();
    }
  }

  public toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  private fadeOutActiveTheme(): void {
    if (this.activeThemeGain && this.ctx) {
      const oldGain = this.activeThemeGain;
      this.activeThemeGain = null;
      try {
        oldGain.gain.cancelScheduledValues(this.ctx.currentTime);
        oldGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.025);
        setTimeout(() => {
          try {
            oldGain.disconnect();
          } catch {
            // ignore already disconnected
          }
        }, 160);
      } catch {
        // ignore audio context closed
      }
    }
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private startMusicLoop(): void {
    this.stopMusicLoop();
    if (this.musicMode === 'none' || this.pageHidden) return;
    if (this.ctx && this.musicGain) {
      this.fadeOutActiveTheme();
      const themeGain = this.ctx.createGain();
      themeGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
      themeGain.connect(this.musicGain);
      this.activeThemeGain = themeGain;
    }
    const theme = MUSIC_THEMES[this.musicMode];
    const stepMs = Math.round((60 / theme.bpm / 2) * 1000);
    // Fire first note right away so mode transitions feel instant!
    this.tickMusicStep();
    this.musicTimer = setInterval(() => {
      this.tickMusicStep();
    }, stepMs);
  }

  private tickMusicStep(): void {
    if (this.pageHidden || !this.musicEnabled || this.muted || this.musicMode === 'none') return;
    if (!this.ctx || !this.activeThemeGain || this.ctx.state !== 'running') return;

    const theme = MUSIC_THEMES[this.musicMode];
    const idx = this.musicStep % 16;
    this.musicStep++;
    const stepDur = 60 / theme.bpm / 2;
    const t0 = this.ctx.currentTime + 0.015;

    const bassMidi = theme.bass[idx];
    if (bassMidi > 0) {
      this.playMusicNote(theme.bassWave, midiToHz(bassMidi), stepDur * 0.85, 0.24, t0, 420);
    }

    const marimbaMidi = theme.marimba[idx];
    if (marimbaMidi > 0) {
      this.playMusicNote('triangle', midiToHz(marimbaMidi), stepDur * 0.6, theme.marimbaGain, t0, 2100);
    }

    const phrase = Math.floor((this.musicStep - 1) / 16) % 2;
    const leadMidi = theme.lead[idx];
    if (leadMidi > 0 && (phrase === 1 || this.musicMode !== 'hub')) {
      this.playMusicNote(theme.leadWave, midiToHz(leadMidi), stepDur * 0.88, theme.leadGain, t0, 1700);
    }

    if (idx % 4 === 0) {
      this.playMusicKick(t0, theme.kickGain);
    } else if (idx % 2 === 1 && this.noiseBuffer && this.musicMode !== 'hub') {
      this.playMusicHat(t0, 0.04);
    }
  }

  private playMusicNote(
    wave: OscillatorType,
    freq: number,
    duration: number,
    gainLevel: number,
    t0: number,
    filterCutoff: number
  ): void {
    if (!this.ctx || !this.activeThemeGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t0);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterCutoff, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainLevel, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.activeThemeGain);

    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playMusicKick(t0: number, gainLevel: number): void {
    if (!this.ctx || !this.activeThemeGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t0);
    osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.09);

    gain.gain.setValueAtTime(gainLevel, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);

    osc.connect(gain);
    gain.connect(this.activeThemeGain);
    osc.start(t0);
    osc.stop(t0 + 0.11);
  }

  private playMusicHat(t0: number, gainLevel: number): void {
    if (!this.ctx || !this.activeThemeGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3400;
    filter.Q.value = 1.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.036);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.activeThemeGain);
    src.start(t0, Math.random() * 0.5, 0.045);
  }

  private ensureReady(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || this.pageHidden) return null;
    if (!this.ctx) {
      this.unlock();
    }
    if (!this.ctx || !this.masterGain) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainLevel = 0.25,
    delay = 0,
    lowpassHz?: number
  ): void {
    const ready = this.ensureReady();
    if (!ready) return;
    const { ctx, out } = ready;
    const t0 = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), t0);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainLevel, t0 + Math.min(0.01, duration * 0.18));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    if (lowpassHz && lowpassHz > 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpassHz, t0);
      filter.Q.value = 0.85;
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(out);
    osc.start(t0);
    osc.stop(t0 + duration + 0.025);
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    gainLevel = 0.25,
    delay = 0,
    q = 1
  ): void {
    const ready = this.ensureReady();
    if (!ready || !this.noiseBuffer) return;
    const { ctx, out } = ready;
    const t0 = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainLevel, t0 + Math.min(0.01, duration * 0.15));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t0, Math.random() * 0.4, duration + 0.04);
  }

  /** Gorilla-Tag palm slap & plush thump */
  public playPalmSlap(intensity = 0.8): void {
    const v = Math.max(0.2, Math.min(1.2, intensity));
    const jitter = 0.92 + Math.random() * 0.18;
    this.playTone('triangle', 165 * jitter, 58, 0.085, 0.28 * v, 0, 1200);
    this.playNoise(0.055, 'bandpass', 900 * jitter, 360, 0.2 * v, 0, 1.3);
  }

  /** Bouncy cartoon mushroom boing */
  public playBouncePad(): void {
    const ready = this.ensureReady();
    if (!ready) return;
    const { ctx, out } = ready;
    const t0 = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, t0);
    osc.frequency.exponentialRampToValueAtTime(590, t0 + 0.28);

    lfo.frequency.value = 26;
    lfoGain.gain.value = 32;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(0.32, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + 0.38);
    lfo.stop(t0 + 0.38);
  }

  /** Crystal pickup chime with ascending combo pitch! */
  public playCrystalPickup(comboOverride?: number): void {
    const now = performance.now();
    if (comboOverride !== undefined) {
      this.crystalStreak = comboOverride;
    } else if (now - this.lastCrystalTime < 2200) {
      this.crystalStreak = Math.min(10, this.crystalStreak + 1);
    } else {
      this.crystalStreak = 0;
    }
    this.lastCrystalTime = now;

    const semitoneFactor = Math.pow(2, this.crystalStreak / 12);
    const base = 660 * semitoneFactor;
    this.playTone('sine', base, base * 1.02, 0.16, 0.22, 0);
    this.playTone('triangle', base * 1.5, base * 1.54, 0.2, 0.16, 0.055, 2400);
  }

  /** Rising pentatonic combo streak chime (x2, x3, x5, UNSTOPPABLE!) */
  public playComboChime(streak = 1): void {
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5, 1567.98];
    const idx = Math.max(0, Math.min(pentatonic.length - 1, Math.floor(streak) - 1));
    const root = pentatonic[idx];
    this.playTone('triangle', root, root * 1.01, 0.16, 0.24, 0, 2400);
    this.playTone('sine', root * 1.25, root * 1.26, 0.2, 0.19, 0.05);
    if (streak >= 3) {
      this.playTone('sine', root * 1.5, root * 1.52, 0.24, 0.2, 0.1);
    }
    if (streak >= 5) {
      this.playTone('triangle', root * 2.0, root * 2.02, 0.28, 0.15, 0.15, 2600);
    }
  }

  /** Unmistakable, super-satisfying cartoon zombie hit thwack + pitch-pop! */
  public playHitmarker(isCrit = false): void {
    const j = 0.94 + Math.random() * 0.12;
    if (isCrit) {
      this.playTone('triangle', 280 * j, 115, 0.065, 0.26, 0, 1600);
      this.playTone('sine', 1320, 1760, 0.08, 0.24, 0.01);
      this.playTone('sine', 1975, 2240, 0.11, 0.2, 0.045);
    } else {
      this.playTone('triangle', 250 * j, 105, 0.055, 0.24, 0, 1500);
      this.playTone('sine', 880 * j, 1340 * j, 0.052, 0.22, 0.008);
      this.playNoise(0.028, 'bandpass', 1800, 950, 0.12, 0, 1.4);
    }
  }

  /** Deep cartoon Slap-Launch Cannon boom + whistling sky launch! */
  public playCannonBoom(): void {
    this.playTone('sine', 160, 34, 0.52, 0.46, 0);
    this.playTone('triangle', 120, 42, 0.36, 0.26, 0, 1100);
    this.playNoise(0.42, 'lowpass', 1350, 180, 0.38, 0);
    this.playTone('sine', 340, 1080, 0.52, 0.15, 0.08);
  }

  /** Massive layered red TNT barrel fireball explosion! */
  public playBarrelExplosion(): void {
    this.playTone('sine', 128, 24, 0.68, 0.48, 0);
    this.playTone('triangle', 98, 28, 0.5, 0.28, 0, 950);
    this.playNoise(0.65, 'lowpass', 1650, 120, 0.44, 0);
    this.playNoise(0.3, 'bandpass', 1100, 380, 0.22, 0.12, 1.4);
    this.playTone('triangle', 210, 52, 0.26, 0.22, 0.07, 1100);
  }

  /** Mechanical brass Gatling barrel spin-up whir! */
  public playGatlingSpinUp(): void {
    this.playTone('triangle', 120, 420, 0.34, 0.18, 0, 1600);
    this.playTone('sine', 240, 780, 0.34, 0.12, 0.02);
    this.playNoise(0.28, 'bandpass', 600, 1800, 0.12, 0, 2.0);
  }

  /** Hollow playful rubber beach-ball boing! */
  public playBoingBall(): void {
    const j = 0.92 + Math.random() * 0.16;
    this.playTone('sine', 240 * j, 490 * j, 0.16, 0.28, 0);
    this.playTone('triangle', 480 * j, 310 * j, 0.12, 0.15, 0.05, 1800);
  }

  /** Arcade basketball hoop swish + celebration chime! */
  public playHoopScore(): void {
    this.playNoise(0.16, 'bandpass', 2400, 1100, 0.2, 0, 1.5);
    const notes = [659.25, 880, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this.playTone('triangle', n, n * 1.01, 0.22, 0.24, 0.08 + i * 0.075, 2400);
      this.playTone('sine', n * 2, n * 2, 0.16, 0.1, 0.08 + i * 0.075);
    });
  }

  /** Coin / Crystal sell cha-ching! */
  public playSellChime(): void {
    this.playTone('triangle', 987.77, 987.77, 0.1, 0.24, 0, 2400);
    this.playTone('sine', 1318.5, 1318.5, 0.26, 0.26, 0.08);
    this.playTone('sine', 1975.5, 1975.5, 0.22, 0.12, 0.11);
  }

  /** Dispatch firing SFX by weapon id */
  public playWeaponFire(weaponId: WeaponId): void {
    switch (weaponId) {
      case 'acorn_pistol':
        this.playPistolPop();
        break;
      case 'banana_shotgun':
        this.playShotgunBoom();
        break;
      case 'crystal_rifle':
        this.playRifleZap();
        break;
      case 'plasma_launcher':
        this.playPlasmaLaunch();
        break;
      case 'monk_gatling':
        this.playGatlingShot();
        break;
    }
  }

  /** Warm, punchy toy-blaster acorn cork-pop (Quest 3 ear-speaker friendly!) */
  public playPistolPop(): void {
    const j = 0.94 + Math.random() * 0.12;
    this.playTone('sine', 340 * j, 115, 0.075, 0.28, 0);
    this.playTone('triangle', 620 * j, 185, 0.065, 0.22, 0, 1850);
    this.playNoise(0.042, 'bandpass', 1450 * j, 520, 0.16, 0, 1.2);
  }

  /** Fat, booming Fortnite-cartoon Banana Boom Shotgun blast (zero harsh buzz!) */
  public playShotgunBoom(): void {
    const j = 0.95 + Math.random() * 0.1;
    this.playTone('sine', 155 * j, 42, 0.24, 0.42, 0);
    this.playTone('triangle', 220 * j, 58, 0.18, 0.3, 0, 1350);
    this.playNoise(0.22, 'lowpass', 1550, 240, 0.36, 0);
    this.playNoise(0.08, 'bandpass', 950, 420, 0.22, 0.015, 1.1);
  }

  /** Crisp, melodic crystal-bolt sci-fi blaster pew (warm LP <= 2100 Hz!) */
  public playRifleZap(): void {
    const j = 0.95 + Math.random() * 0.1;
    this.playTone('triangle', 920 * j, 310, 0.085, 0.22, 0, 2100);
    this.playTone('sine', 1320 * j, 480, 0.075, 0.15, 0);
    this.playTone('sine', 210 * j, 95, 0.055, 0.18, 0);
    this.playNoise(0.035, 'bandpass', 1600, 700, 0.1, 0, 1.4);
  }

  /** Deep juicy sci-fi Plasma Orb cannon thump-whoosh! */
  public playPlasmaLaunch(): void {
    this.playTone('sine', 195, 480, 0.11, 0.28, 0);
    this.playTone('sine', 420, 110, 0.22, 0.26, 0.05);
    this.playTone('triangle', 160, 72, 0.24, 0.24, 0, 1500);
    this.playNoise(0.18, 'bandpass', 820, 1450, 0.16, 0, 1.8);
  }

  /** Punchy, rhythmic brass Gatling chug-pop (zero harsh square buzz even at 15 rps!) */
  public playGatlingShot(): void {
    const j = 0.92 + Math.random() * 0.16;
    this.playTone('sine', 185 * j, 68, 0.052, 0.24, 0);
    this.playTone('triangle', 320 * j, 110, 0.048, 0.18, 0, 1750);
    this.playNoise(0.042, 'bandpass', 1250 * j, 460, 0.18, 0, 1.15);
  }

  public playGrenadePin(): void {
    this.playTone('sine', 1420, 1980, 0.055, 0.18);
    this.playTone('triangle', 1050, 820, 0.05, 0.14, 0.045, 2200);
  }

  public playGrenadeExplosion(): void {
    this.playTone('sine', 135, 28, 0.55, 0.44);
    this.playTone('triangle', 98, 32, 0.4, 0.26, 0, 1000);
    this.playNoise(0.55, 'lowpass', 1350, 140, 0.42);
  }

  public playSmokeBombHiss(): void {
    this.playTone('triangle', 320, 140, 0.09, 0.18, 0, 1600);
    this.playNoise(0.95, 'bandpass', 2200, 850, 0.22, 0.04, 1.6);
  }

  public playUpgradeFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone('triangle', n, n, 0.22, 0.25, idx * 0.085, 2400);
      this.playTone('sine', n * 2, n * 2, 0.18, 0.11, idx * 0.085);
    });
  }

  public playDowngradeWomp(): void {
    this.playTone('triangle', 392, 370, 0.22, 0.24, 0, 1400);
    this.playTone('triangle', 349, 330, 0.22, 0.24, 0.24, 1400);
    this.playTone('triangle', 311, 215, 0.48, 0.26, 0.48, 1200);
  }

  public playZombieGroan(): void {
    const base = 110 + Math.random() * 35;
    this.playTone('triangle', base, base * 0.72, 0.34, 0.16, 0, 950);
    this.playTone('sine', base * 1.4, base * 0.9, 0.28, 0.1, 0.04);
  }

  public playCartoonKoPop(): void {
    this.playTone('sine', 290, 860, 0.11, 0.26);
    this.playTone('triangle', 620, 1280, 0.14, 0.18, 0.06, 2400);
  }

  public playBossRoar(): void {
    this.playTone('sawtooth', 135, 52, 0.85, 0.26, 0, 750);
    this.playTone('triangle', 96, 44, 0.8, 0.26, 0.05, 650);
    this.playNoise(0.7, 'bandpass', 420, 140, 0.26, 0.05, 1.4);
  }

  public playBossSlam(): void {
    this.playTone('sine', 120, 24, 0.55, 0.46);
    this.playNoise(0.38, 'lowpass', 720, 110, 0.36);
  }

  /** Continuous loopable & pitchable fighter plane engine hum */
  public setPlaneEngine(active: boolean, throttle = 0.5): void {
    if (!active || this.pageHidden || this.muted) {
      if (this.planeRunning && this.planeGain && this.ctx) {
        this.planeGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
        const o1 = this.planeOsc1;
        const o2 = this.planeOsc2;
        this.planeOsc1 = null;
        this.planeOsc2 = null;
        this.planeGain = null;
        this.planeRunning = false;
        setTimeout(() => {
          try {
            o1?.stop();
            o2?.stop();
          } catch {
            // ignore already stopped
          }
        }, 350);
      }
      return;
    }

    const ready = this.ensureReady();
    if (!ready) return;
    const { ctx, out } = ready;

    const clamped = Math.max(0, Math.min(1, throttle));
    const targetFreq = 68 + clamped * 92;

    if (!this.planeRunning) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.value = targetFreq;
      osc2.frequency.value = targetFreq * 1.5;

      filter.type = 'lowpass';
      filter.frequency.value = 320;

      gain.gain.value = 0.001;
      gain.gain.setTargetAtTime(0.11, ctx.currentTime, 0.15);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(out);

      osc1.start();
      osc2.start();

      this.planeOsc1 = osc1;
      this.planeOsc2 = osc2;
      this.planeGain = gain;
      this.planeRunning = true;
    } else if (this.planeOsc1 && this.planeOsc2 && this.planeGain) {
      this.planeOsc1.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.08);
      this.planeOsc2.frequency.setTargetAtTime(targetFreq * 1.5, ctx.currentTime, 0.08);
      this.planeGain.gain.setTargetAtTime(0.07 + clamped * 0.08, ctx.currentTime, 0.1);
    }
  }

  public playTurretSwivel(): void {
    this.playTone('triangle', 220, 290, 0.07, 0.12, 0, 1200);
    this.playNoise(0.06, 'bandpass', 1000, 820, 0.08);
  }

  public playPortalHum(): void {
    this.playTone('sine', 220, 440, 0.45, 0.22);
    this.playTone('triangle', 330, 660, 0.42, 0.18, 0.06, 1800);
  }

  public playVictoryFanfare(): void {
    const melody = [
      { f: 523.25, t: 0, d: 0.15 },
      { f: 659.25, t: 0.14, d: 0.15 },
      { f: 783.99, t: 0.28, d: 0.15 },
      { f: 1046.5, t: 0.44, d: 0.42 },
      { f: 783.99, t: 0.68, d: 0.16 },
      { f: 1046.5, t: 0.86, d: 0.6 }
    ];
    for (const m of melody) {
      this.playTone('triangle', m.f, m.f, m.d, 0.24, m.t, 2400);
      this.playTone('sine', m.f * 0.5, m.f * 0.5, m.d, 0.14, m.t);
    }
  }

  public playPlayerHurt(): void {
    this.playTone('triangle', 210, 92, 0.18, 0.26, 0, 1100);
    this.playNoise(0.12, 'lowpass', 580, 180, 0.16);
  }

  public playCheckpointBell(): void {
    this.playTone('sine', 784, 784, 0.25, 0.24, 0);
    this.playTone('sine', 1174.66, 1174.66, 0.35, 0.24, 0.12);
    this.playTone('triangle', 1568, 1568, 0.45, 0.16, 0.24, 2400);
  }

  public playButtonClick(): void {
    this.playTone('triangle', 640, 880, 0.045, 0.16, 0, 2000);
  }

  /** Energetic cartoon Boxer WOOF! when Scout guards or charges an enemy */
  public playDogBark(): void {
    const j = 0.92 + Math.random() * 0.16;
    this.playTone('triangle', 290 * j, 155 * j, 0.13, 0.3, 0, 1250);
    this.playTone('sine', 420 * j, 210 * j, 0.11, 0.2, 0.01);
    this.playNoise(0.08, 'bandpass', 950 * j, 420, 0.18, 0.005, 1.5);
  }

  /** Cheerful double ARF-ARF! + sparkle chime when Scout is petted/helped or fetches loot */
  public playDogHappyBark(): void {
    const j = 0.95 + Math.random() * 0.1;
    this.playTone('triangle', 380 * j, 520 * j, 0.09, 0.24, 0, 1650);
    this.playTone('triangle', 520 * j, 310 * j, 0.07, 0.2, 0.06, 1500);
    this.playNoise(0.055, 'bandpass', 1200, 650, 0.12, 0.01, 1.5);

    this.playTone('triangle', 430 * j, 610 * j, 0.095, 0.25, 0.16, 1800);
    this.playTone('triangle', 610 * j, 350 * j, 0.075, 0.2, 0.22, 1600);
    this.playNoise(0.055, 'bandpass', 1300, 720, 0.12, 0.17, 1.5);

    this.playTone('sine', 880, 880, 0.16, 0.16, 0.26);
    this.playTone('sine', 1318.5, 1318.5, 0.22, 0.14, 0.33);
  }

  /** Gentle soft downward whimper when Scout gets bonked / needs help */
  public playDogWhimper(): void {
    this.playTone('sine', 640, 460, 0.22, 0.18, 0);
    this.playTone('triangle', 580, 390, 0.26, 0.14, 0.14, 1400);
  }

  /** Warm tactile middle-finger Grip grab-lock thump for climbing walls & grabbing toys */
  public playGrabClack(): void {
    const j = 0.94 + Math.random() * 0.12;
    this.playTone('triangle', 235 * j, 118, 0.065, 0.26, 0, 1450);
    this.playNoise(0.04, 'bandpass', 1100 * j, 480, 0.18, 0, 1.3);
  }

  /** Crisp holster toggle sound when clicking Right Joystick (Gun <-> Free Hand!) */
  public playHolsterToggle(holstered: boolean): void {
    if (holstered) {
      // Smooth quick holster slide down + soft click
      this.playTone('triangle', 640, 290, 0.08, 0.2, 0, 1800);
      this.playNoise(0.055, 'bandpass', 1400, 650, 0.12, 0.01, 1.4);
    } else {
      // Crisp snappy gun-ready pop up!
      this.playTone('triangle', 320, 740, 0.075, 0.22, 0, 2000);
      this.playTone('sine', 880, 1080, 0.06, 0.15, 0.045);
    }
  }
}
