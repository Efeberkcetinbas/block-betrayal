import type { SynthStep } from '../audio/AudioManager';

/** Short procedural sound for each of the 12 victory animations (played once when the clip starts). */
const n = (tone: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 0.16, slide?: number): SynthStep => ({ tone, at, dur, type, vol, ...(slide ? { slide } : {}) });
export const VICTORY_SOUNDS: Record<string, SynthStep[]> = {
  'victory.cheer': [n(523, 0, 0.12), n(659, 0.12, 0.12), n(784, 0.24, 0.3, 'square', 0.12)],
  'victory.victory_dance': [n(392, 0, 0.1, 'square'), n(523, 0.15, 0.1, 'square'), n(392, 0.3, 0.1, 'square'), n(659, 0.45, 0.25, 'square')],
  'victory.golden_crown': [n(880, 0, 0.5, 'sine', 0.14, 1320), n(1320, 0.25, 0.6, 'sine', 0.1), { noise: 6000, at: 0.05, dur: 0.6, vol: 0.05 }],
  'victory.champion_pose': [n(196, 0, 0.18, 'sawtooth', 0.12), n(262, 0.18, 0.18, 'sawtooth', 0.12), n(392, 0.36, 0.5, 'sawtooth', 0.12)],
  'victory.confetti': [{ noise: 3000, at: 0, dur: 0.2, vol: 0.12 }, n(1046, 0.05, 0.15), n(1318, 0.15, 0.15), n(1568, 0.25, 0.3)],
  'victory.robot_dance': [n(220, 0, 0.08, 'square'), n(330, 0.12, 0.08, 'square'), n(220, 0.24, 0.08, 'square'), n(440, 0.36, 0.2, 'square', 0.12, 880)],
  'victory.bow': [n(440, 0, 0.4, 'sine', 0.14, 330), n(330, 0.45, 0.5, 'sine', 0.1)],
  'victory.floating_throne': [n(262, 0, 1.0, 'sine', 0.1), n(330, 0.1, 1.0, 'sine', 0.08), n(392, 0.2, 1.0, 'sine', 0.08), n(523, 0.4, 0.9, 'triangle', 0.08)],
  'victory.fireworks': [n(300, 0, 0.5, 'sine', 0.1, 1200), { noise: 1800, at: 0.5, dur: 0.4, vol: 0.18 }, n(200, 0.9, 0.4, 'sine', 0.1, 1100), { noise: 2400, at: 1.3, dur: 0.4, vol: 0.16 }],
  'victory.backflip': [n(330, 0, 0.3, 'triangle', 0.16, 990), n(660, 0.4, 0.12, 'square', 0.1)],
  'victory.royal_salute': [n(392, 0, 0.15, 'sawtooth', 0.11), n(392, 0.17, 0.15, 'sawtooth', 0.11), n(523, 0.34, 0.5, 'sawtooth', 0.12)],
  'victory.level_twenty': [n(523, 0, 0.12), n(659, 0.1, 0.12), n(784, 0.2, 0.12), n(1046, 0.3, 0.12), n(1318, 0.4, 0.5, 'sine', 0.12)],
};
/** WINNER banner fanfare (everyone hears it when the banner appears). */
export const CEREMONY_FANFARE: SynthStep[] = [n(392, 0, 0.14, 'square', 0.12), n(523, 0.14, 0.14, 'square', 0.12), n(659, 0.28, 0.14, 'square', 0.12), n(784, 0.42, 0.45, 'triangle', 0.14)];
