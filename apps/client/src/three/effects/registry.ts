import type { DestructionEffectId } from '@bb/shared';
import type { EffectDef } from './types';
import { classic, collapse, energy, meteor } from './defs/impact';
import { frozen, laser, lava, thunder } from './defs/elemental';
import { blackhole, glitch, portal } from './defs/arcane';

/** Every destruction effect, by the id the server picks. Adding one = a def + an entry here + a sound. */
export const EffectRegistry: Record<DestructionEffectId, EffectDef> = {
  classic,
  thunder,
  meteor,
  blackhole,
  frozen,
  laser,
  glitch,
  collapse,
  portal,
  lava,
  energy,
};
