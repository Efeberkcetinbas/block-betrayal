import type { SynthStep } from '../audio/AudioManager';

/** Short procedural sound for each of the 12 victory animations (played once when the clip starts). */
const n = (tone: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 0.16, slide?: number): SynthStep => ({ tone, at, dur, type, vol, ...(slide ? { slide } : {}) });
export const VICTORY_SOUNDS: Record<string, SynthStep[]> = {
  'victory.cheer': [n(523, 0, 0.12), n(659, 0.12, 0.12), n(784, 0.24, 0.3, 'square', 0.12)],
  'victory.victory_dance': [n(392, 0, 0.1, 'square'), n(523, 0.15, 0.1, 'square'), n(392, 0.3, 0.1, 'square'), n(659, 0.45, 0.25, 'square')],
  'victory.golden_crown': [n(1320, 0.3, 0.9, 'sine', 0.09, 880), { noise: 7000, at: 0.3, dur: 0.9, vol: 0.035 }, n(1568, 1.2, 0.5, 'triangle', 0.12), n(2093, 1.26, 0.7, 'sine', 0.08), { noise: 9000, at: 1.2, dur: 0.25, vol: 0.06 }],
  'victory.champion_pose': [n(196, 0, 0.18, 'sawtooth', 0.1), n(262, 0.18, 0.18, 'sawtooth', 0.1), n(392, 0.36, 0.5, 'sawtooth', 0.1), n(2637, 0.45, 0.3, 'sine', 0.06), n(523, 1.2, 0.12, 'square', 0.07), n(523, 2.1, 0.12, 'square', 0.07)],
  'victory.confetti': [{ noise: 3000, at: 0.35, dur: 0.2, vol: 0.14 }, n(1046, 0.4, 0.15), n(1318, 0.5, 0.15), n(1568, 0.6, 0.3), { noise: 3000, at: 1.8, dur: 0.2, vol: 0.12 }, n(1318, 1.85, 0.15), n(1760, 1.95, 0.3)],
  'victory.robot_dance': [...[0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75].map((at, i) => n(i % 2 ? 330 : 220, at, 0.06, 'square', 0.08)), n(440, 2.0, 0.2, 'square', 0.1, 880)],
  'victory.bow': [n(440, 0, 0.4, 'sine', 0.14, 330), n(330, 0.45, 0.5, 'sine', 0.1)],
  'victory.floating_throne': [{ noise: 300, at: 0.1, dur: 0.12, vol: 0.12 }, { noise: 260, at: 0.45, dur: 0.14, vol: 0.12 }, { noise: 220, at: 0.95, dur: 0.16, vol: 0.1 }, n(262, 1.35, 1.0, 'sine', 0.09), n(330, 1.45, 1.0, 'sine', 0.07), n(392, 1.55, 1.0, 'sine', 0.07), n(523, 1.75, 0.9, 'triangle', 0.07)],
  'victory.fireworks': [...[0.2, 0.75, 1.3].map((at) => n(500, at, 0.5, 'sine', 0.06, 1500)), ...[0.75, 1.3, 1.85].flatMap((at) => [{ noise: 1800, at, dur: 0.35, vol: 0.14 } as SynthStep, { noise: 6000, at: at + 0.05, dur: 0.5, vol: 0.04 } as SynthStep])],
  'victory.backflip': [{ noise: 1200, at: 0.25, dur: 0.5, vol: 0.06, slide: 3000 }, n(330, 0.3, 0.5, 'triangle', 0.1, 990), { noise: 220, at: 0.88, dur: 0.1, vol: 0.14 }, { noise: 1200, at: 1.65, dur: 0.5, vol: 0.05, slide: 3000 }, { noise: 220, at: 2.28, dur: 0.1, vol: 0.12 }, n(660, 2.4, 0.15, 'square', 0.08)],
  'victory.royal_salute': [n(392, 0, 0.15, 'sawtooth', 0.11), n(392, 0.17, 0.15, 'sawtooth', 0.11), n(523, 0.34, 0.5, 'sawtooth', 0.12)],
  'victory.level_twenty': [n(523, 0, 0.12), n(659, 0.1, 0.12), n(784, 0.2, 0.12), n(1046, 0.3, 0.12), n(1318, 0.4, 0.5, 'sine', 0.12), ...[0.3, 0.9, 1.5, 2.1, 2.7].map((at, i) => n(1568 + i * 196, at, 0.25, 'sine', 0.05))],
};
/** WINNER banner fanfare (everyone hears it when the banner appears). */
export const CEREMONY_FANFARE: SynthStep[] = [n(392, 0, 0.14, 'square', 0.12), n(523, 0.14, 0.14, 'square', 0.12), n(659, 0.28, 0.14, 'square', 0.12), n(784, 0.42, 0.45, 'triangle', 0.14)];
