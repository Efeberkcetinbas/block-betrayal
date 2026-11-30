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
| ROLE_ASSIGNMENT | 2.6 s | destroyer drawn uniformly at random among living players (independent per round) |
| PLANNING | settings (12 s) | plans stored server-side; bots lock immediately; all locked → skip timer |
| LOCKED | 3.6 s | defaults applied (last valid plan / stay / random target); 3-2-1-REVEAL |
| REVEAL | longest path × 480 ms + 700 ms | public `reveal.paths`; positions updated |
| DESTRUCTION | 2.3 s | public `destruction.targets` + eliminated; target becomes a permanent hole |
| ELIMINATION | 1.6 s | `alive=false` for fallen players |
| ROUND_RESULT | 2.6 s | → next round or GAME_OVER (≤1 alive, or round cap 99) |
| GAME_OVER | 90 s | rankings, destroyer history; Play Again / Return to Lobby (host) |

Clients animate from `phaseEndsAt`/`phaseDuration` + server clock offset, so every client shows the same moment.

## Data ownership

| Data | Where | Who receives it |
| --- | --- | --- |
| Destroyer id (current round) | `RoundManager.destroyerId` | the destroyer only (as `role`) until GAME_OVER history |
| Plans | `RoundManager.plans` | the owner only, until REVEAL |
| Targets | destroyer plan | the destroyer only, until DESTRUCTION (never attributed) |
| Positions | `Member.position` | everyone (only revealed positions) |

## Scaling path

- Rooms are independent objects; persistence can be introduced behind `RoomManager` (e.g. snapshot to Redis on phase change).
- For multiple instances: Socket.IO Redis adapter + sticky sessions, or route rooms to instances by code.
- Reconnect tokens are opaque 192-bit secrets — can be moved to Redis with TTL.
