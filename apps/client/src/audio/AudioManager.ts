import { LAB_ENABLED } from '../lab/flag';
/**
 * Audio engine. Every sound and every note of music is synthesized at runtime with the Web Audio
 * API — 100 % original, no external assets, nothing to license. The AudioContext is only created /
 * resumed after the first user gesture (browser autoplay rules).
 *
 * Mixing: each category has its own bus → master → soft limiter → speakers.
 *   music · ambience · ui · character · destruction (sfx) · announcer
 * A voice limiter drops low-priority voices when too many play at once, music ducks under big
 * impacts, and a generated reverb gives destruction tails a short room echo.
 * Nothing here is positional: sounds never reveal where a hidden player is.
 */
import { WORLDS, type DestructionEffectId, type MapId } from '@bb/shared';
import { useSettings } from '../store/settings';

export type Sfx =
  | 'countdown'
  | 'tick'
  | 'go'
  | 'select'
  | 'deny'
  | 'confirm'
  | 'step'
  | 'fall'
  | 'victory'
  | 'eliminated'
  | 'gameover'
  | 'role'
  | 'click'
  | 'hover'
  | 'copy'
  | 'target'
  | 'targetMove'
  | 'freeze'
  | 'reveal'
  | 'materialize'
  | 'multiElim'
  | 'finalRound'
  | 'suddenDeath'
  | 'sprint'
  | 'sprintEmpty'
  | 'final3'
  | 'roundStart'
  | 'survived'
  | 'moment'
  | 'winner'
  | 'draw'
  | 'showdown'
  | 'fight'
  | 'push'
  | 'shove'
  | 'edgePanic';

export type Bus = 'music' | 'ambience' | 'ui' | 'character' | 'destruction' | 'announcer';
export type EffectStage = 'anticipation' | 'charge' | 'impact' | 'tail';
export type MusicState = 'off' | 'menu' | 'lobby' | 'matchStart' | 'round' | 'finalCountdown' | 'reveal' | 'finalTwo' | 'suddenDeath' | 'showdown' | 'victory' | 'defeat';

interface ToneOpts {
  type?: OscillatorType;
  vol?: number;
  at?: number;
  slideTo?: number;
  bus?: Bus;
  attack?: number;
  detune?: number;
  reverb?: number;
  priority?: number;
}
interface NoiseOpts {
  freq?: number;
  q?: number;
  vol?: number;
  at?: number;
  type?: BiquadFilterType;
  slideTo?: number;
  bus?: Bus;
  attack?: number;
  reverb?: number;
  priority?: number;
}

/**
 * One step of a procedural sound recipe (personal elimination effects, cosmetics). `tone` = oscillator
 * frequency (Hz), `noise` = filtered noise centre frequency. `at` = seconds after the start.
 */
export type SynthStep =
  | { tone: number; dur: number; at?: number; type?: OscillatorType; slide?: number; vol?: number; attack?: number; detune?: number }
  | { noise: number; dur: number; at?: number; slide?: number; q?: number; vol?: number; filter?: BiquadFilterType; attack?: number };

const MAX_VOICES = 48;
/** Soft clipper curve: linear below ±0.8, smooth tanh-like knee up to ±0.98 (never hard digital clipping). */
const SOFT_CLIP = (() => {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    c[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  }
  return c;
})();

class AudioManager {
  private ctx: BaseAudioContext | null = null;
  /** True while rendering an offline measurement (sounds may be scheduled on a non-running context). */
  private offline = false;
  /** Measurement only: render without the soft clipper (before / after comparison). */
  private noClipper = false;
  private master!: GainNode;
  private limiter!: DynamicsCompressorNode;
  private buses = {} as Record<Bus, GainNode>;
  private musicDuck!: GainNode;
  private reverb!: ConvolverNode;
  private reverbIn!: GainNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private ambientNodes: AudioNode[] = [];
  private world: MapId | null = null;
  private lastStep = 0;
  private lastHover = 0;
  // music
  private musicState: MusicState = 'off';
  /** Final Showdown music intensity 0 … 1 (rises over the last 10 s of the duel). */
  showdownIntensity = 0;
  private wanted: MusicState = 'off';
  private musicOut: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextNoteAt = 0;
  private step = 0;
  private heartTimer: ReturnType<typeof setInterval> | null = null;
  /** Debug counters (Polish Lab / tests). */
  readonly stats = { played: 0, dropped: 0, effectSounds: 0 };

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

  get running() {
    return this.ctx?.state === 'running';
  }

  /**
   * Technical measurement (P14.8, Lab / test builds only — not reachable in production): renders what `trigger`
   * plays through the real mixing graph (buses, reverb, limiter, clipper) into an OfflineAudioContext and returns
   * the samples. Uses default volumes (all 1). Live audio is untouched.
   */
  async renderOffline(seconds: number, trigger: () => void, sampleRate = 48000, opts: { clipper?: boolean } = {}): Promise<Float32Array[]> {
    if (!LAB_ENABLED) throw new Error('offline audio measurement is only available in Lab / test builds');
    this.noClipper = opts.clipper === false;
    const prev = { ctx: this.ctx, limiter: this.limiter, master: this.master, buses: this.buses, musicDuck: this.musicDuck, reverb: this.reverb, reverbIn: this.reverbIn, noise: this.noise, voices: this.voices };
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    this.ctx = ctx;
    this.buses = {} as Record<Bus, GainNode>;
    this.voices = 0;
    this.offline = true;
    try {
      this.build(ctx);
      this.buses.music.gain.value = 0.38;
      this.buses.ambience.gain.value = 0.5;
      this.buses.ui.gain.value = 0.9;
      trigger();
    } finally {
      this.offline = false;
      this.noClipper = false;
      Object.assign(this, prev);
    }
    const buf = await ctx.startRendering();
    return [buf.getChannelData(0), buf.getChannelData(1)];
  }

  private init() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.build(ctx);
      this.applyVolumes();
      if (this.world) this.startAmbient(this.world);
      if (this.wanted !== 'off') this.setMusicState(this.wanted, true);
    }
    if (this.ctx.state === 'suspended') void (this.ctx as AudioContext).resume();
  }

  /** Mixing graph: buses → master → limiter → safety clipper → output (also used for offline measurements). */
  private build(ctx: BaseAudioContext) {
    {
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.knee.value = 8;
      this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.2;
      this.master = ctx.createGain();
      // P14.8: a gentle soft clipper after the limiter. DynamicsCompressor is not a brick wall: its 3 ms attack
      // lets fast transients through, which measured above 0 dBFS when many sounds stack (see docs/perf/audio).
      const clip = ctx.createWaveShaper();
      clip.curve = SOFT_CLIP;
      clip.oversample = '2x';
      if (this.noClipper) this.master.connect(this.limiter).connect(ctx.destination);
      else this.master.connect(this.limiter).connect(clip).connect(ctx.destination);
      for (const b of ['music', 'ambience', 'ui', 'character', 'destruction', 'announcer'] as Bus[]) {
        const g = ctx.createGain();
        if (b === 'character') {
          // P14.8: kill-effect / character sounds measured with most of their energy above 5 kHz (glass, shatter,
          // static noise; spectral centroid ~13 kHz). A gentle high shelf takes the edge off without dulling them.
          const shelf = ctx.createBiquadFilter();
          shelf.type = 'highshelf';
          shelf.frequency.value = 7000;
          shelf.gain.value = -5;
          g.connect(shelf).connect(this.master);
        } else g.connect(this.master);
        this.buses[b] = g;
      }
      this.musicDuck = ctx.createGain();
      this.musicDuck.connect(this.buses.music);
      // Short generated room reverb (decaying noise impulse) for tails.
      const len = Math.floor(ctx.sampleRate * 1.6);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = ir;
      this.reverbIn = ctx.createGain();
      this.reverbIn.gain.value = 0.5;
      this.reverbIn.connect(this.reverb).connect(this.buses.destruction);
      const nlen = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, nlen, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < nlen; i++) d[i] = Math.random() * 2 - 1;
    }
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const s = useSettings.getState();
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.buses.destruction.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.buses.music.gain.setTargetAtTime(s.music * 0.38, t, 0.05);
    this.buses.ambience.gain.setTargetAtTime(s.ambient * 0.5, t, 0.05);
    this.buses.ui.gain.setTargetAtTime(s.ui * 0.9, t, 0.05);
    this.buses.character.gain.setTargetAtTime(s.character, t, 0.05);
    this.buses.announcer.gain.setTargetAtTime(s.announcer, t, 0.05);
  }

  /** Voice limiting: when crowded, only important voices (priority ≥ 2) still start. */
  private claim(priority: number, dur: number) {
    if (this.voices >= MAX_VOICES && priority < 3) {
      this.stats.dropped++;
      return false;
    }
    if (this.voices >= MAX_VOICES * 0.7 && priority < 1) {
      this.stats.dropped++;
      return false;
    }
    this.voices++;
    this.stats.played++;
    setTimeout(() => (this.voices = Math.max(0, this.voices - 1)), (dur + 0.1) * 1000);
    return true;
  }

  private route(node: AudioNode, bus: Bus, reverb = 0) {
    node.connect(bus === 'music' ? this.musicDuck : this.buses[bus]);
    if (reverb > 0) {
      const send = this.ctx!.createGain();
      send.gain.value = reverb;
      node.connect(send).connect(this.reverbIn);
    }
  }

  private tone(freq: number, dur: number, o: ToneOpts = {}) {
    if (!this.ctx || !Number.isFinite(freq) || !Number.isFinite(dur) || !Number.isFinite(o.at ?? 0) || !this.claim(o.priority ?? 1, dur + (o.at ?? 0))) return;
    const t = this.ctx.currentTime + Math.max(0, o.at ?? 0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = o.type ?? 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.slideTo), t + dur);
    const a = o.attack ?? 0.01;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.vol ?? 0.2), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    osc.connect(g);
    this.route(g, o.bus ?? 'ui', o.reverb);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noiseBurst(dur: number, o: NoiseOpts = {}) {
    if (!this.ctx || !Number.isFinite(dur) || !Number.isFinite(o.freq ?? 1000) || !Number.isFinite(o.at ?? 0) || !this.claim(o.priority ?? 1, dur + (o.at ?? 0))) return;
    const t = this.ctx.currentTime + Math.max(0, o.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq ?? 1000, t);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t + dur);
    f.Q.value = o.q ?? 1;
    const g = this.ctx.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.vol ?? 0.4), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    src.connect(f).connect(g);
    this.route(g, o.bus ?? 'destruction', o.reverb);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  /** Plays a procedural recipe on the character bus (priority 1: dropped first when voices run out). */
  synth(steps: readonly SynthStep[], gain = 1) {
    if (!this.ctx) return;
    this.stats.effectSounds++;
    for (const st of steps) {
      if ('tone' in st) this.tone(st.tone, st.dur, { at: st.at, type: st.type ?? 'triangle', slideTo: st.slide, vol: (st.vol ?? 0.16) * gain, attack: st.attack, detune: st.detune, bus: 'character', reverb: 0.15, priority: 1 });
      else this.noiseBurst(st.dur, { freq: st.noise, at: st.at, slideTo: st.slide, q: st.q, vol: (st.vol ?? 0.3) * gain, type: st.filter, attack: st.attack, bus: 'character', reverb: 0.15, priority: 1 });
    }
  }

  /**
   * P15.15 mode identity (procedural, announcer bus). Only PUBLIC moments — the mode intro, the announced Madness
   * rule, a public infection — plus 'power', which plays only on the user's own device (like 'target').
   */
  modeCue(kind: 'intro' | 'modifier' | 'infect' | 'power', mode?: string) {
    if (!this.ctx || (this.ctx.state !== 'running' && !this.offline)) return;
    this.stats.effectSounds++;
    const an = (f: number, d: number, o: ToneOpts = {}) => this.tone(f, d, { bus: 'announcer', priority: 3, ...o });
    if (kind === 'intro') {
      // A short signature motif per mode (rising = energy, minor = threat, fifths = teams).
      const motif: Record<string, [number[], OscillatorType]> = {
        chaos: [[311, 370, 466, 622], 'sawtooth'],
        brawl_royale: [[196, 262, 392, 523], 'square'],
        team: [[392, 587, 392, 587], 'square'],
        speed: [[659, 784, 988, 1319], 'triangle'],
        powerup: [[523, 659, 784, 1047], 'triangle'],
        madness: [[440, 622, 370, 740], 'square'],
        tournament: [[523, 659, 784, 1047], 'square'],
        infection: [[220, 208, 196, 147], 'sawtooth'],
      };
      const [notes, type] = motif[mode ?? ''] ?? [[523, 659, 784, 1047], 'triangle'];
      notes.forEach((f, i) => an(f, 0.16, { type, vol: type === 'sawtooth' ? 0.05 : 0.07, at: i * 0.09 }));
      return;
    }
    if (kind === 'modifier') {
      an(880, 0.12, { type: 'square', vol: 0.07 });
      an(1175, 0.12, { type: 'square', vol: 0.07, at: 0.1, detune: 20 });
      return this.noiseBurst(0.3, { bus: 'announcer', freq: 2400, q: 2, vol: 0.06, slideTo: 600, at: 0.18, priority: 3 });
    }
    if (kind === 'infect') {
      an(185, 0.45, { type: 'sawtooth', vol: 0.06, slideTo: 92 });
      return this.noiseBurst(0.4, { bus: 'announcer', freq: 500, q: 3, vol: 0.12, type: 'bandpass', slideTo: 180, priority: 3 });
    }
    // Own power: a light rising zap on the character bus.
    this.tone(660, 0.14, { bus: 'character', type: 'triangle', vol: 0.1, slideTo: 1320, priority: 1 });
    this.noiseBurst(0.18, { bus: 'character', freq: 3000, q: 1, vol: 0.07, type: 'highpass', priority: 1 });
  }

  /** Briefly lowers the music under a big moment so nothing drowns. */
  duck(seconds: number, depth = 0.3) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(depth, t, 0.03);
    g.setTargetAtTime(1, t + seconds, 0.25);
  }

  play(name: Sfx) {
    if (!this.ctx || (this.ctx.state !== 'running' && !this.offline)) return;
    const ui = (f: number, d: number, o: ToneOpts = {}) => this.tone(f, d, { bus: 'ui', ...o });
    const an = (f: number, d: number, o: ToneOpts = {}) => this.tone(f, d, { bus: 'announcer', priority: 3, ...o });
    switch (name) {
      case 'click':
        ui(660, 0.05, { type: 'triangle', vol: 0.12 });
        return ui(990, 0.04, { type: 'sine', vol: 0.05, at: 0.02 });
      case 'hover': {
        const now = performance.now();
        if (now - this.lastHover < 70) return;
        this.lastHover = now;
        return ui(1320, 0.03, { type: 'sine', vol: 0.025, priority: 0 });
      }
      case 'copy':
        ui(880, 0.06, { type: 'triangle', vol: 0.1 });
        return ui(1320, 0.1, { type: 'triangle', vol: 0.09, at: 0.06 });
      case 'select':
        return ui(880, 0.06, { type: 'square', vol: 0.06 });
      case 'deny':
        ui(180, 0.12, { type: 'sawtooth', vol: 0.08 });
        return ui(150, 0.12, { type: 'sawtooth', vol: 0.06, at: 0.08 });
      case 'confirm':
        ui(523, 0.09, { type: 'square', vol: 0.09 });
        return ui(784, 0.14, { type: 'square', vol: 0.09, at: 0.08 });
      case 'target':
        // Destroyer-only feedback (plays only on their own client).
        ui(1046, 0.06, { type: 'square', vol: 0.07 });
        ui(1568, 0.09, { type: 'triangle', vol: 0.06, at: 0.05 });
        return this.noiseBurst(0.08, { bus: 'ui', freq: 3000, q: 3, vol: 0.08 });
      case 'targetMove':
        return ui(1175, 0.05, { type: 'triangle', vol: 0.06 });
      case 'step': {
        const now = performance.now();
        if (now - this.lastStep < 60) return;
        this.lastStep = now;
        return this.noiseBurst(0.07, { bus: 'character', freq: 420 + Math.random() * 160, q: 2, vol: 0.22, type: 'lowpass', priority: 0 });
      }
      case 'sprint':
        return this.noiseBurst(0.25, { bus: 'character', freq: 900, q: 1.2, vol: 0.12, slideTo: 2600 });
      case 'sprintEmpty':
        this.tone(330, 0.08, { bus: 'character', type: 'triangle', vol: 0.06 });
        return this.tone(247, 0.12, { bus: 'character', type: 'triangle', vol: 0.06, at: 0.07 });
      case 'tick':
        return an(740, 0.08, { type: 'square', vol: 0.1 });
      case 'countdown':
        return an(600, 0.09, { type: 'triangle', vol: 0.12 });
      case 'go':
      case 'roundStart':
        an(988, 0.22, { type: 'square', vol: 0.11 });
        an(1318, 0.3, { type: 'triangle', vol: 0.1, at: 0.05 });
        return this.noiseBurst(0.25, { bus: 'announcer', freq: 5000, q: 0.6, vol: 0.06, type: 'highpass' });
      case 'role':
        // Identical for destroyer and runners on purpose.
        an(330, 0.5, { type: 'triangle', vol: 0.1 });
        an(494, 0.5, { type: 'triangle', vol: 0.07, at: 0.12 });
        return an(659, 0.6, { type: 'sine', vol: 0.07, at: 0.24 });
      case 'showdown':
        this.duck(2.2, 0.12);
        this.noiseBurst(0.9, { bus: 'announcer', freq: 180, q: 0.8, vol: 0.32, type: 'lowpass', slideTo: 1800, priority: 3 });
        [98, 147, 196].forEach((f) => an(f, 1.6, { type: 'sawtooth', vol: 0.06 }));
        return [392, 466, 587, 784].forEach((f, i) => an(f, 0.32, { type: 'square', vol: 0.07, at: 0.35 + i * 0.12 }));
      case 'fight':
        this.duck(0.8, 0.2);
        an(196, 0.35, { type: 'sawtooth', vol: 0.12, slideTo: 392 });
        an(1175, 0.3, { type: 'square', vol: 0.1, at: 0.04 });
        return this.noiseBurst(0.35, { bus: 'announcer', freq: 2500, q: 0.6, vol: 0.18, type: 'bandpass', priority: 3 });
      case 'push':
        // Own press feedback: short, light, low priority (may be dropped by the voice limiter).
        return this.tone(150 + Math.random() * 30, 0.06, { bus: 'character', type: 'square', vol: 0.05, slideTo: 90, priority: 0 });
      case 'shove':
        this.noiseBurst(0.12, { bus: 'character', freq: 900, q: 0.9, vol: 0.09, type: 'bandpass', priority: 1 });
        return this.tone(110, 0.12, { bus: 'character', type: 'triangle', vol: 0.12, slideTo: 70, priority: 1 });
      case 'edgePanic':
        return [988, 880].forEach((f, i) => an(f, 0.08, { type: 'square', vol: 0.06, at: i * 0.09 }));
      case 'final3':
        an(1318, 0.07, { type: 'square', vol: 0.1 });
        return an(659, 0.1, { type: 'sine', vol: 0.08 });
      case 'freeze':
        this.duck(0.9, 0.15);
        this.noiseBurst(0.4, { bus: 'announcer', freq: 6000, q: 0.5, vol: 0.2, type: 'highpass', slideTo: 9500, priority: 3 });
        an(1568, 0.45, { type: 'sine', vol: 0.07, slideTo: 2093 });
        return an(2093, 0.5, { type: 'sine', vol: 0.04, at: 0.04, slideTo: 3136 });
      case 'reveal':
      case 'materialize':
        this.noiseBurst(0.5, { bus: 'announcer', freq: 300, q: 0.7, vol: 0.28, type: 'lowpass', slideTo: 2600, priority: 3 });
        an(220, 0.45, { type: 'sawtooth', vol: 0.04, slideTo: 440 });
        return an(880, 0.3, { type: 'sine', vol: 0.05, at: 0.18, slideTo: 1320 });
      case 'fall':
        return this.tone(700, 1.1, { bus: 'character', type: 'triangle', vol: 0.13, slideTo: 70, priority: 2 });
      case 'eliminated':
        [392, 330, 262].forEach((f, i) => an(f, 0.28, { type: 'square', vol: 0.08, at: i * 0.2 }));
        return an(131, 0.6, { type: 'triangle', vol: 0.12, at: 0.6 });
      case 'survived':
        an(659, 0.12, { type: 'triangle', vol: 0.08 });
        return an(988, 0.25, { type: 'triangle', vol: 0.08, at: 0.1 });
      case 'moment':
        an(1047, 0.1, { type: 'square', vol: 0.06 });
        an(1397, 0.1, { type: 'square', vol: 0.06, at: 0.08 });
        return an(2093, 0.2, { type: 'sine', vol: 0.05, at: 0.16 });
      case 'multiElim':
        this.duck(1.2);
        [196, 233, 277, 330].forEach((f, i) => an(f, 0.18, { type: 'square', vol: 0.08, at: i * 0.07 }));
        return an(98, 0.8, { type: 'triangle', vol: 0.18, at: 0.25, slideTo: 49 });
      case 'finalRound':
        this.duck(1.4);
        [392, 523, 659, 784].forEach((f, i) => an(f, 0.24, { type: 'sawtooth', vol: 0.055, at: i * 0.11 }));
        return an(98, 1.2, { type: 'sine', vol: 0.2, at: 0.45 });
      case 'suddenDeath':
        this.duck(1.6);
        for (let i = 0; i < 3; i++) an(880, 0.35, { type: 'sawtooth', vol: 0.06, at: i * 0.4, slideTo: 440 });
        return an(55, 1.4, { type: 'sine', vol: 0.22 });
      case 'victory':
      case 'winner':
        [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => an(f, i === 6 ? 0.6 : 0.2, { type: 'square', vol: 0.085, at: i * 0.12 }));
        return [262, 330, 392].forEach((f) => an(f, 1.2, { type: 'triangle', vol: 0.06, at: 0.72 }));
      case 'gameover':
        [523, 494, 466, 392].forEach((f, i) => an(f, 0.3, { type: 'triangle', vol: 0.09, at: i * 0.2 }));
        return;
      case 'draw':
        [440, 440, 523].forEach((f, i) => an(f, 0.25, { type: 'triangle', vol: 0.08, at: i * 0.22 }));
        return;
    }
  }

  /**
   * Layered destruction sound for one effect stage. Every effect has its own palette — the
   * lightning crack, meteor thud and glass shatter never share an explosion sample.
   */
  effect(id: DestructionEffectId, stage: EffectStage, at = 0, blocks = 1) {
    if (!this.ctx || (this.ctx.state !== 'running' && !this.offline)) return;
    this.stats.effectSounds++;
    const v = Math.min(1.35, 0.85 + 0.12 * blocks);
    const T = (f: number, d: number, o: ToneOpts = {}) => this.tone(f, d, { bus: 'destruction', priority: stage === 'impact' ? 3 : 2, ...o, vol: (o.vol ?? 0.2) * v, at: at + (o.at ?? 0) });
    const N = (d: number, o: NoiseOpts = {}) => this.noiseBurst(d, { bus: 'destruction', priority: stage === 'impact' ? 3 : 2, ...o, vol: (o.vol ?? 0.3) * v, at: at + (o.at ?? 0) });
    const ticks = (n: number, span: number, f: [number, number], vol: number, q = 6) => {
      for (let i = 0; i < n; i++) N(0.04 + Math.random() * 0.04, { freq: f[0] + Math.random() * (f[1] - f[0]), q, vol, at: Math.random() * span });
    };
    if (stage === 'impact') this.duck(1.1, 0.28);
    switch (id) {
      case 'classic':
        if (stage === 'anticipation') return N(0.9, { type: 'lowpass', freq: 160, slideTo: 420, vol: 0.25, attack: 0.6 });
        if (stage === 'charge') return ticks(5, 0.4, [1800, 3200], 0.2);
        if (stage === 'impact') {
          T(85, 0.9, { type: 'sine', vol: 0.5, slideTo: 32 });
          N(1.1, { type: 'lowpass', freq: 1400, slideTo: 140, vol: 0.55, reverb: 0.4 });
          return N(0.12, { freq: 2200, q: 1.2, vol: 0.35 });
        }
        return ticks(9, 0.9, [2500, 5000], 0.12, 8);
      case 'thunder':
        if (stage === 'anticipation') {
          N(1.0, { freq: 500, q: 0.8, slideTo: 1400, vol: 0.12, attack: 0.7 });
          return ticks(6, 0.9, [4000, 7000], 0.06, 10);
        }
        if (stage === 'charge') {
          T(60, 0.45, { type: 'sawtooth', vol: 0.08, attack: 0.3 });
          return ticks(8, 0.4, [5000, 9000], 0.1, 12);
        }
        if (stage === 'impact') {
          N(0.09, { type: 'highpass', freq: 2600, vol: 0.9 });
          N(0.25, { freq: 1200, q: 0.5, vol: 0.45, at: 0.02 });
          N(2.6, { type: 'lowpass', freq: 220, slideTo: 60, vol: 0.55, at: 0.05, reverb: 0.6 });
          return T(48, 1.6, { type: 'sine', vol: 0.35, at: 0.04 });
        }
        for (let i = 0; i < 5; i++) T(2000 + Math.random() * 4000, 0.04, { type: 'square', vol: 0.05, at: 0.25 + i * 0.07, slideTo: 800 });
        return;
      case 'meteor':
        if (stage === 'anticipation') {
          N(0.95, { freq: 300, q: 1.4, slideTo: 2800, vol: 0.3, attack: 0.8 });
          return T(620, 0.95, { type: 'sine', vol: 0.06, slideTo: 180, attack: 0.5 });
        }
        if (stage === 'charge') return N(0.45, { type: 'highpass', freq: 1500, slideTo: 5000, vol: 0.2, attack: 0.3 });
        if (stage === 'impact') {
          T(58, 1.2, { type: 'sine', vol: 0.65, slideTo: 26 });
          N(0.8, { type: 'lowpass', freq: 500, slideTo: 90, vol: 0.7, reverb: 0.5 });
          return N(0.3, { freq: 900, q: 0.9, vol: 0.4, at: 0.02 });
        }
        ticks(10, 1.4, [600, 1600], 0.14, 4);
        return N(1.5, { type: 'lowpass', freq: 180, vol: 0.18, reverb: 0.5 });
      case 'blackhole':
        if (stage === 'anticipation') {
          T(38, 1.1, { type: 'sine', vol: 0.4, attack: 0.8 });
          T(39.5, 1.1, { type: 'sine', vol: 0.3, attack: 0.8 });
          return N(1.1, { type: 'lowpass', freq: 2400, slideTo: 180, vol: 0.18, attack: 0.9 });
        }
        if (stage === 'charge') return T(110, 0.45, { type: 'sawtooth', vol: 0.06, slideTo: 55, attack: 0.3 });
        if (stage === 'impact') {
          T(240, 0.35, { type: 'sine', vol: 0.5, slideTo: 28 });
          return N(0.5, { type: 'lowpass', freq: 3200, slideTo: 80, vol: 0.5, reverb: 0.5 });
        }
        return T(34, 1.4, { type: 'sine', vol: 0.3, at: 0.1 });
      case 'frozen':
        if (stage === 'anticipation') {
          for (let i = 0; i < 6; i++) T(2200 + Math.random() * 2400, 0.25, { type: 'sine', vol: 0.05, at: i * 0.13 });
          return N(0.9, { type: 'highpass', freq: 5000, vol: 0.08, attack: 0.5 });
        }
        if (stage === 'charge') return ticks(7, 0.4, [3500, 6500], 0.14, 10);
        if (stage === 'impact') {
          for (let i = 0; i < 9; i++) N(0.05 + Math.random() * 0.08, { type: 'highpass', freq: 3000 + Math.random() * 4000, vol: 0.4, at: Math.random() * 0.12 });
          for (let i = 0; i < 6; i++) T(2600 + Math.random() * 3600, 0.3, { type: 'sine', vol: 0.09, at: Math.random() * 0.15, reverb: 0.4 });
          return T(180, 0.25, { type: 'triangle', vol: 0.2, slideTo: 90 });
        }
        for (let i = 0; i < 8; i++) T(3000 + Math.random() * 3000, 0.2, { type: 'sine', vol: 0.04, at: 0.1 + Math.random() * 1.1, reverb: 0.5 });
        return;
      case 'laser':
        if (stage === 'anticipation') {
          T(180, 0.95, { type: 'sine', vol: 0.12, slideTo: 1400, attack: 0.6 });
          return T(90, 0.95, { type: 'square', vol: 0.03, slideTo: 180, attack: 0.6 });
        }
        if (stage === 'charge') {
          T(110, 0.5, { type: 'sawtooth', vol: 0.12 });
          return T(221, 0.5, { type: 'sawtooth', vol: 0.08, detune: 12 });
        }
        if (stage === 'impact') {
          T(1600, 0.35, { type: 'sine', vol: 0.35, slideTo: 90 });
          N(0.3, { freq: 1500, q: 1, vol: 0.4, reverb: 0.3 });
          return T(70, 0.6, { type: 'sine', vol: 0.4, slideTo: 35 });
        }
        return N(0.9, { type: 'highpass', freq: 6000, vol: 0.1 });
      case 'glitch':
        if (stage === 'anticipation') {
          for (let i = 0; i < 10; i++) T([220, 330, 440, 660, 880, 1320][Math.floor(Math.random() * 6)], 0.04, { type: 'square', vol: 0.06, at: i * 0.075 });
          return;
        }
        if (stage === 'charge') {
          for (let i = 0; i < 6; i++) N(0.04, { freq: 2000, q: 2, vol: 0.18, at: i * 0.07 });
          return;
        }
        if (stage === 'impact') {
          T(2000, 0.3, { type: 'square', vol: 0.18, slideTo: 60 });
          N(0.18, { type: 'highpass', freq: 1200, vol: 0.4 });
          return T(55, 0.4, { type: 'square', vol: 0.15 });
        }
        for (let i = 0; i < 7; i++) T(1400 - i * 170, 0.04, { type: 'square', vol: 0.05, at: 0.1 + i * 0.06 });
        return;
      case 'collapse':
        if (stage === 'anticipation') {
          for (let i = 0; i < 4; i++) N(0.25, { type: 'lowpass', freq: 260, vol: 0.18, at: i * 0.24 });
          return T(68, 1.1, { type: 'sine', vol: 0.2, attack: 0.6 });
        }
        if (stage === 'charge') return ticks(6, 0.4, [1200, 2200], 0.2, 4);
        if (stage === 'impact') {
          N(1.4, { type: 'lowpass', freq: 900, slideTo: 110, vol: 0.6, reverb: 0.4 });
          return T(45, 1.2, { type: 'sine', vol: 0.45 });
        }
        return ticks(12, 1.5, [300, 900], 0.12, 3);
      case 'portal':
        if (stage === 'anticipation') {
          [330, 415, 494].forEach((f) => T(f, 1.0, { type: 'sine', vol: 0.05, slideTo: f * 1.5, attack: 0.6, detune: 8 }));
          return N(1.0, { freq: 900, q: 3, slideTo: 2400, vol: 0.1, attack: 0.6 });
        }
        if (stage === 'charge') return T(80, 0.45, { type: 'sine', vol: 0.2, slideTo: 160 });
        if (stage === 'impact') {
          T(320, 0.4, { type: 'sine', vol: 0.45, slideTo: 38 });
          return N(0.6, { type: 'lowpass', freq: 2200, slideTo: 120, vol: 0.4, reverb: 0.5 });
        }
        T(900, 0.12, { type: 'sine', vol: 0.15, at: 0.95, slideTo: 1700 });
        return T(1700, 0.5, { type: 'sine', vol: 0.05, at: 1.05, reverb: 0.6 });
      case 'lava':
        if (stage === 'anticipation') {
          for (let i = 0; i < 9; i++) T(90 + Math.random() * 120, 0.08, { type: 'sine', vol: 0.12, at: i * 0.1 + Math.random() * 0.05, slideTo: 260 });
          return N(1.0, { type: 'highpass', freq: 4000, vol: 0.05, attack: 0.6 });
        }
        if (stage === 'charge') return N(0.45, { type: 'lowpass', freq: 200, slideTo: 500, vol: 0.3, attack: 0.3 });
        if (stage === 'impact') {
          N(1.8, { type: 'lowpass', freq: 650, slideTo: 200, vol: 0.6, attack: 0.03, reverb: 0.3 });
          T(60, 1.0, { type: 'sine', vol: 0.4, slideTo: 40 });
          return ticks(6, 0.3, [2000, 5000], 0.15);
        }
        ticks(14, 2, [1500, 4500], 0.08, 5);
        return N(1.6, { type: 'highpass', freq: 5000, vol: 0.06 });
      case 'energy':
        if (stage === 'anticipation') {
          T(110, 1.0, { type: 'sine', vol: 0.15, slideTo: 880, attack: 0.7 });
          return T(220, 1.0, { type: 'sawtooth', vol: 0.03, slideTo: 1760, attack: 0.7 });
        }
        if (stage === 'charge') {
          for (let i = 0; i < 5; i++) T(880 + i * 110, 0.06, { type: 'square', vol: 0.06, at: i * 0.08 });
          return;
        }
        if (stage === 'impact') {
          T(950, 0.5, { type: 'sine', vol: 0.4, slideTo: 60 });
          N(0.45, { freq: 3000, q: 0.8, slideTo: 300, vol: 0.4, reverb: 0.45 });
          return T(1760, 0.15, { type: 'triangle', vol: 0.12 });
        }
        for (let i = 0; i < 6; i++) T(1320 + Math.random() * 1200, 0.3, { type: 'sine', vol: 0.04, at: 0.1 + i * 0.12, reverb: 0.5 });
        return;
    }
  }

  // ───────── heartbeat (DANGER + final seconds) ─────────
  heartbeat(on: boolean, fast = false) {
    if (this.heartTimer) clearInterval(this.heartTimer);
    this.heartTimer = null;
    if (!on) return;
    const beat = () => {
      this.tone(62, 0.12, { bus: 'announcer', type: 'sine', vol: 0.45, priority: 2 });
      this.tone(55, 0.14, { bus: 'announcer', type: 'sine', vol: 0.36, at: 0.17, priority: 2 });
    };
    beat();
    this.heartTimer = setInterval(beat, fast ? 430 : 620);
  }

  // ───────── dynamic music (procedural, crossfaded between states) ─────────
  setMusicState(state: MusicState, force = false) {
    this.wanted = state;
    if (!this.ctx) return;
    if (state === this.musicState && !force) return;
    const prev = this.musicState;
    this.musicState = state;
    const t = this.ctx.currentTime;
    const fade = prev === 'reveal' || state === 'reveal' ? 0.25 : 0.8;
    if (this.musicOut) {
      const old = this.musicOut;
      old.gain.cancelScheduledValues(t);
      old.gain.setTargetAtTime(0.0001, t, fade / 3);
      setTimeout(() => old.disconnect(), (fade + 1.5) * 1000);
    }
    this.musicOut = null;
    if (state === 'off') return this.stopSequencer();
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setTargetAtTime(1, t, fade / 3);
    g.connect(this.musicDuck);
    this.musicOut = g;
    // One-shot stingers on entering some states.
    if (state === 'matchStart') this.stinger([392, 523, 659, 784], 0.11);
    if (state === 'victory') this.stinger([523, 659, 784, 1047, 1319], 0.12);
    if (state === 'defeat') this.stinger([392, 370, 349, 262], 0.2);
    if (state === 'finalTwo') this.stinger([220, 262, 330, 440], 0.16);
    this.startSequencer();
  }

  get music() {
    return this.musicState;
  }

  private stinger(notes: number[], step: number) {
    notes.forEach((f, i) => this.tone(f, step * 1.6, { bus: 'music', type: 'square', vol: 0.11, at: i * step, priority: 2 }));
  }

  private startSequencer() {
    if (this.musicTimer || !this.ctx) return;
    this.nextNoteAt = this.ctx.currentTime + 0.05;
    this.musicTimer = setInterval(() => this.schedule(), 30);
  }

  private stopSequencer() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  /** Look-ahead scheduler on the audio clock (sample-accurate, independent of frame rate). */
  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.musicOut) return;
    while (this.nextNoteAt < ctx.currentTime + 0.12) {
      this.note(this.nextNoteAt - ctx.currentTime);
      this.nextNoteAt += this.stepLength();
      this.step++;
    }
  }

  private stepLength() {
    switch (this.musicState) {
      case 'menu':
      case 'lobby':
        return 0.19;
      case 'finalCountdown':
        return 0.11;
      case 'showdown':
        // Tension rises: 0.15 s per step at intensity 0 → 0.09 s in the last seconds.
        return 0.15 - 0.06 * this.showdownIntensity;
      case 'suddenDeath':
        return 0.125;
      case 'finalTwo':
        return 0.14;
      case 'reveal':
        return 0.25;
      case 'victory':
      case 'defeat':
        return 0.22;
      default:
        return 0.16;
    }
  }

  private mtone(freq: number, dur: number, at: number, type: OscillatorType, vol: number, slideTo?: number) {
    if (!this.ctx || !this.musicOut || !Number.isFinite(freq) || !Number.isFinite(at) || !this.claim(0, dur + at)) return;
    const t = this.ctx.currentTime + Math.max(0, at);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.musicOut);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private note(at: number) {
    const s = this.step;
    const state = this.musicState;
    const minor = [1, 1.189, 1.335, 1.498, 1.782, 2];
    const major = [1, 1.122, 1.26, 1.498, 1.682, 2];
    const bar = Math.floor(s / 8) % 4;
    switch (state) {
      case 'menu':
      case 'lobby': {
        const root = 110;
        const prog = [1, 1.189, 0.891, 1];
        if (s % 4 === 0) this.mtone(root * prog[bar], 0.4, at, 'triangle', 0.24);
        if (s % 2 === 0) this.mtone(root * 4 * prog[bar] * (state === 'lobby' ? major : minor)[(s / 2 + bar) % 6], 0.15, at, 'square', 0.045);
        if (state === 'lobby' && s % 8 === 4) this.mtone(7000, 0.02, at, 'square', 0.02);
        return;
      }
      case 'matchStart':
      case 'round': {
        const root = 110;
        const prog = [1, 0.891, 1.189, 1];
        if (s % 4 === 0) this.mtone(root * prog[bar], 0.36, at, 'triangle', 0.24);
        if (s % 2 === 1) this.mtone(7000, 0.02, at, 'square', 0.022);
        if (s % 2 === 0) this.mtone(root * 4 * prog[bar] * minor[(s * 3 + bar) % 6], 0.11, at, 'square', 0.04);
        return;
      }
      case 'finalCountdown': {
        const root = 110;
        if (s % 2 === 0) this.mtone(root, 0.1, at, 'triangle', 0.26);
        this.mtone(7000, 0.015, at, 'square', 0.025);
        if (s % 4 === 0) this.mtone(60, 0.12, at, 'sine', 0.28, 40);
        if (s % 8 === 6) this.mtone(root * 8 * (1 + (s % 32) / 64), 0.07, at, 'sawtooth', 0.035);
        return;
      }
      case 'showdown': {
        const root = 82.4;
        const k = this.showdownIntensity;
        if (s % 2 === 0) this.mtone(root * (s % 8 < 4 ? 1 : 1.122), 0.14, at, 'sawtooth', 0.13 + 0.06 * k);
        if (s % 4 === 0) this.mtone(55, 0.14, at, 'sine', 0.3, 38);
        if (s % 4 === 2) this.mtone(5000, 0.02, at, 'square', 0.02 + 0.02 * k);
        if (k > 0.3 && s % 2 === 1) this.mtone(root * 8 * minor[(s + bar) % 6], 0.06, at, 'square', 0.025 + 0.02 * k);
        if (k > 0.7 && s % 8 === 0) this.mtone(root * 16, 0.4, at, 'sine', 0.03, root * 24);
        return;
      }
      case 'reveal':
        // Tension gap: a low drone pulse only.
        if (s % 4 === 0) this.mtone(55, 0.9, at, 'sine', 0.12);
        return;
      case 'finalTwo': {
        const root = 98;
        const prog = [1, 1.059, 0.944, 1];
        if (s % 2 === 0) this.mtone(root * prog[bar] * (s % 4 === 0 ? 1 : 1.498), 0.13, at, 'triangle', 0.22);
        if (s % 8 === 0) [1, 1.189, 1.498].forEach((k) => this.mtone(root * 4 * k * prog[bar], 1.0, at, 'sine', 0.035));
        if (s % 4 === 2) this.mtone(6000, 0.02, at, 'square', 0.02);
        return;
      }
      case 'suddenDeath': {
        const root = 98;
        const prog = [1, 1.059, 1, 0.944];
        if (s % 2 === 0) this.mtone(root * prog[bar], 0.12, at, 'sawtooth', 0.12);
        if (s % 4 === 0) this.mtone(60, 0.12, at, 'sine', 0.3, 40);
        if (s % 2 === 1) this.mtone(root * 8 * minor[(s + bar) % 6], 0.06, at, 'square', 0.03);
        return;
      }
      case 'victory': {
        const root = 131;
        if (s % 4 === 0) this.mtone(root * [1, 1.335, 1.498, 1.335][bar], 0.5, at, 'triangle', 0.2);
        if (s % 2 === 0) this.mtone(root * 4 * major[(s / 2 + bar) % 6], 0.16, at, 'square', 0.04);
        return;
      }
      case 'defeat': {
        const root = 98;
        if (s % 8 === 0) this.mtone(root * [1, 0.891, 0.841, 0.75][bar], 1.4, at, 'triangle', 0.18);
        if (s % 4 === 2) this.mtone(root * 4 * minor[(Math.floor(s / 4) + bar) % 6], 0.4, at, 'sine', 0.04); // integer index (s/4 was fractional → NaN)
        return;
      }
    }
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
    g.gain.value = 0;
    g.gain.setTargetAtTime(def.kind === 'space' ? 0.15 : 0.35, ctx.currentTime, 0.6); // fade in
    src.connect(filter).connect(g).connect(this.buses.ambience);
    const nodes: AudioNode[] = [src, filter, lfo, lfoGain, g];
    if (def.kind === 'hum' || def.kind === 'space') {
      const o = ctx.createOscillator();
      o.type = def.kind === 'hum' ? 'sawtooth' : 'sine';
      o.frequency.value = def.baseFreq;
      const og = ctx.createGain();
      og.gain.value = def.kind === 'hum' ? 0.02 : 0.05;
      o.connect(og).connect(this.buses.ambience);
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
if (typeof window !== 'undefined') (window as unknown as { __bbAudio: AudioManager }).__bbAudio = audio;
