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

| Phase | Duration | Notes |
| --- | --- | --- |
| LOBBY | – | settings, bots, ready; auto start when all humans ready (≥2 members) |
| COUNTDOWN | 3 s | spawns assigned (farthest-point sampling) |
| ROLE_ASSIGNMENT | 3.2 s | everyone's start position is visible; destroyer drawn uniformly at random (private) |
| MOVEMENT | settings (12 s) | secret free movement; 20 Hz tick; inputs only; each player gets only their own snapshot; destroyer sets targets |
| REVEAL | 1.6 s | movement locked; `reveal.finals` (true positions) + `fellDuringMove` published; dramatic pause |
| DESTRUCTION | 2.3 s | `destruction.targets` + victims (footprint no longer supported); target becomes a permanent hole |
| ELIMINATION | 1.6 s | `alive=false` for fallen players (movement falls + destruction victims) |
| ROUND_RESULT | 2.6 s | → next round or GAME_OVER (≤1 alive, or round cap 99) |
| GAME_OVER | 90 s | rankings, destroyer history; Play Again / Return to Lobby (host) |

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
- All speeds come from `MOVE_CONFIG`; rooms pick a walk-speed preset and can disable sprint.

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
