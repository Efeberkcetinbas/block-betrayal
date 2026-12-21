import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '../i18n';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Concrete render parameters for a quality preset (+ user overrides). */
export function graphics(s: { quality: Quality; shadows: boolean | null; particles: boolean }) {
  const preset = {
    low: { dpr: 1, antialias: false, shadows: false, shadowMap: 512, particleScale: 0.35 },
    medium: { dpr: 1.25, antialias: true, shadows: false, shadowMap: 1024, particleScale: 0.65 },
    high: { dpr: 1.75, antialias: true, shadows: true, shadowMap: 1024, particleScale: 1 },
    ultra: { dpr: 2, antialias: true, shadows: true, shadowMap: 2048, particleScale: 1.5 },
  }[s.quality] ?? { dpr: 1.5, antialias: true, shadows: true, shadowMap: 1024, particleScale: 1 };
  return { ...preset, shadows: s.shadows ?? preset.shadows, particleScale: s.particles ? preset.particleScale : 0 };
}

interface SettingsState {
  name: string;
  lang: Lang;
  master: number;
  music: number;
  sfx: number;
  ambient: number;
  /** Sub-mixes (multiplied with master; sfx is the destruction bus). */
  ui: number;
  character: number;
  announcer: number;
  quality: Quality;
  /** null = follow the quality preset. */
  shadows: boolean | null;
  particles: boolean;
  /** Camera shake, sprint zoom and cinematic reveal moves. */
  cameraFx: boolean;
  showFps: boolean;
  /** No shake, no zoom punches, no cinematic camera moves, calmer animations. */
  reducedMotion: boolean;
  /** Dimmer flashes (lightning, laser, explosions), no fast blinking. */
  reducedFlashing: boolean;
  /** Short contextual control hints for new players. */
  hints: boolean;
  /** Mobile joystick sensitivity (0.6 – 1.6; higher = full speed with a smaller thumb movement). */
  joySensitivity: number;
  /** World-themed movement trails. */
  trails: boolean;
  /** P14.13: lower the render resolution automatically when the frame rate drops (never affects rules). */
  autoResolution: boolean;
  tutorialSeen: boolean;
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

const defaultLang = (): Lang =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';

const lowEnd = () =>
  typeof navigator !== 'undefined' && (/Mobi|Android/i.test(navigator.userAgent) || (navigator.hardwareConcurrency ?? 8) <= 4);

/** Persisted in localStorage (nickname, language, volumes, tutorial flag). */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      name: '',
      lang: defaultLang(),
      master: 0.8,
      music: 0.5,
      sfx: 0.8,
      ambient: 0.5,
      ui: 0.8,
      character: 0.8,
      announcer: 0.9,
      quality: lowEnd() ? 'low' : 'high',
      shadows: null,
      particles: true,
      cameraFx: true,
      showFps: false,
      reducedMotion: typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      reducedFlashing: false,
      hints: true,
      joySensitivity: 1,
      trails: true,
      autoResolution: true,
      tutorialSeen: false,
      set: (patch) => set(patch),
    }),
    {
      name: 'block-betrayal-settings',
      version: 5,
      migrate: (old, version) =>
        ({
          shadows: null,
          particles: true,
          cameraFx: true,
          showFps: false,
          ...(version >= 2 ? (old as object) : { ...(old as object), shadows: null }),
          ui: 0.8,
          character: 0.8,
          announcer: 0.9,
          reducedMotion: false,
          reducedFlashing: false,
          hints: true,
          joySensitivity: 1,
          trails: true,
          autoResolution: true,
          ...(version >= 3 ? (old as object) : {}),
        }) as never,
    },
  ),
);
