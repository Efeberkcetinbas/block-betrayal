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

## Built so far

P4: 24 effects (3 per collection): fire_soul, ice_shatter, tornado · black_hole, alien_abduction, supernova ·
banana_slip, chicken_escape, rubber_duck · pixel_death, glitch_delete, error_404 · butterfly_escape,
ghost_soul, flower_bloom · golden_statue, jackpot, money_shower · comic_boom, bubble_prison, confetti_party ·
time_rewind, gravity_reverse, origami_fold.

Unbuilt effects stay `ready: false`: not sold, not equippable, rejected by the server, shown in the studio
only as "+N coming soon".

## Tests

`apps/client/src/cosmetics/personalfx.test.ts`: every built effect runs start to finish and releases its
objects; catalog ↔ implementations match; budget; no replay; no material created while playing; reduced
modes. `tests/e2e/royale.spec.ts`: effects play on real eliminations in a bot match (production build).
