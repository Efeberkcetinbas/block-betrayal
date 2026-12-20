# Polish update — effects, audio, animation, presentation

Everything in this document is **presentation only**. No rule, timing, balance value or outcome changed:
the same 3000 simulated matches produce byte-identical results before and after the update
(`tools/simulate.ts`, compared against `docs/BALANCE-REPORT.md`), and a unit test plays the same match
with two different effect sequences and checks that rounds, eliminations and the winner are identical.

## Destruction Effect Engine

```
server (GameEngine.endMovement)            client (three/effects/)
  pickEffect(recent, fxRng) ──REVEAL──▶  DestructionEffects.tsx   (bridge: room state → manager)
  { id, seed } in public state            DestructionEffectManager (one destruction per round)
                                            ├─ EffectRegistry  (11 EffectDefs, defs/*.ts)
                                            ├─ ParticlePool ×2 (additive + alpha, 1 draw call each)
                                            ├─ DebrisSystem    (instanced fragments: solid/glow/glass)
                                            ├─ ShockwaveRenderer (pooled rings)
                                            ├─ LightningGenerator (procedural branching fat lines)
                                            ├─ LightPool       (fixed number of flash lights)
                                            ├─ CameraEffectController (shake / punch / cinematic focus)
                                            └─ audio.effect(id, stage)  (AudioManager destruction bus)
                                          config.ts: EFFECT_TIMING, EFFECT_BUDGET (quality), seeded RNG
```

* **Server choice.** At the freeze the server picks `{ id, seed }` with a rotation (an effect is not
  repeated while it is among the last 5 used this match). It uses its *own* small generator so the game
  RNG stream (roles, bots, spawns) is untouched. The effect is published from `REVEAL` on — every client,
  spectators included, receives the same id and seed. Targets still arrive only at `DANGER`.
* **One clock for everyone.** `t = 0` is the server's logical break (`COLLAPSE` start + 320 ms). The
  manager hides the intact target blocks at exactly `t = 0` for every effect — effects can never move the
  break. Unsupported players fall at the same moment (`Characters.tsx` uses the same constant).
* **Phases per effect.** Anticipation (`t < 0`, effect-specific lead 0.7–1.1 s) → impact (`t = 0`, shared
  impact flash, camera shake) → debris → aftermath → cleanup (`t > 3.2 s`: every owned object removed,
  every per-effect material disposed; pools are reused, not recreated).
* **Readability.** During the whole anticipation every target block blinks red and has a red outline
  drawn on top of everything (shrink blocks: orange). Effects may tint a block (frost, molten glow) but
  never hide it before the break.
* **Multiple blocks.** One coordinated effect per round: one storm cloud with a bolt forking to every
  target, at most three meteors, one vortex covering the shape, per-block particle density divided by
  √n. Sudden-death shrink rings (up to ~28 blocks) use a cheap shared collapse.
* **Late / duplicate events.** `begin()` is idempotent per `matchId:round`; a client that joins mid-round
  starts in the debris phase; a finished round is never replayed.
* **No gameplay influence.** Fragments, vortices and portals have no physics on players or blocks.

### Effects

| id | Anticipation | Impact / debris | Sound layers |
| --- | --- | --- | --- |
| `classic` | cracks spread, block trembles | mixed-size fragments, fireball, dust cloud, shockwave | rumble swell → crackles → boom + crack → debris rattle (reverb) |
| `thunder` | dark storm gathers in the sky, inner flickers | procedural branching bolt (re-generated every 45 ms) forks to every target, blue/white sparks, crawling arcs, local flash | rising wind + crackle → electric buzz → sharp crack + long rumble → zaps |
| `meteor` | rocks fall in with fire + smoke trails, landing exactly at the break | big double shockwave, rock + molten fragments | whoosh + doppler → hiss → deep thud + crunch → falling rocks |
| `blackhole` | purple/black vortex opens beneath, particles spiral in | fragments sucked into the centre, imploding ring, vortex closes | sub drone (beating) + reverse sweep → implosion → low wobble |
| `frozen` | frost creeps over the block, ice crystals grow | glass shards, ice sparkle, cold mist | crystal pings + hiss → cracking → glass shatter → tinkles |
| `laser` | energy orb charges in the sky | vertical beam melts the block → glowing fragments | charge whine → beam hum → zap burst → sizzle |
| `glitch` | RGB-split ghosts, stepped jitter, pixel noise | block dissolves into voxels that blink out, pixel burst | random blips → stutter → digital tear → descending blips |
| `collapse` | cracks appear in steps, dust trickles | four big slabs sink, rubble, heavy dust | creaks → cracks → long rock break → rubble |
| `portal` | light ring + vortex open under the block | block dragged into the portal, ring flash, portal snaps shut | shimmer chord + swirl → whoomp → closing pop |
| `lava` | glowing cracks, embers, molten top | fire column, molten + charred fragments, smoke | bubbling → rumble → eruption roar + crackle → fire crackle |
| `energy` | particles converge, spinning ring | expanding energy rings, bright streak sparks | power-up → pulses → energy boom → shimmer |

## Audio engine (`audio/AudioManager.ts`)

* **Buses:** master → soft limiter (DynamicsCompressor) → output, with sub-mixes *music, ambience, UI,
  character, destruction, announcer* — each has its own volume in Settings.
* **Voice limiting:** at most 48 simultaneous voices; low-priority voices (steps, hover) are dropped first,
  impacts and announcements (priority 3) always play. Music ducks under impacts and big cues.
* **Reverb:** a generated decaying-noise impulse gives destruction tails a short room echo.
* **Dynamic music:** procedural sequencer on the audio clock (look-ahead scheduling) with states
  `menu, lobby, matchStart, round, finalCountdown, reveal, finalTwo, suddenDeath, victory, defeat`;
  every change crossfades (0.8 s, 0.25 s into/out of the reveal tension gap) and some states start with a
  stinger. Heartbeat in DANGER and the last three seconds.
* **Autoplay:** the AudioContext is created/resumed only after the first pointer/keyboard gesture.
* **Licensing:** there are **no audio files**. Every sound and note is synthesized at runtime — nothing
  to license. Same for all visuals (procedural textures, geometry, particles). Fonts: system UI stack.
* **No information leaks:** no positional audio; role/target feedback (`target`, `targetMove`) only plays
  on the destroyer's own client; the role cue is identical for everyone.

## Characters (`three/Characters.tsx`)

5 draw calls per character (torso merged with baked vertex colours + 4 limbs; previously 9).
Procedural, purely visual: idle breathing, walk/run/sprint gaits tied to the real speed, separate
acceleration/deceleration smoothing (snappy start, soft stop), spring-damped turning, forward lean with
speed and acceleration, banking into turns, sprint dust (local player only), freeze pose held mid-step,
reveal materialization (pop + light column + ring), panic in DANGER (arms up, wobble), tumbling fall that
shrinks into the void, victory jump/wave + confetti, blob contact shadow when real shadows are off.
Nothing changes speed, position or the hitbox.

## Camera (`three/GameScene.tsx`, `effects/CameraEffectController.ts`)

Arena intro during the 3-2-1 countdown (wide, turned, settles into the play view), gentle push-in during
REVEAL/DANGER, controlled impact shake + zoom punch, framing leans toward several simultaneous fallers,
winner focus at the end. No automatic rotation while players move. **Camera effects** and **Reduced
Motion** (also honours the OS `prefers-reduced-motion`) disable shakes, punches and cinematic moves.

## HUD & moments

* Prioritized **announcer** (`ui/Announcer.tsx`): ROUND n / GO, BLOCK(S) DESTROYED + effect name,
  ELIMINATED, FINAL TWO, WINNER/DRAW and highlight moments — one banner at a time, higher priority wins.
* **Gameplay moments** (`packages/shared/src/presentation.ts`): close call, last-second escape,
  double/triple/multi elimination, no casualties, final two, last one standing. Computed on the server
  from the authoritative outcome and a short server-side movement trail (last 2 s, never serialized);
  published only at `ROUND_RESULT`; at most 2 per round; never mention the destroyer. Close calls are
  counted in the match-end stats.
* Timer colours per phase (icy at FREEZE, red in DANGER, per-second pulse in the last 3 s), stamina
  "NO STAMINA" notice + critical pulse, final-two vignette and list highlight, contextual control hints
  for the first rounds (dismissable, setting), animated WINNER/DRAW hero on the match-end screen.

## Quality levels (`effects/config.ts`, `store/settings.ts`)

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Particle density | 0.35 | 0.65 | 1 | 1.5 |
| Particle pool (additive) | 700 | 1600 | 3000 | 4500 |
| Debris pool (solid) | 90 | 160 | 260 | 360 |
| Flash lights | 0 | 1 | 2 | 3 |
| Lightning branches | 1 | 2 | 3 | 4 |
| Shadows | off | off | on | on (2048) |

Effect durations and the break moment are identical at every level. **Reduced Flashing** dims flashes,
lightning, laser and glitch ghosts and turns the danger blink into a smooth pulse.

## Polish Lab (development only)

```bash
npm run dev            # then open http://localhost:5173/block-betrayal/?lab
```

Pick an effect and a block layout (single, double, square, cross, diagonal, sudden-death ring) and press
**Play** (or **Replay** with a fixed seed, **loop**). Also: reveal sequence, final two, victory, draw,
camera shake / zoom punch, character animation preview (idle/walk/run/sprint/fall), every sound and
every music state, world and player count, quality level, Reduced Motion/Flashing, and live stats (FPS,
frame time + p95, draw calls, triangles, particles, debris, geometries, textures, shader programs, heap,
dropped voices). **Cleanup check** plays an effect and verifies that nothing is left afterwards.

**Party Royale tools** (same panel): +1,000 / +10,000 BC, +500 XP, set level, unlock all cosmetics, reset inventory,
reset the whole demo save (local save only); dummy cosmetics (default / random, reroll; "You" wears your saved
look, so the game scene doubles as a character + motion-style preview with the animation buttons); **Kill Effects**:
any of the 80 on 1–9 victims with "You" as the attacker, scenarios *attack* (one attack, the attacker's effect on
every victim), *self-hit* (standard fall for all), *edge fall* (standard) and *stress* (different effects at once,
not a real-game case); **test all 80** one after another (3 victims each) with a per-effect report (played,
classic fallback, max particles, errors; also `window.__bbLabFxCycle`); Final Showdown kill (winner's effect on the
loser), Block Brawl ×4 with cosmetics and a local brawl ×3 (DUEL-stage loser → winner's effect, ring stage →
standard); **Victory Ceremony**: any victory as the full ceremony → results, **all 12** one after another with a
timing report (`window.__bbLabCeremonies`: results never before the end, banner seen, errors), local Skip, draw (no
ceremony), emotes, and a 390×844 phone frame for the mobile victory camera; live kill-effect stats next to FPS /
draw calls.

The Lab drives a *local fake room* through the real game scene; it has no transport and cannot send any
command to a server. It is compiled into dev builds and into the automated test build
(`VITE_POLISH_LAB=1`); the GitHub Pages workflow fails if any Lab code is found in the production bundle
(`scripts/check-no-lab.mjs`).
