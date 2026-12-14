import type * as THREE from 'three';
import type { Loadout } from '@bb/shared';

/**
 * Personal elimination effects runtime (filled in P4). `preview` plays an effect on a preview avatar
 * (studio / shop); returns false when the item has no personal effect (classic fall is used instead).
 */
export const personalFx = {
  preview(_id: string | null, _target: THREE.Object3D, _look: Loadout): boolean {
    return false;
  },
  previewDuration(_id: string | null): number {
    return 1.4;
  },
};
