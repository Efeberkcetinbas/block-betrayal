/**
 * All sounds are synthesized at runtime with the Web Audio API — 100% original,
 * no licensed assets. The AudioContext is only created/resumed after the first user
 * gesture to respect browser autoplay policies.
 */
import { WORLDS, type MapId } from '@bb/shared';
import { useSettings } from '../store/settings';

export type Sfx =
  | 'countdown'
  | 'tick'
  | 'go'
  | 'select'
  | 'deny'
  | 'confirm'
  | 'step'
  | 'crack'
  | 'crumble'
  | 'fall'
  | 'victory'
  | 'eliminated'
  | 'gameover'
  | 'role'
  | 'click'
  | 'target'
  | 'freeze'
  | 'reveal'
  | 'multiElim'
  | 'finalRound'
  | 'suddenDeath'
  | 'sprint'
  | 'final3';

class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private ambientBus!: GainNode;
  private noise!: AudioBuffer;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private ambientNodes: AudioNode[] = [];
  private world: MapId | null = null;
  private wantMusic = false;
  private musicMode: 'menu' | 'game' = 'menu';
  private intensity = 0;
  private sd = false;
  private heartTimer: ReturnType<typeof setInterval> | null = null;
  /** Ducks the music briefly under big sound effects so nothing drowns. */
  private duckUntil = 0;
  private lastStep = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      this.init();
      if (this.ctx?.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    useSettings.subscribe(() => this.applyVolumes());
  }

  private init() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.ambientBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.ambientBus.connect(this.master);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
      if (this.wantMusic) this.startMusic();
      if (this.world) this.startAmbient(this.world);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const s = useSettings.getState();
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music * 0.35, t, 0.05);
    this.ambientBus.gain.setTargetAtTime(s.ambient * 0.5, t, 0.05);
  }

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; at?: number; slideTo?: number; bus?: GainNode } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (opts.at ?? 0);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = opts.type ?? 'square';
    o.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(opts.bus ?? this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseBurst(dur: number, opts: { freq?: number; q?: number; vol?: number; at?: number; type?: BiquadFilterType; slideTo?: number } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (opts.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.setValueAtTime(opts.freq ?? 1000, t);
    if (opts.slideTo) f.frequency.exponentialRampToValueAtTime(opts.slideTo, t + dur);
    f.Q.value = opts.q ?? 1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(opts.vol ?? 0.4, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  play(name: Sfx) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'click':
        return this.tone(660, 0.05, { type: 'triangle', vol: 0.12 });
      case 'select':
        return this.tone(880, 0.06, { type: 'square', vol: 0.07 });
      case 'deny':
        return this.tone(180, 0.12, { type: 'sawtooth', vol: 0.08 });
      case 'step': {
        const now = performance.now();
        if (now - this.lastStep < 60) return;
        this.lastStep = now;
        return this.noiseBurst(0.07, { freq: 500, q: 2, vol: 0.25, type: 'lowpass' });
      }
      case 'confirm':
        this.tone(523, 0.09, { type: 'square', vol: 0.1 });
        return this.tone(784, 0.14, { type: 'square', vol: 0.1, at: 0.08 });
      case 'tick':
        return this.tone(740, 0.08, { type: 'square', vol: 0.12 });
      case 'go':
        this.tone(988, 0.25, { type: 'square', vol: 0.14 });
        return this.tone(1318, 0.3, { type: 'triangle', vol: 0.12, at: 0.05 });
      case 'countdown':
        [0, 0.25, 0.5].forEach((at) => this.tone(600, 0.08, { type: 'triangle', vol: 0.1, at }));
        return;
      case 'role':
        // Identical for destroyer and runners on purpose.
        this.tone(330, 0.5, { type: 'triangle', vol: 0.12 });
        this.tone(494, 0.5, { type: 'triangle', vol: 0.08, at: 0.12 });
        return this.tone(659, 0.6, { type: 'sine', vol: 0.08, at: 0.24 });
      case 'crack':
        for (let i = 0; i < 6; i++) this.noiseBurst(0.05, { freq: 2500 + Math.random() * 2000, q: 8, vol: 0.35, at: i * 0.11 + Math.random() * 0.04 });
        return this.tone(90, 0.6, { type: 'sine', vol: 0.15, slideTo: 60 });
      case 'crumble':
        this.duck(1);
        this.noiseBurst(1.0, { freq: 600, q: 0.7, vol: 0.5, slideTo: 120, type: 'lowpass' });
        return this.tone(70, 0.8, { type: 'sine', vol: 0.25, slideTo: 35 });
      case 'fall':
        return this.tone(700, 1.1, { type: 'triangle', vol: 0.14, slideTo: 70 });
      case 'eliminated':
        [392, 330, 262].forEach((f, i) => this.tone(f, 0.28, { type: 'square', vol: 0.09, at: i * 0.22 }));
        return;
      case 'victory':
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.2, { type: 'square', vol: 0.1, at: i * 0.12 }));
        return;
      case 'target':
        this.tone(1046, 0.06, { type: 'square', vol: 0.08 });
        return this.tone(784, 0.1, { type: 'square', vol: 0.06, at: 0.05 });
      case 'freeze':
        this.duck(0.8);
        this.noiseBurst(0.35, { freq: 6000, q: 0.5, vol: 0.25, type: 'highpass', slideTo: 9000 });
        return this.tone(1568, 0.4, { type: 'sine', vol: 0.08, slideTo: 2093 });
      case 'reveal':
        this.noiseBurst(0.5, { freq: 300, q: 0.7, vol: 0.35, type: 'lowpass', slideTo: 2400 });
        return this.tone(220, 0.5, { type: 'sawtooth', vol: 0.05, slideTo: 440 });
      case 'multiElim':
        this.duck(1.2);
        [196, 233, 277, 330].forEach((f, i) => this.tone(f, 0.18, { type: 'square', vol: 0.09, at: i * 0.07 }));
        return this.tone(98, 0.8, { type: 'triangle', vol: 0.2, at: 0.25, slideTo: 49 });
      case 'finalRound':
        this.duck(1);
        [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.22, { type: 'sawtooth', vol: 0.06, at: i * 0.1 }));
        return;
      case 'suddenDeath':
        this.duck(1.6);
        for (let i = 0; i < 3; i++) this.tone(880, 0.35, { type: 'sawtooth', vol: 0.07, at: i * 0.4, slideTo: 440 });
        return this.tone(55, 1.4, { type: 'sine', vol: 0.25 });
      case 'sprint':
        return this.noiseBurst(0.25, { freq: 900, q: 1.2, vol: 0.12, type: 'bandpass', slideTo: 2600 });
      case 'final3':
        return this.tone(1318, 0.07, { type: 'square', vol: 0.11 });
      case 'gameover':
        [523, 494, 523, 659].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', vol: 0.1, at: i * 0.18 }));
        return;
    }
  }

  // ───────── music: procedural, phase-driven intensity ─────────
  private duck(seconds: number) {
    this.duckUntil = performance.now() + seconds * 1000;
  }

  setMusic(on: boolean) {
    this.wantMusic = on;
    if (!this.ctx) return;
    if (on) this.startMusic();
    else this.stopMusic();
  }

  setMusicMode(mode: 'menu' | 'game') {
    this.musicMode = mode;
    if (mode === 'menu') {
      this.intensity = 1;
      this.sd = false;
      this.heartbeat(false);
    }
    this.setMusic(true);
  }

  /** 0 = silence (reveal), 1 = calm, 2 = movement, 3 = final seconds / sudden death. */
  setIntensity(level: number, suddenDeath = this.sd) {
    this.intensity = level;
    this.sd = suddenDeath;
  }

  heartbeat(on: boolean) {
    if (this.heartTimer) clearInterval(this.heartTimer);
    this.heartTimer = null;
    if (!on) return;
    const beat = () => {
      this.tone(62, 0.12, { type: 'sine', vol: 0.5 });
      this.tone(55, 0.14, { type: 'sine', vol: 0.4, at: 0.18 });
    };
    beat();
    this.heartTimer = setInterval(beat, 620);
  }

  private startMusic() {
    if (this.musicTimer || !this.ctx) return;
    let step = 0;
    let nextAt = performance.now();
    const loop = () => {
      if (!this.ctx) return;
      const now = performance.now();
      if (now < nextAt) return;
      const level = this.musicMode === 'menu' ? 1 : this.intensity;
      const tempo = this.musicMode === 'menu' ? 190 : level >= 3 ? 125 : level === 2 ? 160 : 200;
      nextAt = now + tempo;
      const duck = now < this.duckUntil ? 0.35 : 1;
      if (level === 0) {
        step++;
        return;
      }
      const root = this.sd ? 98 : 110; // darker key in sudden death
      const minor = [1, 1.189, 1.335, 1.498, 1.782, 2];
      const bar = Math.floor(step / 8) % 4;
      const prog = this.musicMode === 'menu' ? [1, 1.189, 0.891, 1] : this.sd ? [1, 1.059, 1, 0.944] : [1, 0.891, 1.189, 1];
      const bus = this.musicBus;
      if (step % 4 === 0) this.tone(root * prog[bar], 0.38, { type: 'triangle', vol: 0.26 * duck, bus });
      if (this.musicMode === 'menu') {
        if (step % 2 === 0) this.tone(root * 4 * prog[bar] * minor[(step / 2 + bar) % minor.length], 0.15, { type: 'square', vol: 0.05 * duck, bus });
      } else {
        if (level >= 2 && step % 2 === 1) this.tone(7000, 0.02, { type: 'square', vol: 0.025 * duck, bus });
        if (level >= 2 && step % 2 === 0) this.tone(root * 4 * prog[bar] * minor[(step * 3 + bar) % minor.length], 0.11, { type: 'square', vol: 0.045 * duck, bus });
        if (level >= 3 && step % 4 === 0) this.tone(60, 0.12, { type: 'sine', vol: 0.3 * duck, bus, slideTo: 40 });
        if (level >= 3 && step % 8 === 6) this.tone(root * 8, 0.08, { type: 'sawtooth', vol: 0.035 * duck, bus });
        if (level === 1 && step % 8 === 4) this.tone(root * 3, 0.5, { type: 'sine', vol: 0.05 * duck, bus });
      }
      step++;
    };
    this.musicTimer = setInterval(loop, 25);
  }

  private stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  // ───────── ambience per world ─────────
  setWorld(id: MapId | null) {
    if (this.world === id) return;
    this.world = id;
    this.stopAmbient();
    if (id && this.ctx) this.startAmbient(id);
  }

  private startAmbient(id: MapId) {
    const ctx = this.ctx!;
    const def = WORLDS[id].ambient;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = def.kind === 'rumble' || def.kind === 'hum' ? 'lowpass' : 'bandpass';
    filter.frequency.value = def.baseFreq;
    filter.Q.value = def.kind === 'chill' ? 4 : 0.8;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = def.kind === 'wind' || def.kind === 'desert' ? 0.12 : 0.3;
    lfoGain.gain.value = def.baseFreq * 0.5;
    lfo.connect(lfoGain).connect(filter.frequency);
    const g = ctx.createGain();
    g.gain.value = def.kind === 'space' ? 0.15 : 0.35;
    src.connect(filter).connect(g).connect(this.ambientBus);
    const nodes: AudioNode[] = [src, filter, lfo, lfoGain, g];
    if (def.kind === 'hum' || def.kind === 'space') {
      const o = ctx.createOscillator();
      o.type = def.kind === 'hum' ? 'sawtooth' : 'sine';
      o.frequency.value = def.baseFreq;
      const og = ctx.createGain();
      og.gain.value = def.kind === 'hum' ? 0.02 : 0.05;
      o.connect(og).connect(this.ambientBus);
      o.start();
      nodes.push(o, og);
    }
    src.start();
    lfo.start();
    this.ambientNodes = nodes;
  }

  private stopAmbient() {
    for (const n of this.ambientNodes) {
      try {
        if (n instanceof AudioScheduledSourceNode) n.stop();
        n.disconnect();
      } catch {
        /* already stopped */
      }
    }
    this.ambientNodes = [];
  }
}

export const audio = new AudioManager();
