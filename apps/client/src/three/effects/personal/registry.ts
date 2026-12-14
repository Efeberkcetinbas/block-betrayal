import type { PersonalFxDef } from './PersonalEffectManager';
import { BATCH1 } from './defs/batch1';
import { BATCH2 } from './defs/batch2';

/** Every built personal elimination effect by item id (`elimFx.<key>`). */
export const PERSONAL_FX: Record<string, PersonalFxDef> = Object.fromEntries([...BATCH1, ...BATCH2].map((d) => [d.id, d]));
export const PERSONAL_FX_IDS = Object.keys(PERSONAL_FX);
