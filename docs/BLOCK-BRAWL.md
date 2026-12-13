# Block Brawl (Party Royale P1)

Block Brawl extends the Final Showdown from 2 to 2–10 players. It is **one engine**: the shared `Brawl` model in
`packages/shared/src/showdown.ts` runs a ring stage while 3+ fighters are in and hands over to the existing `Duel`
model (unchanged rules) once two are left. A 2-player brawl starts directly in the duel, so the classic Final
Showdown behaves exactly as before.

## When does a brawl start?

A **group** = ≥ 2 alive players standing on the same block, from which no other standing block is reachable on foot
(8-neighbour reachability, the same physics-compatible rule as before — corners are walkable with the foot radius).
Unreachable blocks elsewhere on the map do not matter.

| Situation | Result |
| --- | --- |
| All alive players form one such group | **Final brawl** (FINAL SHOWDOWN). Its winner is the match champion. |
| One or more groups, but other players are alive elsewhere | **Local brawl(s)** (BLOCK BRAWL), in parallel. The survivor of each stays in the match — not the champion. |
| A player alone on an unreachable block | No brawl for them; they simply wait (and cannot press). |

Timing (unchanged guarantees: secret positions are never revealed during movement):

- **Final check** at the end of the secret movement happens **before** the pending attack is applied, and at round
  transitions before the destroyer pick / attack draw / hard-limit draw (as for the old showdown).
- **Local brawls** are evaluated only at the round transition after `ROUND_RESULT` — after the round's result is
  final and **before** the next destroyer is picked. They can never cancel a pending attack or grant immunity.
- Round timer and attacks are paused server-side (no destroyer, no targeting, no movement during `FINAL_*`).
  After local brawls the match continues with a normal `ROLE_ASSIGNMENT`.
- Every brawl has a unique id (`<matchId>-<n>`) and is created once. A brawl always leaves at most one survivor per
  block, so the same group can never be locked into brawling again (a single player cannot form a group).

Phases: `FINAL_COUNTDOWN` (intro 4.5 s final / 3 s local) → `FINAL_DUEL` (the brawls run; the phase timer is only a
safety net) → `FINAL_RESULT` (3.5 s / 2.5 s) → `GAME_OVER` (final) or the next normal round (local).

## Layout and fairness

- 2 = the existing face-off; 3 = triangle; 4 = the four sides; 5–10 = a balanced circle (`ringAngles`).
- Every fighter starts at the same radius (`RING_RADIUS = 0.3`). Progress toward the edge is **normalized per
  direction** (0 = start ring, 1 = just past the edge in that direction), so a player facing a corner and one facing a
  side need exactly the same press deficit to fall — mathematically equivalent starts (unit-tested for 2–10).
- Brawl-only presentation: characters are drawn smaller (`brawlVisualScale(n)`, so neighbours never overlap) and the
  camera frames the brawl block (side-on only for the duel stage). Both revert afterwards. **Hitboxes and movement
  physics are not touched** (nobody moves during a brawl; positions are server-computed presentation).

## Mechanics

- PC: SPACE (one press per physical key press, auto-repeat ignored). Mobile: the big PUSH button (one press per tap).
  WASD / joystick / sprint are disabled. Every press is validated by the server.
- **Ring stage (3+ fighters):** after each 200 ms window, each fighter moves by (group mean − own presses) / 14
  (`pushDeficit`). Pressing less than the group drags you toward your edge, pressing more wins ground back; a
  fighter whose deficit reaches the edge is pushed off (`push`).
- **Interval eliminations:** every `intervalMs` the weakest of that interval falls (`weakest`). Ties: interval presses →
  total presses → a 1.5 s tie-break window (only the tied players' presses count; `tiebreak`) → an **announced
  server-side random draw** (`random`).
- **Two left:** the existing duel takes over (lead 24 pushes the rival off; totals carry over for the record).
- **Clocks:** final = 30 s (as before); local = 10 s + 0.625 s per extra player, max 15 s. Elimination intervals
  spread n−2 eliminations over the first 60 % of the clock (1.5–5 s each), so there are enough chances for every
  player count.
- **Time-out:** the side with more valid presses wins. Final + exact tie = draw (existing rule). Local + exact tie →
  totals → tie-break window → announced server draw (a local brawl always produces exactly one survivor).
- **Disconnect / leaving:** forfeit (`forfeit`); a reconnect within the grace window keeps the fighter in.

All values live in `GameBalanceConfig.showdown`. The non-brawl balance (attacks, movement, rounds) is unchanged.

## Network contract

- Client → server: `final:push { brawl: string(1..40), seq: int }` (Zod `.strict()`).
- Server checks: phase `FINAL_DUEL`, brawl id exists (`WRONG_ROUND`), sender is a fighter of THIS brawl and still in
  (`NOT_IN_MATCH` / `NOT_ALIVE`), strictly rising seq (`BAD_PAYLOAD`), ≤ cap per 200 ms server window (same cap for
  keyboard and touch, 15/s; `RATE_LIMITED`), plus the per-socket rate limiter.
- Public state: `PublicRoomState.brawls: BrawlState[]` only during `FINAL_*` phases (empty otherwise). Brawl positions
  are public on purpose (everyone sees the brawl). Uncommitted presses of the running window are never sent.
- `gameOver.brawls` lists every brawl of the match (fighters, winner, reason, elimination order and reasons).

**Limits (stated honestly):** the cap limits what a macro / auto-clicker can gain; it cannot detect or fully prevent
one. Window evaluation + 120 ms late grace reduce latency effects, they do not remove them.

## Animations

Ring fighters face the middle, push with both arms (jab on every committed press, instant for the own press), lean
in, shuffle their feet while dragged (dust puffs), panic/flail near the edge (progress > 0.62), are shoved past the
edge and fall comically when out, and the winner celebrates. Everything is driven by the public server state
(positions, presses, `out`, `result`), so every client shows the same outcome.

## Where

| Part | File |
| --- | --- |
| Model | `packages/shared/src/showdown.ts` (`Brawl`, `gatePress`, `ringAngles`, `ringPosition`, `brawlDurationMs`, `brawlIntervalMs`, `brawlVisualScale`) |
| Engine | `packages/shared/src/engine/GameEngine.ts` (`strandedGroups`, `finalGroup`, `beginBrawls`, `startBrawls`, `duelWindow`, `finishBrawls`, `afterBrawls`) |
| Client | `ui/ShowdownHUD.tsx`, `game/showdownInput.ts`, `three/Characters.tsx`, `three/GameScene.tsx`, `lab/showdownLab.ts` |
| Tests | `packages/shared/src/brawl.test.ts`, `packages/shared/src/showdown.test.ts`, `tests/integration/brawl.test.ts` (10 real socket clients), `tests/integration/showdown.test.ts`, `tests/e2e/lab.spec.ts` |
| Lab | `/?lab` → "Block Brawl": final ×3/4/5/6/10, local ×2/3/4/6, tie → tie-break → draw, mixed rates |
