# Update 2 — Final Showdown trigger & Flexible Attack System (2026-12-08)

Only these two changes; everything else (multiplayer, effects, sounds, mobile controls, balance values) is unchanged.

## Final Showdown: reachability instead of "one block left"

**New condition (server, `GameEngine.showdownReady`)** — all three together:
1. exactly two players alive;
2. both stand on the **same** block (`supportingCell` = the standing block that supports the position);
3. no other standing block is **reachable on foot** from it (`reachableArea(...).length === 1`).

Other blocks elsewhere on the map do not matter. Reachability uses the **8 surrounding blocks**: the foot radius lets a
player cross a shared corner between two diagonal blocks without falling (verified with `stepMovement`: walking from
(2,2) to (3,3) on a board where only those two stand succeeds at 45° and even at 1 : 0.7). A 4-neighbour check would
have started duels on blocks the players can actually walk off.

**When it is checked:** at every round transition (after the destruction / round result and at round start) BEFORE the
destroyer pick, the attack draw and the hard-limit draw; and when the secret movement ends, BEFORE the pending attack
and shrink are applied (e.g. three players on an isolated block, one walks off → no attack, straight to the duel; the
walker is eliminated, the duel block is not destroyed). The showdown starts **at most once per match**. The duel itself
(30 s, SPACE / PUSH, windows, cap, tie rules) is unchanged and is fought on the players' block; it does not use movement,
so Edge Falling OFF does not stop the push-off. The camera frames only the duel block while other blocks may remain.

Scenarios 1–5 from the request are unit tests (`showdown.test.ts`: last block, isolated block among others,
orthogonal *and* diagonal neighbour → normal round, two different islands → normal, three on one island → normal),
plus the movement-end case, Edge Falling OFF, once-per-match, and a 3-client network test (`flexible.test.ts`).

## Flexible Attack System

**Real root cause (source):** `resolveAttack` in `packages/shared/src/attacks.ts` rejected every placement in which a
single footprint cell was off the board or destroyed (`OUT_OF_BOUNDS` / `NOT_STANDING`) — this exactness was introduced
in the previous update's P0 fix. On top of that `placementsContaining` / `pickPlacement` only listed such full
placements (so an isolated block had **zero** options → "no valid area"), the target payload was only
`{round, anchor, rotation}` (the server could not receive a deliberately smaller set), and `placeableType` replaced the
drawn type when no full placement existed.

**New rule** (one shared function for client preview, client click, Lab, bots and server):
`resolveAttack(type, anchor, rotation, board, cells?)` accepts 1 ≤ cells ≤ `attackSize(type)` — single 1, double 1–2,
triple/diagonal 1–3, square 1–4, cross 1–5 — distinct, on the board, standing, and **inside the shape footprint** at
(anchor, rotation). Blocks far apart that the shape cannot cover are refused (`OUTSIDE_SHAPE`); duplicates
(`DUPLICATE`), too many (`TOO_MANY`), empty, off-board and destroyed blocks are refused. The anchor may overhang the board
by one, so edge and corner blocks are reachable with every shape. Unused capacity is not carried over. Without `cells`
(bots, auto-target, old clients) the target is the standing part of the shape. The auto-target (destroyer chose
nothing) uses the placement with the most standing blocks, as strong as before.

**Controls:** the pointed block is always part of the target; R cycles the options (unchanged). **Z / X** (also `−` / `+`)
use one block fewer / more — Q/E already rotate the camera, so they were kept. Mobile: − / + buttons with `n/k` next to
the ↻ button. The destroyer panel shows `ATTACK CAPACITY: k · SELECTED BLOCKS: n/k`. For the chosen count the preview
offers the largest achievable set (near holes as many blocks as fit; on an isolated block that block). Valid blocks are
drawn in red; the client sends exactly the previewed cells, the server stores exactly those, and exactly those are
destroyed (network test: the third block of a triple stays). Effects already run on `destruction.targets`, so a 1-block
triple shows its lightning / meteor / laser only on that block (the Lab test runs all 11 effects on single targets).

Tests: `targeting.test.ts` (17 — examples 1–5, every count of square/cross, all refusal reasons, and client pick ==
server set over random boards × all shapes × every count), `flexbots.test.ts` (bots hit an isolated player with
double/triple/square/cross), `flexible.test.ts` (3 network tests: triple with 1 and 2 chosen blocks seen identically by
all clients, isolated double + every refusal, shape overhanging the edge), e2e: Lab Z/X capacity with server == preview,
two-phone − button, desktop Z/X.

## Bot simulation (3000 matches each, previous release 2edbea0 vs this update, same fixed simulator)

| Config | Avg match | Avg rounds | Elims / round | Rounds w/o elim | Draws | Final Showdown | Showdown draws |
| --- | --- | --- | --- | --- | --- | --- | --- |
| classic 2 | 1:19 → 1:09 | 6.5 → 5.6 | 0.16 → 0.18 | 84.6% → 82.1% | 3.6% → 0.8% | 0.4% → 1.2% | 0.0% → 0.0% |
| classic 3 | 1:44 → 1:43 | 8.5 → 8.3 | 0.24 → 0.24 | 78.5% → 77.5% | 5.2% → 0.8% | 0.8% → 2.0% | 0.0% → 0.4% |
| classic 4 | 2:13 → 2:16 | 10.1 → 10.2 | 0.30 → 0.29 | 74.2% → 74.6% | 6.8% → 4.0% | 1.6% → 5.6% | 0.0% → 0.4% |
| classic 6 | 3:09 → 3:07 | 13.9 → 13.6 | 0.37 → 0.36 | 71.5% → 71.2% | 10.0% → 2.8% | 2.4% → 6.8% | 0.0% → 0.4% |
| classic 8 | 3:54 → 3:54 | 16.3 → 16.1 | 0.44 → 0.43 | 68.3% → 68.0% | 13.2% → 5.2% | 0.8% → 9.2% | 0.0% → 0.8% |
| classic 10 | 4:38 → 4:37 | 18.7 → 18.5 | 0.49 → 0.49 | 67.9% → 66.3% | 10.8% → 7.6% | 0.4% → 4.4% | 0.0% → 0.0% |
| mixed 2 | 0:48 → 0:51 | 3.9 → 4.1 | 0.26 → 0.25 | 74.3% → 75.6% | 2.0% → 1.2% | 0.4% → 0.4% | 0.0% → 0.0% |
| mixed 3 | 1:05 → 1:02 | 5.3 → 4.9 | 0.39 → 0.41 | 68.0% → 64.8% | 3.6% → 3.2% | 0.0% → 2.8% | 0.0% → 0.0% |
| mixed 4 | 1:43 → 1:30 | 7.8 → 6.7 | 0.39 → 0.44 | 68.5% → 64.2% | 8.0% → 1.6% | 0.4% → 2.0% | 0.4% → 0.4% |
| mixed 6 | 2:21 → 2:18 | 10.3 → 10.0 | 0.49 → 0.50 | 65.8% → 63.3% | 9.2% → 3.2% | 1.2% → 4.0% | 0.4% → 0.8% |
| mixed 8 | 3:02 → 2:51 | 12.6 → 11.6 | 0.56 → 0.60 | 64.0% → 61.2% | 9.6% → 4.4% | 2.0% → 5.2% | 0.0% → 0.4% |
| mixed 10 | 3:35 → 3:27 | 14.5 → 13.8 | 0.63 → 0.65 | 62.0% → 60.6% | 12.0% → 4.8% | 0.8% → 3.6% | 0.4% → 0.4% |

Draws drop clearly (the showdown now replaces "both fall together" endings and isolated players can be hit with any
shape); Final Showdowns rise to 0.4–9.2 % of bot matches; match lengths stay about the same (mixed mode slightly
shorter, eliminations per round slightly higher). Classic mode only uses single strikes, so its changes come from the
showdown trigger alone. Standard error of a ~5–10 % rate at 250 matches is about ±1.4–1.9 points. No balance value was
changed. Bot results are not player tests.

---

# Gameplay Refinement & Final Showdown update

Date: 2026-12-07/08. Order of work (as specified): P0 targeting → P1 Edge Falling → P2 weighted destroyer →
P3 mobile controls → P4 Final Showdown → P5 world trails → P6 Lab / performance / regression / docs.
Tests were run after every phase; the final numbers are in [TEST-REPORT.md](TEST-REPORT.md).

## P0 — Multi-block targeting bug (root cause + fix)

> Partly superseded by Update 2: attacks are no longer exact-size — the attack size is now a maximum and the
> panel shows the selected count explicitly. Pointer-aware picking, R cycling and ack handling from P0 remain.

**Reproduction** (script on 300 random 8×8 boards with holes, default-rotation preview for *Double Strike*):
16 % of the previews showed a **one-block "double"**, 13 % were invalid, only 71 % were a real pair; Triple,
Square and Diagonal were worse.

**Root causes** (three, all fixed — not just visually):
1. `resolveAttack` accepted a placement as soon as **one** of its cells was standing, so the server resolved partial
   shapes (a Double that destroyed 1 block). Now it is exact: every cell must be on the board and standing
   (`OUT_OF_BOUNDS` / `NOT_STANDING`), the result always has `attackSize(type)` cells.
2. The hovered block was always the **anchor** and the shape always extended to +x/+y, so the pair "this block + the one
   on its left/top" needed exact R presses and was often impossible near holes/edges. New shared
   `placementsContaining(type, cell, board)` lists **every valid placement that contains the hovered block**
   (all rotations × all offsets, de-duplicated) and `pickPlacement(…, pointer, cycle)` picks the one whose centre is
   closest to the pointer inside the block (pointing at the left half selects the left neighbour, etc.); R cycles
   through the remaining valid options (`k/n` counter in the HUD).
3. The client showed the target as "set" before the server answered. Now the status is `pending` until the ack;
   a rejection restores what the server holds, shows a warning and plays the deny sound.

One shared validation (`packages/shared/src/attacks.ts`) is used by the client preview, the Lab and `GameEngine`, so a
client-valid target is never rejected by the server. When no placement of the drawn shape fits anywhere, the server
falls back (`square/cross → triple → double → single`, `diagonal → double`) **before** publishing the attack type, so the
announced type is always playable (the Final Showdown check runs before this). The raycast → cell mapping
(`instanceId = y·size + x`) was reviewed and is correct; mobile taps use the same path (see P3).

Tests: `targeting.test.ts` (11, incl. every orthogonal pair on 300 random boards — >10 000 pairs — accepted by the
server; corners/edges/islands; every shape exact-size; cycling visits all options; fallback), updated `rules.test.ts`,
e2e two-phone tap targeting, Lab targeting with 35 % blocks removed (never a 1-cell double, never a server rejection).

## P1 — Edge Falling room setting

`RoomSettings.edgeFalling` (default **ON** = original behaviour; missing field in old configs = ON). Shown in the lobby
(“Kenarlardan düşme / Edge Falling”), stored on the server, identical for every client, locked once the match starts
(`WRONG_PHASE`).

OFF: `exteriorCells(size, initialHoles)` flood-fills the outside of the map's ORIGINAL layout at match start; those
cells become a barrier in the shared `stepMovement`. Movement is resolved per axis, so a player walking diagonally into
the barrier stops on that axis and **slides** along it (no bounce, no teleport, no sticking). Destroyed blocks, inner
holes and sudden-death shrink cells are NOT barriers — players still fall there. The Final Showdown does not use
movement at all (push-off is decided by the duel). Client prediction builds the same barrier from the same layout, so
prediction and server agree (verified over the network).

Tests: `edge.test.ts` (6), integration ON/OFF with real clients (prediction == server), host can't change it after start,
Lab walk-off ON/OFF.

## P2 — Weighted random destroyer

`RoleManager` keeps per player `total`, `lastRound`, `roundsWithoutDestroyer`, `consecutive`.
weight = min(6, 1 + roundsWithoutDestroyer × 0.75); P = weight / Σ; a player who was the destroyer 2 rounds in a row is
excluded while anyone else is alive. Production keeps the crypto RNG; tests use seeded RNGs. Counters reset every match,
are never serialized (only the chosen player learns the role through their private state). Values live in
`GameBalanceConfig.roles`. No selection happens in the Final Showdown.

100 000 selections per player count (2, 3, 4, 5, 6, 8, 10) → [DESTROYER-SELECTION.md](DESTROYER-SELECTION.md).
Key results: max in a row **2** (uniform: up to 16–17); same player next round 25.9 / 14.5 / 9.4 / 6.6 / 5.1 / 3.4 /
2.6 % (uniform 47.5 / 31.7 / 23.8 / 18.6 / 16.1 / 11.9 / 9.5 %); long-run shares equal; per-match spread and “never
destroyer in a 20-round match” go down. It is **not** round-robin and does not guarantee equal counts.

### Comparison with the previous 3000 bot matches

While comparing, a bug in the **simulator** was found: `tools/simulate.ts` used `lcg % max`, whose low bits are periodic
(`rng(2)` strictly alternated), so earlier balance reports were based on correlated matches. The simulator now uses
mulberry32; the old code (commit 74b393d) and the new code were re-run with the same fixed simulator
([perf/sim-compare-refinement.md](perf/sim-compare-refinement.md)). Match lengths stay essentially the same; draws rose in
some classic configurations (e.g. 6 players 7.6 → 11.6 %, 8 players 9.6 → 14.8 %) — mostly the exact-size attack rule,
not the role draw. Attack strengths and round times were **not** changed automatically. The Final Showdown (P4) turns
the “last two on the last block” draws into duels — see the final simulation in [BALANCE-REPORT.md](BALANCE-REPORT.md).

## P3 — Mobile Controls 2.0

- **Joystick bottom-right** as a large floating zone (the base appears under the thumb), dead zone 0.12 with rescale,
  sensitivity setting (0.6–1.6), pointer capture; release / `pointercancel` / lost capture / `blur` / orientation change /
  resize / hidden tab reset movement **immediately**. The joystick writes straight into the movement controller (no React
  state), so a low frame rate does not delay input.
- **Sprint bottom-left** with a stamina ring, active glow and a clear empty state; destroyer **rotate ↻** on the left.
- **Destroyer taps blocks directly**: taps are detected per pointer (down → up, short and still) on the board, so a block
  can be tapped with one finger while the other thumb holds the joystick (browsers often drop the synthetic click then);
  the same `pickPlacement` preview/validation as desktop. The joystick zone and HUD sit above the canvas, so they never
  target. Runners never see targeting controls.
- **Short-landscape layout** keeps the board centre free (role panel between the thumbs, compact stamina, camera buttons in
  a top-left row, compact player list and hints); portrait uses a shorter joystick zone; safe areas respected;
  `touch-action: none`, no text selection, no long-press menu, no zoom.
- **Final Showdown**: joystick and sprint disappear, a big **PUSH** button appears bottom-centre (one tap = one press).
- Desktop WASD / Shift / mouse / R unchanged.

Tests: joystick math (3 unit), landscape layout / stop on cancel+blur / sprint state (e2e), two phones online with
multi-touch tap targeting (e2e), portrait regression (e2e), PUSH button taps (Lab e2e).

## P4 — Final Showdown

**Trigger** (server): *superseded by Update 2 above* (originally: exactly two players alive, exactly one standing block,
both on it).

**Phases:** `FINAL_COUNTDOWN` (4.5 s: “FINAL SHOWDOWN”, both names, 3-2-1) → `FINAL_DUEL` (30 s clock) → `FINAL_RESULT`
(3.5 s: loser falls, winner victory) → `GAME_OVER`. No destroyer, no targeting, no attack; movement inputs are rejected;
both duellists are public and face each other with equal edge distance. Durations are in `GameBalanceConfig.showdown`.

**Input evaluation:** the client sends only `{duel: matchId, seq}` per physical press (keydown without auto-repeat, one
`pointerdown` per touch). The server assigns every press to the **fixed 200 ms window it arrives in** (server time);
each window accepts at most `maxPressRate × 0.2 = 3` presses per player (15/s, same for keyboard and touch), extra presses
are rejected. Accepted presses are committed when the window closes, so arrival order inside a window never matters.
`seq` must strictly increase (duplicates/replays rejected), a stale match id (`WRONG_ROUND`) or phase (`WRONG_PHASE`) is
rejected, non-duellists get `NOT_IN_MATCH`, and the socket rate limiter still applies. Presses arriving up to 120 ms
after the clock still count (transit time), so the same rhythm with 0, 80 or 110 ms latency ends with the same count
(unit test). Lower ping still sees results ~RTT/2 earlier — the windows reduce, not eliminate, latency effects.

**Outcome:** lead L = valid presses(a) − (b); offset = clamp(L / 24, −1, 1) moves both characters together (they never
pass through each other; a small lead stays near the centre). ±1 pushes the trailing player off → immediate win. At the
end of the clock the higher count wins; an exact tie is a draw. Only the server decides; never two winners.

**Anti-cheat — honest scope:** the window cap means a macro/auto-clicker cannot exceed 15 valid presses/s, but **it
cannot be detected**; a macro hitting the cap perfectly every window would beat most humans. Not claimed otherwise.

**Disconnects:** the clock never stops; a reconnecting player receives the phase, remaining time, counts and positions;
a duellist removed after the 30 s reconnect grace forfeits (`reason: forfeit`). Spectators (eliminated players and late
joiners) watch live but cannot press. Bots press at 6 / 9 / 12 per second (easy/normal/hard) through the same path.

**Presentation:** camera turns so the duel runs left-right and focuses the block; HUD with timer (orange in the last 10 s,
large red pulse in the last 3 s), names, valid counts, advantage meter, “SPACE TO PUSH / BAS VE İT” prompt, mobile PUSH
button; push pose with arm jab per press, foot drag + dust when being pushed back, edge panic, loser shove + fall, winner
victory; showdown music whose tempo/layers rise over the last 10 s, intro/FIGHT/press/shove/edge-panic sounds.

Tests: 12 unit/engine (`showdown.test.ts`), 3 multi-client socket tests (`tests/integration/showdown.test.ts`: same duel
for 4 clients incl. a late spectator, macro capped, duplicate/stale rejected, push-off; reconnect mid-duel; draw), 2 Lab
e2e (SPACE once per press, holding / auto-repeat ignored, client cap; phone PUSH taps).

## P5 — World trails

One theme per existing world: grass clumps/dirt, lava embers, frost dust + sparkles, cyber neon pixels, desert sand dust,
space star dust. Emission is tied to real ground speed (0 below 0.3 blocks/s; particles per block grow from walk to
sprint), spawned behind the feet, only over standing blocks, never while falling. Own trail only in the secret phase
(other players are not rendered then); all trails are cleared when the secret phase starts, so no opponent trail ever
appears afterwards. Own fixed `ParticlePool` in the effect manager (same shader program → no new program; draw range 0 →
no draw call when empty), per-quality cap (96 / 180 / 300 / 420) and a global budget (40 / 80 / 140 / 200 particles/s for
all characters). Settings toggle. No network traffic, no rule or speed change.

Measured in the Lab (Low quality, particles/s, idle / walk / run / sprint; final values from the last full E2E run):
grass 0 / 2 / 4.9 / 11, lava 0 / 2 / 5.1 / 11.6, frozen 0 / 3 / 5.2 / 11.4, cyber 0 / 2 / 4.8 / 10.7, desert 0 / 2 / 3.9 / 10.2,
space 0 / 2 / 5.3 / 10.3 (High ≈ 2.2× these, Ultra ≈ 2.8×, always within the global budget). Nothing was spawned over the void.
Particle sizes were enlarged after a visual check showed the first version was practically invisible at game zoom.

## P6 — Polish Lab additions (dev only)

Showdown intro / duel now / manual PUSH (SPACE or button) / rival press rate / edge panic / 12 s timer test / draw — all on
the real shared `Duel` model; trail rate readout per world + toggle; Edge Falling walk-off ON/OFF on the shared physics;
destroyer targeting for every shape with the shared validation, “remove 35 % blocks” and rotation; weighted-role
simulation on the real `RoleManager`; mobile controls preview. The Lab is still compiled out of production
(`scripts/check-no-lab.mjs`).

## Performance

All measurements: cloud container, 2 CPU cores, **no GPU** — Chromium renders WebGL on the CPU (SwiftShader).
Absolute FPS says nothing about real devices; only same-machine comparisons are meaningful. **No real phone or GPU
test was possible**, so no GPU/phone numbers are claimed.

**Fair A/B (same world, same steps):** the previous release (commit 74b393d, Polish Update) and this update were built
and served side by side; `docs/perf/ab/` has the raw data. Practice match, 9 bots, world **grass**, 1280×720, Low,
6 runs each (order alternated). (The standard `npm run profile` picks a random world, so its before/after numbers mix
different maps — e.g. triangles 5008 → 10552 on Medium only because of the world; those files are kept in `docs/perf/`
for completeness but are not used for conclusions.)

| Metric (Low, grass) | Before (74b393d) | After |
| --- | --- | --- |
| Draw calls while moving (idle) | 15 (all 6 runs) | **13** (all 6 runs) — empty particle pools are now hidden |
| Draw calls while sprinting (trails on) | 14–15 | 13–15 |
| Draw calls, reveal round (max) | 77–81 | 76–77 |
| Shader programs compiled during the reveal | +0 … +2 (mean 0.7) | +1 … +2 (mean 1.2) — same range, source not identified |
| Shader programs over 3 consecutive matches (Medium) | 28 / 28 / 28 | 27 / 28 / 28 — no growth |
| Geometries / textures over 3 matches (Medium) | 33–34 / 3 | 26–35 / 3 |
| JS heap while moving | 17.4 MB | 16.6 MB |
| Idle movement FPS (mean of 6) | 42.2 | 41.7 |
| Worst reveal frame (mean of 6) | 87.6 ms | 90.8 ms |
| Sprint FPS (perf probe, mean) | ≈ 46 | ≈ 40 (trails ON 41.0, trails OFF 40.3) |

The sprint FPS gap from the perf probe is **not** explained by the trails (ON vs OFF is identical). A Chrome trace of the
same 1.8 s sprint shows the same number of frames (old 83 / new 85) and the same WebGL work per frame (8.0 / 7.5 ms);
the CPU profile is ~92 % native rendering in both, with no new hot JavaScript. It is reported as an unexplained
measurement difference on software rendering, not as a verified regression or a verified non-issue.

**Final Showdown** (Lab, real duel model): shader programs before → during = 19 → 19 (Medium) and 23 → 23 (High),
geometries unchanged, 20–22 draw calls, worst frame 49–60 ms. **Trails:** own fixed pool per quality (96–420 particles),
same shader program as the effect pools (warmed up at load), hidden when empty; Low emits ≈ 10–12 particles/s when sprinting.

**Server** (`npm run measure:server`, 20 matches × 10 players, same machine, old vs new):

| | Before | After |
| --- | --- | --- |
| Simulation tick (MOVEMENT) avg / p99 / max | 0.022 / 0.129 / 5.5 ms | 0.028 / 0.159 / 6.1 ms (budget 50 ms) |
| Phase handlers avg / p99 | 0.164 / 1.605 ms | 0.230 / 2.121 ms (exact-size placement search + showdown check) |
| Public state per client over a match | 1887 B/s | 1852 B/s |
| Public state during MOVEMENT | 456 B/s | 438 B/s |
| Own movement snapshot | 105 B/msg | 105 B/msg |

The Final Showdown adds ≤ 5 public-state messages per second only during `FINAL_DUEL` (when the committed counts
change). No new public fields outside the FINAL_* phases (`showdown: null`).

## Not verified (honest list)

- **Real GPU / real phone performance** — only SwiftShader (CPU) in a container. No real phone or GPU was available.
- **Real touch hardware** — mobile tests use Chromium device emulation (touch events, coarse pointer), not a phone.
- **Macro / auto-click detection** — not possible; the rate cap only limits the gain.
- **Real internet latency** for the duel — fairness checked by unit test with simulated latency and on localhost.
- **How the new music/sounds feel** — synthesized and exercised without errors; test browsers are muted.
- **Real players' balance** — all balance numbers come from bots.
