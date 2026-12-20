# Kill Effects — "Rakip Yok Etme Efektleri" (Party Royale P4 / P6, reworked in the Kill Effects fix; + Emerald Spirit)

A player's equipped **Kill Effect** (slot id still `elimFx`, item ids unchanged) plays on the **rivals that
player eliminates** — never on the player who owns it. It is a separate system from the 11 **block destruction
effects** (`three/effects/`), which are unchanged: a block can break with Thunder while the victims on it play
the attacker's kill effect.

Before this fix the effect was taken from the *victim's* own look and played when the owner died, so a buyer
mostly saw their purchase on their own defeat. Now the server attributes every elimination.

## Who did it (server, `GameEngine`)

Every server-confirmed elimination carries a `KillEvent { victimId, reason, fx, seed, at?, killerId? }`:

| Elimination | Effect | Why |
| --- | --- | --- |
| Destroyer attack (block destroyed under the victim) | the **destroyer's** kill effect, same one on every victim of that attack | the victim would still have stood with only the shrink applied (`isSupported`) |
| Destroyer hit their own block (self-elimination) | **standard fall for every victim of that attack** | otherwise the one victim without an effect would point at the destroyer |
| Sudden-death shrink / hard limit | standard fall | nobody did it |
| Stepped off an edge during the secret movement | standard fall | nobody did it |
| Final Showdown (2) — duel lost | the **winner's** kill effect on the loser | the winner is public |
| Block Brawl 3+ — final DUEL stage | the duel winner's kill effect | the push / time-out is directly attributable |
| Block Brawl 3+ — ring stage (push, weakest, tie-break, time-out), random draw, forfeit | standard fall | not reliably attributable — never credited to a random player |

The victim's own equipped effect is never used. Clients only play what the server sent: `room.destruction.kills`
(public from `DANGER`, together with the targets) and `brawl.kills`; every client sees the same effect with the
same seed at the same break time (`COLLAPSE` + `COLLAPSE_BREAK_MS`).

## Hidden destroyer

- The public look of every player **no longer contains the `elimFx` slot** (`publicLook`); a player's own kill
  effect is only in their private state (`killFx`).
- Attack kills in public state never contain `killerId`. The kill effect appears at the break — after `REVEAL`,
  together with the destruction itself — so it can't reveal the destroyer earlier than the game already does.
- `room.killFx` (for preloading the lazy chunks) is an unordered, sorted set of the non-default kill effects of
  everyone in the match, only outside the lobby; it is not mapped to players.
- Accepted limitation (chosen by the project owner): a player who knows which effect a friend owns can infer
  that round's destroyer when the effect plays at the break. No data maps an effect to a player.
- `gameOver.kills` (after the match, when the destroyers are public) is the full attribution log
  (`round, victimId, killerId, reason, fx`).

## Where it plays (client)

`PlayerAvatar` (`three/Characters.tsx`, `killEventFor(room, id, brawl)`): at the server break for attacks, at
`REVEAL` for edge falls (classic fall), when the brawl marks the fighter out. Each elimination plays once
(key = match : round : player). The effect never changes timing, results, stats or balance. If the effect's chunk
is not loaded yet or the quality budget is full, the classic fall plays for that victim.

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

## Signature kill effect: Emerald Spirit (Emerald Druid costume)

`elimFx.emerald_spirit` (lazy chunk `defs/signature.ts`, 2.4 s): green spirit light falls onto the victim, a rune
ring opens at their feet and rises while a second one turns at chest height, three vines grow and wrap them, they
are lifted and held under the spell (tint + pulsing glow), then dissolve into rising green spirit light and glowing
cubes; the rings close upward in a last flash. Own layered sound (cast chime, spell hum, rustle, dissolve whoosh).
3 pooled materials (actor + vines + rings), quality-scaled particles, Reduced Motion / Flashing respected.

It comes with the Emerald Druid costume and follows the same attribution as every kill effect (attacker's effect
on the victims; standard fall for edge falls, shrink, self-hits and unattributable brawl eliminations).

**Caster's hands** (`three/handAura.tsx`): the druid's hands flare up as the spell lands. Brawl / Final Showdown
winners are public, so everybody sees the winner's hands flare; for an attack the killer is the secret destroyer, so
only the destroyer's OWN screen flares their hands (from their private state) — nothing new is published. In the
Studio / shop preview your character is the caster.

## Shop / Avatar Studio / Locker preview

The preview shows **your character as the attacker** and a target dummy in another look (red ring): your
character pushes, the kill effect plays on the target, the target respawns and the preview can be replayed.
The Shop, Studio and Locker show the note "Plays on the rivals YOU eliminate — not on you" (TR: "SENİN
elediğin rakiplerde oynar — sende değil"). Chunks are still lazy-loaded.

## Tests

- `apps/client/src/cosmetics/personalfx.test.ts`: every built effect runs start to finish and releases its
  objects; catalog ↔ implementations match; budget; no replay; no material created while playing; reduced modes.
- `packages/shared/src/killfx.test.ts`: helpers, all 81 descriptions rival-centred, brawl attribution rules,
  engine kill events, ceremony timings, ceremony gating.
- `tests/integration/killfx.test.ts` (real sockets): one attack → all victims get the destroyer's effect,
  identical on every client, no `killerId`; self-hit → standard for everyone; edge fall → standard; draw.
- `tests/integration/cosmetics.test.ts` (10 real clients, distinct kill effects): public looks have no kill
  effect, `gameOver.kills` uses the killer's effect and never the victim's own.
- `tests/e2e/lab.spec.ts`: attack / self-hit / edge / stress scenarios and all 80 effects in the real scene;
  `tests/e2e/royale.spec.ts`: shop preview with target + replay, TR/EN labels, kill effects in a bot match.
