# Architecture

## Overview

```
 Browser (GitHub Pages)                         Render Web Service
┌──────────────────────────────┐   WSS    ┌───────────────────────────────────┐
│ React UI  ◄─ Zustand store   │ ◄──────► │ Socket.IO handlers (Zod, rate lim.)│
│ R3F scene      │             │          │   │                               │
│                ▼             │          │   ▼                               │
│        Transport interface   │          │ RoomManager ─ PlayerManager        │
│   ├─ SocketTransport (online)│          │   │ (one GameEngine per room)      │
│   └─ LocalTransport (practice)──┐       │   ▼                               │
└──────────────────────────────┘  │       │ @bb/shared GameEngine              │
                                  └──────►│   RoundManager · RoleManager       │
            same engine, in browser       │   MapManager · BotManager          │
                                          │   StateSerializer (public/private) │
                                          └───────────────────────────────────┘
```

- **`@bb/shared`** contains everything both sides must agree on. The engine is platform-agnostic: it receives a
  `Scheduler` (timers/clock), an `Rng` (crypto-secure) and an `EngineOutput` (`toAll`, `toPlayer`).
- **Server**: maps `toAll` to `io.to("room:<code>")` and `toPlayer` to `io.to("player:<id>")`.
- **Practice**: `LocalTransport` runs the same engine in the browser with bots; `structuredClone` mimics the network boundary.

## State machine

All durations come from `GameBalanceConfig` (`packages/shared/src/balance.ts`).

| Phase | Duration | Notes |
| --- | --- | --- |
| LOBBY | – | settings (round time Dynamic/fixed, attack shapes, target lock, bot difficulty, sudden death…), bots, ready |
| COUNTDOWN | 3 s | spawns assigned (farthest-point sampling) |
| ROLE_ASSIGNMENT | 2 s | **observation**: everyone visible, nobody moves; destroyer drawn at random (private, may repeat); attack type picked (public); sudden death activated + shrink announced here |
| MOVEMENT | dynamic (`computeMoveSeconds`: 12/9/6 s by alive count, −1 s each for stalls / cramped board / late match, SD 5 s) | secret free movement; 20 Hz tick; inputs only; own snapshot only; destroyer places `{anchor, rotation}`; optional lock in the last 2 s |
| FREEZE | 0.45 s | movement locked server-side; nothing new is public yet |
| REVEAL | 0.85 s | `reveal.finals` + `fellDuringMove` published |
| DANGER | 0.9 s | `destruction.targets` + `shrink` + victims published; targets blink red, heartbeat |
| COLLAPSE | 1.4 s | blocks break (at 32 %), victims fall; holes become permanent |
| ROUND_RESULT | 1.3 s | `alive=false`, stats, round history, result message → next round or GAME_OVER (≤1 alive or hard limit 40 rounds / 10 min) |
| GAME_OVER | 90 s | rankings + per-player stats, destroyer history, duration; Play Again / Return to Lobby (host) |

Clients animate from `phaseEndsAt`/`phaseDuration` + server clock offset, so every client shows the same moment.

## Real-time movement

```
client (20 Hz fixed step, accumulator)            server (authoritative)
 sample WASD/joystick → camera-relative dir         RoundManager.applyInputs(id, inputs)
 input {s, x, y, r}  ──── move:input (2/msg) ───►    · ignore s ≤ lastSeq (idempotent)
 predict: stepMovement(state, input)                 · applied ≤ elapsed/50ms + 6 (anti speed-hack)
 keep pending inputs                                 · stepMovement (same function) → fall check
                     ◄─── player:move {seq,x,y,…} ── tick: send dirty snapshots to their owner ONLY
 reconcile: reset to snapshot, replay pending > seq  bots: BotBrain → 1 input per tick, same physics
 render: interpolate prev→current + decaying error
```

- Physics (`packages/shared/src/movement.ts`): acceleration/deceleration, diagonal normalization, sprint 1.5× with
  3 s stamina and delayed regeneration, footprint support check (radius 0.12 blocks; seams between blocks never matter).
- All speeds come from `MOVE_CONFIG` (= `GameBalanceConfig.movement`); rooms pick a walk-speed preset and can disable sprint.
- Integration is sub-stepped (≤ 0.1 block per substep, support checked each substep → no tunnelling through holes at
  sprint speed) and the resulting state is quantized to 1e-5 on both sides, so reconciliation never corrects
  rounding noise (no back-and-forth jitter at small latency).

## Attacks, tempo, bots

- `attacks.ts`: shapes as offset lists + rotations (`ROTATIONS`), `resolveAttack` (all cells inside the board, ≥ 1
  standing block), `validPlacements`, weighted type choice. The server re-resolves the placement at `FREEZE`; an
  invalid or missing placement becomes a random valid one (`autoTarget`).
- `tempo.ts`: dynamic round time, sudden-death trigger, `shrinkRing` (outer ring, keeps ≥ 4 blocks per player),
  hard match limit.
- `BotManager.ts`: profiles (aggressive, defensive, trickster, camper, survivor, unpredictable) × difficulty
  (easy/normal/hard = noise + planning quality, never extra information). Bots see `botViewFromPublic()` + distances
  observed in earlier reveals.

## Client rendering

- Camera rig frames the remaining blocks (zooms in as the platform shrinks), drifts toward the local player while
  moving, owns a clamped wheel/button zoom, optional sprint/danger zoom and collapse shake (`cameraFx`).
- Board: per-world shared materials + instancing; crumbling blocks share materials (disposed on unmount); dust and
  debris scale with the quality preset (`particleScale`), shadows only on High/Ultra (toggleable).

## Data ownership

| Data | Where | Who receives it |
| --- | --- | --- |
| Destroyer id (current round) | `RoundManager.destroyerId` | the destroyer only (as `role`) until GAME_OVER history |
| Live positions | `RoundManager.movers` | the owner only (`player:move`), everyone only at REVEAL |
| Targets | destroyer plan | the destroyer only, until DESTRUCTION (never attributed) |
| Public positions | `Member.position` | everyone (start of round / revealed finals only) |

## Scaling path

- Rooms are independent objects; persistence can be introduced behind `RoomManager` (e.g. snapshot to Redis on phase change).
- For multiple instances: Socket.IO Redis adapter + sticky sessions, or route rooms to instances by code.
- Reconnect tokens are opaque 192-bit secrets — can be moved to Redis with TTL.


## Presentation layer (Polish update)

See [POLISH.md](POLISH.md). Server: `presentation.ts` (`pickEffect`, `computeMoments`), effect chosen in
`GameEngine.endMovement` with a separate fx RNG, trail sampled in the simulation tick
(`RoundManager.recordTrail`), moments + `closeCalls` stat computed in `endRound`. Client:
`three/effects/*` (manager + pools + effect defs), `ui/Announcer.tsx`, `audio/AudioManager.ts`
(buses, limiter, music states), `three/perf.ts` (runtime probe, `window.__bbPerf`), `src/lab/*`.
