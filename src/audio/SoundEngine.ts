import { GameMode, WeaponId } from '../types';

interface MusicTheme {
  bpm: number;
  bass: number[]; // MIDI note numbers (0 = rest)
  marimba: number[];
  lead: number[];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
}

const MUSIC_THEMES: Record<GameMode, MusicTheme> = {
  // Sunny joyful island marimba groove (C major pentatonic)
  hub: {
    bpm: 112,
    bass: [48, 0, 55, 0, 53, 0, 55, 0, 48, 0, 52, 0, 55, 0, 50, 0],
    marimba: [72, 76, 79, 76, 81, 79, 76, 74, 72, 76, 79, 84, 81, 79, 76, 74],
    lead: [84, 0, 0, 79, 81, 0, 76, 0, 79, 0, 84, 0, 86, 0, 84, 0],
    leadWave: 'triangle',
    bassWave: 'sine'
  },
  // Upbeat crystal mountain adventure (G major)
  adventure: {
    bpm: 124,
    bass: [43, 0, 43, 50, 48, 0, 50, 0, 45, 0, 48, 0, 50, 50, 47, 0],
    marimba: [67, 71, 74, 79, 76, 74, 71, 69, 67, 71, 74, 79, 81, 79, 74, 71],
    lead: [79, 0, 83, 0, 86, 83, 79, 0, 81, 0, 84, 0, 86, 0, 83, 0],
    leadWave: 'triangle',
    bassWave: 'triangle'
  },
  // High-energy heroic Sky War dogfight theme (D major / mixolydian)
  skywar: {
    bpm: 140,
    bass: [50, 50, 57, 50, 55, 55, 57, 50, 48, 48, 55, 48, 57, 57, 55, 53],
    marimba: [74, 78, 81, 86, 81, 78, 74, 78, 72, 76, 79, 84, 81, 79, 76, 74],
    lead: [86, 0, 86, 88, 90, 0, 86, 0, 84, 86, 88, 0, 90, 88, 86, 81],
    leadWave: 'sawtooth',
    bassWave: 'sawtooth'
  },
  // Spooky-fun bouncy arcade Zombie Volcano beat (A minor)
  zombies: {
    bpm: 132,
    bass: [45, 0, 45, 48, 50, 0, 48, 45, 43, 0, 43, 47, 48, 0, 47, 43],
    marimba: [69, 72, 76, 72, 77, 76, 72, 71, 69, 72, 76, 81, 79, 76, 72, 71],
    lead: [81, 0, 84, 81, 83, 0, 79, 0, 76, 79, 81, 0, 84, 83, 81, 0],
    leadWave: 'square',
    bassWave: 'sawtooth'
  },
  // Epic driving Boss Titan showdown (E minor power rhythm)
  boss: {
    bpm: 148,
    bass: [40, 40, 47, 40, 43, 40, 45, 47, 40, 40, 48, 47, 45, 43, 42, 47],
    marimba: [64, 67, 71, 76, 71, 67, 74, 71, 64, 67, 72, 76, 74, 72, 71, 67],
    lead: [76, 0, 79, 83, 84, 0, 83, 79, 81, 0, 83, 86, 88, 86, 83, 79],
    leadWave: 'sawtooth',
    bassWave: 'sawtooth'
  }
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.65;
  private crystalStreak = 0;
  private lastCrystalTime = 0;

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

  /** Lazy-initialize & unlock Web Audio on first user interaction or XR session start */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.22 : 0;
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
  public setMusicMode(mode: GameMode | 'none'): void {
    if (this.musicMode === mode && (mode === 'none' || this.musicTimer !== null)) {
      return;
    }
    this.musicMode = mode;
    this.musicStep = 0;
    this.stopMusicLoop();
    if (mode !== 'none' && this.musicEnabled && this.ctx) {
      this.startMusicLoop();
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.22 : 0, this.ctx.currentTime, 0.06);
    }
    if (!enabled) {
      this.stopMusicLoop();
    } else if (this.musicMode !== 'none' && this.ctx) {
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

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private startMusicLoop(): void {
    this.stopMusicLoop();
    if (this.musicMode === 'none') return;
    const theme = MUSIC_THEMES[this.musicMode];
    // 8th-note rhythmic groove interval
    const stepMs = Math.round((60 / theme.bpm / 2) * 1000);
    this.musicTimer = setInterval(() => {
      this.tickMusicStep();
    }, stepMs);
  }

  private tickMusicStep(): void {
    if (!this.musicEnabled || this.muted || this.musicMode === 'none') return;
    if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;

    const theme = MUSIC_THEMES[this.musicMode];
    const idx = this.musicStep % 16;
    this.musicStep++;
    const stepDur = 60 / theme.bpm / 2;
    const t0 = this.ctx.currentTime + 0.015;

    // 1. Bouncy Bassline
    const bassMidi = theme.bass[idx];
    if (bassMidi > 0) {
      this.playMusicNote(
        theme.bassWave,
        midiToHz(bassMidi),
        stepDur * 0.85,
        0.24,
        t0,
        420
      );
    }

    // 2. Cheerful Marimba Arpeggio
    const marimbaMidi = theme.marimba[idx];
    if (marimbaMidi > 0) {
      this.playMusicNote(
        'triangle',
        midiToHz(marimbaMidi),
        stepDur * 0.6,
        0.16,
        t0,
        2400
      );
    }

    // 3. Arcade Lead Melody (plays on alternate phrases so it stays light & joyful!)
    const phrase = Math.floor((this.musicStep - 1) / 16) % 2;
    const leadMidi = theme.lead[idx];
    if (leadMidi > 0 && (phrase === 1 || this.musicMode === 'boss' || this.musicMode === 'skywar')) {
      this.playMusicNote(
        theme.leadWave,
        midiToHz(leadMidi),
        stepDur * 0.9,
        0.1,
        t0,
        1750
      );
    }

    // 4. Soft rhythmic shaker/kick pulse
    if (idx % 4 === 0) {
      this.playMusicKick(t0, this.musicMode === 'boss' ? 0.28 : 0.18);
    } else if (idx % 2 === 1 && this.noiseBuffer) {
      this.playMusicHat(t0, 0.045);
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
    if (!this.ctx || !this.musicGain) return;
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
    gain.connect(this.musicGain);

    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playMusicKick(t0: number, gainLevel: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t0);
    osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.09);

    gain.gain.setValueAtTime(gainLevel, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(t0);
    osc.stop(t0 + 0.11);
  }

  private playMusicHat(t0: number, gainLevel: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5200;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.038);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    src.start(t0, Math.random() * 0.5, 0.045);
  }

  private ensureReady(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted) return null;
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
    delay = 0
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
    gain.gain.linearRampToValueAtTime(gainLevel, t0 + Math.min(0.012, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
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
    this.playTone('triangle', 165 * jitter, 58, 0.085, 0.28 * v);
    this.playNoise(0.055, 'bandpass', 950 * jitter, 380, 0.22 * v, 0, 1.4);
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
    this.playTone('triangle', base * 1.5, base * 1.54, 0.2, 0.16, 0.055);
  }

  /** Rising pentatonic combo streak chime (x2, x3, x5, UNSTOPPABLE!) */
  public playComboChime(streak = 1): void {
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5, 1567.98];
    const idx = Math.max(0, Math.min(pentatonic.length - 1, Math.floor(streak) - 1));
    const root = pentatonic[idx];
    this.playTone('triangle', root, root * 1.01, 0.16, 0.25, 0);
    this.playTone('sine', root * 1.25, root * 1.26, 0.2, 0.2, 0.05);
    if (streak >= 3) {
      this.playTone('sine', root * 1.5, root * 1.52, 0.26, 0.22, 0.1);
    }
    if (streak >= 5) {
      this.playTone('triangle', root * 2.0, root * 2.02, 0.3, 0.18, 0.15);
    }
  }

  /** Crisp FPS hitmarker tick (higher bright gold ding on crit!) */
  public playHitmarker(isCrit = false): void {
    if (isCrit) {
      this.playTone('triangle', 1760, 2340, 0.06, 0.24, 0);
      this.playTone('sine', 2640, 2640, 0.09, 0.18, 0.03);
    } else {
      this.playTone('triangle', 1480, 920, 0.038, 0.19, 0);
      this.playNoise(0.025, 'highpass', 3200, 1800, 0.14);
    }
  }

  /** Deep cartoon Slap-Launch Cannon boom + whistling sky launch! */
  public playCannonBoom(): void {
    this.playTone('sine', 160, 32, 0.52, 0.48, 0);
    this.playTone('sawtooth', 120, 38, 0.38, 0.26, 0);
    this.playNoise(0.42, 'lowpass', 1500, 180, 0.42, 0);
    // Joyful cartoonish air-launch whistle
    this.playTone('sine', 340, 1180, 0.55, 0.16, 0.08);
  }

  /** Massive layered red TNT barrel fireball explosion! */
  public playBarrelExplosion(): void {
    this.playTone('sine', 125, 22, 0.72, 0.52, 0);
    this.playTone('sawtooth', 92, 26, 0.55, 0.3, 0);
    this.playNoise(0.7, 'lowpass', 1900, 110, 0.5, 0);
    // Secondary debris crackle pop
    this.playNoise(0.32, 'bandpass', 1200, 420, 0.26, 0.12, 1.5);
    this.playTone('triangle', 210, 48, 0.28, 0.24, 0.07);
  }

  /** Mechanical brass Gatling barrel spin-up whir! */
  public playGatlingSpinUp(): void {
    this.playTone('sawtooth', 110, 460, 0.36, 0.18, 0);
    this.playTone('triangle', 220, 920, 0.36, 0.12, 0.02);
    this.playNoise(0.32, 'bandpass', 600, 2200, 0.14, 0, 2.2);
  }

  /** Hollow playful rubber beach-ball boing! */
  public playBoingBall(): void {
    const j = 0.92 + Math.random() * 0.16;
    this.playTone('sine', 240 * j, 490 * j, 0.16, 0.28, 0);
    this.playTone('triangle', 480 * j, 310 * j, 0.12, 0.15, 0.05);
  }

  /** Arcade basketball hoop swish + celebration chime! */
  public playHoopScore(): void {
    // Crisp net swish
    this.playNoise(0.18, 'bandpass', 3600, 1400, 0.22, 0, 1.6);
    // Joyful arcade ding-ding-DING!
    const notes = [659.25, 880, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this.playTone('triangle', n, n * 1.01, 0.22, 0.26, 0.08 + i * 0.075);
      this.playTone('sine', n * 2, n * 2, 0.16, 0.12, 0.08 + i * 0.075);
    });
  }

  /** Coin / Crystal sell cha-ching! */
  public playSellChime(): void {
    this.playTone('triangle', 987.77, 987.77, 0.1, 0.24, 0);
    this.playTone('sine', 1318.5, 1318.5, 0.26, 0.28, 0.08);
    this.playTone('sine', 1975.5, 1975.5, 0.22, 0.14, 0.11);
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

  public playPistolPop(): void {
    const j = 0.94 + Math.random() * 0.12;
    this.playTone('triangle', 540 * j, 130, 0.09, 0.26);
    this.playNoise(0.05, 'highpass', 1500, 700, 0.15);
  }

  public playShotgunBoom(): void {
    this.playTone('sawtooth', 180, 42, 0.22, 0.34);
    this.playNoise(0.24, 'lowpass', 1800, 220, 0.38);
  }

  public playRifleZap(): void {
    const j = 0.95 + Math.random() * 0.12;
    this.playTone('sawtooth', 1240 * j, 340, 0.095, 0.18);
    this.playTone('sine', 880 * j, 420, 0.08, 0.14);
  }

  public playPlasmaLaunch(): void {
    this.playTone('sine', 240, 720, 0.16, 0.26);
    this.playTone('sawtooth', 150, 95, 0.25, 0.2, 0.04);
    this.playNoise(0.18, 'bandpass', 600, 1400, 0.16, 0, 2.5);
  }

  public playGatlingShot(): void {
    const j = 0.92 + Math.random() * 0.16;
    this.playTone('square', 220 * j, 82, 0.055, 0.2);
    this.playNoise(0.045, 'bandpass', 1400 * j, 480, 0.2, 0, 1.2);
  }

  public playGrenadePin(): void {
    this.playTone('sine', 1600, 2200, 0.06, 0.18);
    this.playTone('triangle', 1200, 900, 0.05, 0.14, 0.05);
  }

  public playGrenadeExplosion(): void {
    this.playTone('sine', 135, 28, 0.55, 0.45);
    this.playTone('sawtooth', 95, 30, 0.4, 0.24);
    this.playNoise(0.55, 'lowpass', 1400, 140, 0.45);
  }

  public playSmokeBombHiss(): void {
    this.playTone('triangle', 320, 140, 0.09, 0.18);
    this.playNoise(0.95, 'bandpass', 2600, 900, 0.24, 0.04, 1.8);
  }

  public playUpgradeFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone('triangle', n, n, 0.22, 0.26, idx * 0.085);
      this.playTone('sine', n * 2, n * 2, 0.18, 0.12, idx * 0.085);
    });
  }

  public playDowngradeWomp(): void {
    this.playTone('sawtooth', 392, 370, 0.22, 0.22, 0);
    this.playTone('sawtooth', 349, 330, 0.22, 0.22, 0.24);
    this.playTone('sawtooth', 311, 215, 0.48, 0.24, 0.48);
  }

  public playZombieGroan(): void {
    const base = 110 + Math.random() * 35;
    this.playTone('sawtooth', base, base * 0.72, 0.34, 0.13);
    this.playTone('triangle', base * 1.4, base * 0.9, 0.28, 0.08, 0.04);
  }

  public playCartoonKoPop(): void {
    this.playTone('sine', 290, 860, 0.11, 0.26);
    this.playTone('triangle', 620, 1280, 0.14, 0.18, 0.06);
  }

  public playBossRoar(): void {
    this.playTone('sawtooth', 140, 52, 0.85, 0.34);
    this.playTone('square', 96, 44, 0.8, 0.22, 0.05);
    this.playNoise(0.7, 'bandpass', 420, 140, 0.28, 0.05, 1.5);
  }

  public playBossSlam(): void {
    this.playTone('sine', 120, 24, 0.55, 0.48);
    this.playNoise(0.38, 'lowpass', 720, 110, 0.38);
  }

  /** Continuous loopable & pitchable biplane engine hum */
  public setPlaneEngine(active: boolean, throttle = 0.5): void {
    if (!active) {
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

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.value = targetFreq;
      osc2.frequency.value = targetFreq * 1.5;

      filter.type = 'lowpass';
      filter.frequency.value = 340;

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
    this.playTone('square', 220, 290, 0.07, 0.11);
    this.playNoise(0.06, 'bandpass', 1100, 900, 0.08);
  }

  public playPortalHum(): void {
    this.playTone('sine', 220, 440, 0.45, 0.22);
    this.playTone('triangle', 330, 660, 0.42, 0.18, 0.06);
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
      this.playTone('triangle', m.f, m.f, m.d, 0.26, m.t);
      this.playTone('sine', m.f * 0.5, m.f * 0.5, m.d, 0.14, m.t);
    }
  }

  public playPlayerHurt(): void {
    this.playTone('sawtooth', 220, 95, 0.18, 0.24);
    this.playNoise(0.12, 'lowpass', 600, 200, 0.18);
  }

  public playCheckpointBell(): void {
    this.playTone('sine', 784, 784, 0.25, 0.24, 0);
    this.playTone('sine', 1174.66, 1174.66, 0.35, 0.24, 0.12);
    this.playTone('triangle', 1568, 1568, 0.45, 0.18, 0.24);
  }

  public playButtonClick(): void {
    this.playTone('triangle', 640, 880, 0.045, 0.16);
  }
}
