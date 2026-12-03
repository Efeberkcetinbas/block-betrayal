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
  quality: Quality;
  /** null = follow the quality preset. */
  shadows: boolean | null;
  particles: boolean;
  /** Camera shake, sprint zoom and cinematic reveal moves. */
  cameraFx: boolean;
  showFps: boolean;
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
      quality: lowEnd() ? 'low' : 'high',
      shadows: null,
      particles: true,
      cameraFx: true,
      showFps: false,
      tutorialSeen: false,
      set: (patch) => set(patch),
    }),
    { name: 'block-betrayal-settings', version: 2, migrate: (old) => ({ ...(old as object), shadows: null, particles: true, cameraFx: true, showFps: false }) as never },
  ),
);
