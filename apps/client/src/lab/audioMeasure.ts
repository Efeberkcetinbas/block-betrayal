import { DESTRUCTION_EFFECTS } from '@bb/shared';
import { audio, type EffectStage, type Sfx } from '../audio/AudioManager';
import { ensureFx, PERSONAL_FX, PERSONAL_FX_IDS } from '../three/effects/personal/registry';
import { CEREMONY_FANFARE, VICTORY_SOUNDS } from '../cosmetics/victorySounds';
import { seeded } from '../three/effects/config';

/**
 * P14.8 technical audio measurements (Polish Lab / test builds only). Every sound is rendered OFFLINE through the
 * real mixing graph (buses, reverb, limiter, soft clipper) and measured: peak and RMS level, clipped samples,
 * spectral centroid and the share of energy above 5 kHz (a harshness proxy), and tail length.
 * These are numbers, not a listening test — they cannot say whether something sounds good.
 */
const SFX: Sfx[] = ['countdown', 'tick', 'go', 'select', 'deny', 'confirm', 'step', 'fall', 'victory', 'eliminated', 'gameover', 'role', 'click', 'hover', 'copy', 'target', 'targetMove', 'freeze', 'reveal', 'materialize', 'multiElim', 'finalRound', 'suddenDeath', 'sprint', 'sprintEmpty', 'final3', 'roundStart', 'survived', 'moment', 'winner', 'draw', 'showdown', 'fight', 'push', 'shove', 'edgePanic'];
const STAGES: EffectStage[] = ['anticipation', 'charge', 'impact', 'tail'];

export interface AudioStats {
  peakDb: number;
  rmsDb: number;
  clipped: number;
  centroidHz: number;
  hf5k: number;
  tailS: number;
}
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -120);

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(a * k);
        const wi = Math.sin(a * k);
        const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k + len / 2] = re[i + k] - xr;
        im[i + k + len / 2] = im[i + k] - xi;
        re[i + k] += xr;
        im[i + k] += xi;
      }
  }
}

export function analyse(ch: Float32Array[], sr = 48000): AudioStats {
  const L = ch[0];
  const R = ch[1] ?? ch[0];
  let peak = 0;
  let sum = 0;
  let clipped = 0;
  let last = 0;
  for (let i = 0; i < L.length; i++) {
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
    if (a >= 0.999) clipped++;
    if (a > 0.001) last = i;
    sum += (L[i] * L[i] + R[i] * R[i]) / 2;
  }
  // RMS over the audible part only (start → last sample above −60 dB).
  const rms = Math.sqrt(sum / Math.max(1, last + 1));
  // Spectrum of the loudest 4096-sample window.
  const N = 4096;
  let best = 0;
  let bestE = -1;
  for (let s = 0; s + N <= L.length; s += N / 2) {
    let e = 0;
    for (let i = s; i < s + N; i += 4) e += L[i] * L[i];
    if (e > bestE) (bestE = e), (best = s);
  }
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N && best + i < L.length; i++) re[i] = ((L[best + i] + R[best + i]) / 2) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  let tot = 0;
  let hf = 0;
  let cen = 0;
  for (let k = 1; k < N / 2; k++) {
    const p = re[k] * re[k] + im[k] * im[k];
    const f = (k * sr) / N;
    tot += p;
    cen += p * f;
    if (f >= 5000) hf += p;
  }
  return { peakDb: +db(peak).toFixed(2), rmsDb: +db(rms).toFixed(2), clipped, centroidHz: Math.round(tot ? cen / tot : 0), hf5k: +(tot ? hf / tot : 0).toFixed(3), tailS: +((last + 1) / sr).toFixed(2) };
}

let clipper = true;
const render = async (seconds: number, fn: () => void) => analyse(await audio.renderOffline(seconds, fn, 48000, { clipper }));

/** Renders and measures every game sound group + stress mixes. Takes a few seconds (offline rendering). */
export async function measureAudio(o: { clipper?: boolean } = {}) {
  clipper = o.clipper !== false;
  await ensureFx(PERSONAL_FX_IDS);
  const out: Record<string, Record<string, AudioStats>> = { sfx: {}, destruction: {}, kill: {}, victory: {}, stress: {}, mode: {} };
  for (const s of SFX) out.sfx[s] = await render(3, () => audio.play(s));
  // P15.15 mode cues.
  for (const m of ['classic', 'chaos', 'brawl_royale', 'team', 'speed', 'powerup', 'madness', 'tournament', 'infection']) out.mode[`intro.${m}`] = await render(2, () => audio.modeCue('intro', m));
  for (const k of ['modifier', 'infect', 'power'] as const) out.mode[k] = await render(2, () => audio.modeCue(k));
  out.stress.modeRound = await render(3, () => {
    audio.modeCue('intro', 'madness');
    audio.modeCue('modifier');
    audio.play('role');
    audio.modeCue('infect');
    audio.modeCue('power');
  });
  for (const id of DESTRUCTION_EFFECTS) out.destruction[id] = await render(4, () => STAGES.forEach((st, i) => audio.effect(id, st, i * 0.5, 1)));
  for (const id of PERSONAL_FX_IDS) out.kill[id] = await render(3, () => PERSONAL_FX[id].sound({ rand: seeded(3) } as never));
  for (const [id, steps] of Object.entries(VICTORY_SOUNDS)) out.victory[id] = await render(4, () => audio.synth(steps, 1.3));
  out.victory.fanfare = await render(2, () => audio.synth(CEREMONY_FANFARE, 1.2));
  // Worst cases: everything a big round can stack on one frame.
  out.stress.collapse10 = await render(4, () => {
    audio.effect('meteor', 'impact', 0, 9);
    audio.play('multiElim');
    PERSONAL_FX_IDS.slice(0, 10).forEach((id) => PERSONAL_FX[id].sound({ rand: seeded(5) } as never));
  });
  out.stress.ceremony = await render(5, () => {
    audio.synth(CEREMONY_FANFARE, 1.2);
    audio.synth(VICTORY_SOUNDS['victory.fireworks'], 1.3);
    audio.play('winner');
  });
  out.stress.brawl10 = await render(3, () => {
    for (let i = 0; i < 40; i++) audio.play(i % 2 ? 'shove' : 'push');
    audio.play('edgePanic');
    audio.play('fight');
  });
  return { stats: out, voices: { ...audio.stats } };
}
