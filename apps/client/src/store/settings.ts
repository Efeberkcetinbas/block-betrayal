import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '../i18n';

interface SettingsState {
  name: string;
  lang: Lang;
  master: number;
  music: number;
  sfx: number;
  ambient: number;
  quality: 'high' | 'low';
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
      tutorialSeen: false,
      set: (patch) => set(patch),
    }),
    { name: 'block-betrayal-settings', version: 1 },
  ),
);
