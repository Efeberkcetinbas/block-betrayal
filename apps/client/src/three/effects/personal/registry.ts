import { reportError } from '../../../diag';
import type { PersonalFxDef } from './PersonalEffectManager';
import { KILL_SOUND_TRIM_DB } from './soundTrim';
import { withGain } from './kit';

/** Applies the measured loudness trim to an effect's sound (P14.8); everything else is the effect itself. */
function levelled(d: PersonalFxDef): PersonalFxDef {
  const db = KILL_SOUND_TRIM_DB[d.id.slice(7)] ?? 0;
  if (!db) return d;
  const g = Math.pow(10, db / 20);
  const sound = d.sound;
  return { ...d, sound: (ctx) => withGain(g, () => sound(ctx)) };
}

/**
 * Personal effect registry with LAZY loading: the effect code lives in 5 chunks that are downloaded only
 * when needed (effects equipped by players in the room, or picked in the studio / shop) — never all 80
 * at game start (4 collection chunks with the 80 effects + 1 chunk of costume signature effects). `PERSONAL_FX` fills as chunks arrive.
 */
type Chunk = 'batch1' | 'batch2' | 'batch3' | 'batch4' | 'signature';
const CHUNK_OF: Record<string, Chunk> = {
  fire_soul: 'batch1',
  ice_shatter: 'batch1',
  tornado: 'batch1',
  black_hole: 'batch1',
  alien_abduction: 'batch1',
  supernova: 'batch1',
  banana_slip: 'batch1',
  chicken_escape: 'batch1',
  rubber_duck: 'batch1',
  pixel_death: 'batch1',
  glitch_delete: 'batch1',
  error_404: 'batch1',
  butterfly_escape: 'batch2',
  ghost_soul: 'batch2',
  flower_bloom: 'batch2',
  golden_statue: 'batch2',
  jackpot: 'batch2',
  money_shower: 'batch2',
  comic_boom: 'batch2',
  bubble_prison: 'batch2',
  confetti_party: 'batch2',
  time_rewind: 'batch2',
  gravity_reverse: 'batch2',
  origami_fold: 'batch2',
  thunder_body: 'batch3',
  lava_melt: 'batch3',
  water_splash: 'batch3',
  sandstorm: 'batch3',
  poison_cloud: 'batch3',
  crystal_break: 'batch3',
  earthquake: 'batch3',
  galaxy_dust: 'batch3',
  meteor_ride: 'batch3',
  star_explosion: 'batch3',
  wormhole: 'batch3',
  moon_gravity: 'batch3',
  solar_flare: 'batch3',
  cosmic_portal: 'batch3',
  toilet_flush: 'batch3',
  popcorn_explosion: 'batch3',
  rocket_launch: 'batch3',
  pizza_slice: 'batch3',
  balloon_pop: 'batch3',
  clown_box: 'batch3',
  ragdoll_spin: 'batch3',
  matrix_dissolve: 'batch3',
  blue_screen: 'batch3',
  hologram_fade: 'batch3',
  system_shutdown: 'batch3',
  digital_virus: 'batch3',
  data_corruption: 'batch3',
  bit_explosion: 'batch3',
  dark_portal: 'batch4',
  magic_dust: 'batch4',
  phoenix_flame: 'batch4',
  dragon_spirit: 'batch4',
  shadow_clone: 'batch4',
  rainbow_burst: 'batch4',
  fairy_wings: 'batch4',
  diamond_rain: 'batch4',
  royal_crown: 'batch4',
  golden_wings: 'batch4',
  treasure_chest: 'batch4',
  ruby_shatter: 'batch4',
  platinum_burst: 'batch4',
  royal_ascension: 'batch4',
  spring_launch: 'batch4',
  paper_plane: 'batch4',
  squeaky_toy: 'batch4',
  ink_splash: 'batch4',
  toy_blocks: 'batch4',
  paint_explosion: 'batch4',
  cardboard_cutout: 'batch4',
  mirror_break: 'batch4',
  shadow_hands: 'batch4',
  invisible_fade: 'batch4',
  puppet_strings: 'batch4',
  dimension_rift: 'batch4',
  smoke_clone: 'batch4',
  chess_pieces: 'batch4',
  // Signature kill effects of character costumes (Emerald Druid).
  emerald_spirit: 'signature',
};
const LOADERS: Record<Chunk, () => Promise<PersonalFxDef[]>> = {
  batch1: () => import('./defs/batch1').then((m) => m.BATCH1),
  batch2: () => import('./defs/batch2').then((m) => m.BATCH2),
  batch3: () => import('./defs/batch3').then((m) => m.BATCH3),
  batch4: () => import('./defs/batch4').then((m) => m.BATCH4),
  signature: () => import('./defs/signature').then((m) => m.SIGNATURE),
};

export const PERSONAL_FX: Record<string, PersonalFxDef> = {};
/** Every implemented personal effect id (`elimFx.<key>`), known without loading any effect code. */
export const PERSONAL_FX_IDS = Object.keys(CHUNK_OF).map((k) => `elimFx.${k}`);
const pending = new Map<Chunk, Promise<void>>();

export const isPersonalFx = (id: string | null | undefined) => !!id && id.startsWith('elimFx.') && id.slice(7) in CHUNK_OF;
export const fxLoaded = (id: string | null | undefined) => !!id && !!PERSONAL_FX[id];

/** Chunks that failed to load are retried at most every RETRY_MS (not every frame). */
const failedAt = new Map<Chunk, number>();
const RETRY_MS = 15_000;

/**
 * Loads the chunks holding these effects (no-op for loaded / unknown ids). Never rejects: a chunk that can't be
 * loaded (offline, blocked) is recorded once and retried later; meanwhile the standard fall plays (P14.14).
 */
export function ensureFx(ids: readonly (string | null | undefined)[]): Promise<void> {
  const chunks = new Set<Chunk>();
  for (const id of ids) if (isPersonalFx(id) && !fxLoaded(id)) chunks.add(CHUNK_OF[id!.slice(7)]);
  const now = Date.now();
  return Promise.all(
    [...chunks].map((c) => {
      let p = pending.get(c);
      if (!p) {
        if (now - (failedAt.get(c) ?? -Infinity) < RETRY_MS) return Promise.resolve();
        p = LOADERS[c]()
          .then((defs) => {
            for (const d of defs) PERSONAL_FX[d.id] = levelled(d);
            failedAt.delete(c);
          })
          .catch((e) => {
            pending.delete(c);
            failedAt.set(c, Date.now());
            reportError(`kill effect chunk "${c}" failed to load (standard fall used)`, e, { once: true, level: 'warn' });
          });
        pending.set(c, p);
      }
      return p;
    }),
  ).then(() => undefined);
}
