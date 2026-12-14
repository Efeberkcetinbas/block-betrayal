# Personal Elimination Effect Engine (Party Royale P4 / P6)

A player's equipped **elimination effect** (`elimFx` slot) plays when that player is eliminated. It is a
separate system from the 11 **block destruction effects** (`three/effects/`), which are unchanged: a block can
break with Thunder while three players on it vanish with three different personal effects.

## When it plays (matches)

Only on **server-confirmed** eliminations, in `PlayerAvatar` (`three/Characters.tsx`):

| Elimination | Moment |
| --- | --- |
| Destroyer attack / sudden-death shrink | at the server break (`COLLAPSE` + `COLLAPSE_BREAK_AT`), from the public `destruction` |
| Stepped off during the secret movement | at `REVEAL` (`reveal.fellDuringMove`) — never during `MOVEMENT` |
| Block Brawl / Final Showdown | when the public brawl state marks the fighter out / the duel is lost |

The local player's own *predicted* fall during the secret movement keeps the classic fall (it is not
server-confirmed yet); the personal effect plays when the reveal confirms it. Each elimination plays once
(key = match : round : player). The effect never changes timing, results or what anyone learns.

## Engine (`three/effects/personal/`)

| File | Role |
| --- | --- |
| `PersonalEffectManager.ts` | own particle pools (additive + alpha), debris, rings; fixed material pool created at construction (no material / shader creation mid-round); concurrent budget per quality (low 4 · medium 6 · high 10 · ultra 12 — beyond it the classic fall is shown); cleanup of everything an effect owns |
| `kit.ts` | easing, bursts, rings, shatter (character pieces in its own colours), poses, prop helpers |
| `props.ts` | lazily built, cached voxel props (UFO, banana, chicken, slot machine, pixel-font signs …) |
| `defs/*.ts` | the effects |
| `runtime.ts` | bridge used by characters and the studio / shop preview |

Each effect: its own timeline (start → transformation → end), motion, particle behaviour, props and a
**procedural sound recipe** (`audio.synth`). Reduced Motion scales spins / launches (≈0.4), Reduced Flashing
scales bright additive particles and flashes (≈0.35). The effect draws a copy of the player's character
(same look) that it can stretch, tint, spin or shatter; the real avatar is hidden while it plays.

## Built: all 80 (P4 + P6)


| Chunk | Effects |
| --- | --- |
| `batch1` (12) | fire_soul, ice_shatter, tornado, black_hole, alien_abduction, supernova, banana_slip, chicken_escape, rubber_duck, pixel_death, glitch_delete, error_404 |
| `batch2` (12) | butterfly_escape, ghost_soul, flower_bloom, golden_statue, jackpot, money_shower, comic_boom, bubble_prison, confetti_party, time_rewind, gravity_reverse, origami_fold |
| `batch3` (28) | thunder_body, lava_melt, water_splash, sandstorm, poison_cloud, crystal_break, earthquake, galaxy_dust, meteor_ride, star_explosion, wormhole, moon_gravity, solar_flare, cosmic_portal, toilet_flush, popcorn_explosion, rocket_launch, pizza_slice, balloon_pop, clown_box, ragdoll_spin, matrix_dissolve, blue_screen, hologram_fade, system_shutdown, digital_virus, data_corruption, bit_explosion |
| `batch4` (28) | dark_portal, magic_dust, phoenix_flame, dragon_spirit, shadow_clone, rainbow_burst, fairy_wings, diamond_rain, royal_crown, golden_wings, treasure_chest, ruby_shatter, platinum_burst, royal_ascension, spring_launch, paper_plane, squeaky_toy, ink_splash, toy_blocks, paint_explosion, cardboard_cutout, mirror_break, shadow_hands, invisible_fade, puppet_strings, dimension_rift, smoke_clone, chess_pieces |

Collections (10 each): Elemental, Cosmic, Funny, Digital, Magic, Luxury, Cartoon, Mystery — plus the free
`classic_fall`. Every effect has its own `create` timeline and its own sound recipe; the unit test checks that
all 80 `create` sources and all 80 recorded `audio.synth` step lists are distinct (no recolours).

**Lazy loading:** effects live in four chunks (`defs/batch1..4.ts`) loaded with dynamic `import()` by
`registry.ensureFx(ids)`. Nothing is loaded at start: the scene preloads only the chunks of the looks in the
room (and the studio / shop the one being previewed). If a chunk is not loaded yet when an elimination
happens, the classic fall plays for that one and the chunk loads for the next time.

Visual check: every effect was screenshotted in the studio preview at 0.4 s / 1.1 s / 1.9 s (software
rendering, contact sheets) and looked at; this is not a real-GPU performance measurement.

The catalog's `ready` flag (`BUILT`) still gates selling, equipping and server validation: an effect that is
not built would not be sold, not equippable and rejected by the server (covered by tests that toggle `ready`).

## Tests

`apps/client/src/cosmetics/personalfx.test.ts`: every built effect runs start to finish and releases its
objects; catalog ↔ implementations match; budget; no replay; no material created while playing; reduced
modes. `tests/e2e/royale.spec.ts`: effects play on real eliminations in a bot match (production build).
