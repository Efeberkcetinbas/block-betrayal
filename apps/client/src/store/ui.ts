import { create } from 'zustand';
import type { Loadout, Slot } from '@bb/shared';

/** Out-of-room screens (main menu sections). In a room the lobby / game UI is shown instead. */
export type Screen = 'home' | 'modes' | 'studio' | 'shop' | 'locker' | 'missions' | 'achievements' | 'profile';

/** What the 3D preview (studio / shop / locker) shows. */
export type PreviewAnim = 'idle' | 'walk' | 'run' | 'sprint' | 'push' | 'elim' | 'victory' | 'emote' | 'trail';

interface UiState {
  screen: Screen;
  go(screen: Screen): void;
  /** Look shown on the preview pedestal (a draft while trying things on). */
  preview: Loadout | null;
  setPreview(l: Loadout | null): void;
  anim: PreviewAnim;
  /** Bumped every time an animation / effect preview is (re)started. */
  animNonce: number;
  play(anim: PreviewAnim): void;
  /** Pedestal rotation (radians), driven by drag / buttons. */
  rot: number;
  rotate(by: number): void;
  /** Preview zoom (studio / shop / locker), 0.75 … 1.9; reset when the screen changes. */
  zoom: number;
  zoomBy(f: number): void;
  slot: Slot;
  setSlot(s: Slot): void;
}

export const useUi = create<UiState>((set) => ({
  screen: 'home',
  go: (screen) => set({ screen, anim: 'idle', zoom: 1 }),
  preview: null,
  setPreview: (preview) => set({ preview }),
  anim: 'idle',
  animNonce: 0,
  play: (anim) => set((s) => ({ anim, animNonce: s.animNonce + 1 })),
  rot: -0.35,
  rotate: (by) => set((s) => ({ rot: s.rot + by })),
  zoom: 1,
  zoomBy: (f) => set((s) => ({ zoom: Math.max(0.75, Math.min(1.9, s.zoom * f)) })),
  slot: 'costume',
  setSlot: (slot) => set({ slot }),
}));
