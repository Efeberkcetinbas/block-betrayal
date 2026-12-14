import * as THREE from 'three';
import type { Loadout } from '@bb/shared';
import type { PersonalEffectManager } from './PersonalEffectManager';
import { ensureFx, fxLoaded, isPersonalFx, PERSONAL_FX } from './registry';

/**
 * Bridge between characters and the mounted PersonalEffectManager (one per scene). In a match it is
 * only called for server-confirmed eliminations; `preview` is the local studio / shop preview.
 */
let previewN = 0;
const tmp = new THREE.Vector3();
export const personalFx = {
  manager: null as PersonalEffectManager | null,
  /** Has a personal effect (false for the classic fall / unknown ids). */
  has(id: string | null | undefined) {
    return isPersonalFx(id);
  },
  /** Downloads the effect chunks needed (players' looks in the room, studio / shop picks). */
  ensure(ids: readonly (string | null | undefined)[]) {
    return ensureFx(ids);
  },
  /** Session totals (survive scene remounts) — for checks and the Lab. */
  totals: { played: 0, classic: 0 },
  play(o: Parameters<PersonalEffectManager['play']>[0]) {
    const ok = this.manager?.play(o) ?? false;
    if (ok) this.totals.played++;
    else this.totals.classic++;
    return ok;
  },
  isRunning(key: string) {
    return this.manager?.isRunning(key) ?? false;
  },
  /** Studio / shop preview: true = playing, 'pending' = loading its chunk, false = classic fall. */
  preview(id: string | null, target: THREE.Object3D, look: Loadout): boolean | 'pending' {
    if (!this.manager || !this.has(id)) return false;
    if (!fxLoaded(id)) {
      void ensureFx([id]);
      return 'pending';
    }
    target.getWorldPosition(tmp);
    return this.manager.play({ key: `preview:${++previewN}`, id, look, color: '#ff7a1a', x: tmp.x, z: tmp.z, rotY: target.rotation.y });
  },
  previewDuration(id: string | null) {
    return (id && PERSONAL_FX[id]?.duration) || 1.4;
  },
};

// Read-only stats hook for automated checks (like window.__bbPerf): counts only, no game data.
if (typeof window !== 'undefined')
  Object.defineProperty(window, '__bbPersonalFx', { get: () => ({ ...(personalFx.manager?.stats ?? { played: 0, skippedBudget: 0, active: 0 }), total: personalFx.totals.played, classic: personalFx.totals.classic }), configurable: true });
