# AGENTS.md — working on Block Betrayal

Guidance for AI coding agents and contributors.

## Layout
- `packages/shared` — **source of truth** for types, rules (`rules.ts`), movement physics + speeds (`movement.ts`,
  `MOVE_CONFIG`), event contract (`events.ts`), Zod schemas (`schemas.ts`), worlds (`maps.ts`) and the game engine (`engine/`). Consumed as TypeScript source by client,
  server (bundled with esbuild) and tests.
- `apps/server` — Express + Socket.IO wrapper: `createServer.ts` (handlers, validation, CORS, rate limit),
  `RoomManager`, `PlayerManager` (sessions, reconnect tokens, 30 s grace).
- `apps/client` — React + R3F. `store/game.ts` (Zustand, transport-agnostic), `game/movement.ts` (fixed-tick input,
  prediction, reconciliation), `net/` (Socket.IO + offline practice transport), `three/` (scene), `ui/` (screens), `i18n.ts` (TR/EN).
- `tests/integration` (Vitest, real socket clients), `tests/e2e` (Playwright, independent browser contexts).

## Commands
```bash
npm install
npm run dev          # server :3001 + client :5173/block-betrayal/
npm run typecheck
npm test             # Vitest
npm run test:e2e     # Playwright (builds production client + server first)
npm run build
```

## Non-negotiable invariants
1. **Server-authoritative.** Never trust client positions, deaths, roles, scores or winners. Clients only send
   movement INPUTS (`move:input` — seq, direction ≤ 1, sprint flag), the destroyer's `targets`, and lobby actions.
   Positions are always computed with the shared `stepMovement`; input count is capped by real time (anti speed-hack).
2. **Secrets never leave the server early.** All payloads come from `StateSerializer` / `GameEngine.moveSnapshot`:
   - public: no destroyer identity before `GAME_OVER`; no live positions during `MOVEMENT` (start positions only);
     `reveal` only from `REVEAL`; `destruction` only from `DESTRUCTION`;
   - private + `player:move` snapshots: only to the `player:<id>` channel and only about that player.
   - The client must not render other players during `MOVEMENT` (no model, shadow, name tag or sound).
   Do not add fields to public state without checking `tests/integration/security.test.ts`.
3. **No secret-dependent shared sounds/visuals.** Role reveal uses the same sound for everyone.
4. **One phase timer per room** (`GameEngine.setPhase`). The 20 Hz simulation tick exists only during `MOVEMENT`
   and never changes phases. Never add independent round timers.
5. **Rules live in `packages/shared/src/rules.ts`**, not in React components.
6. **Validate every client payload** with a Zod schema (`.strict()`), keep handlers idempotent (inputs with an
   already-applied seq are ignored; targets are full replacements).
7. **Never log payloads** (they can contain secret positions or targets). Log event names and room codes only.
8. Bots decide from `botViewFromPublic()` only and move through the same validated inputs.
9. Assets must be original or properly licensed (currently all procedural).
10. Windows-friendly npm scripts (no `rm -rf`, no inline `FOO=bar`).
11. **All speeds live in `MOVE_CONFIG`.** Client prediction and server must use the same physics.

## Adding things
- **New world:** add an entry to `WORLDS` in `maps.ts` (+ enum in `schemas.ts` + i18n name). Sea/particle kinds in
  `three/Environment.tsx`, block style textures in `three/textures.ts`.
- **New event:** add to `C2S`/`S2C` + `ClientToServerEvents` in `events.ts`, Zod schema in `schemas.ts`, handler via
  `on(...)` in `createServer.ts`, case in `net/localTransport.ts`, and tests.
- **New phase:** extend `Phase`, `GameEngine.onPhaseTimeout`, `StateSerializer` gates, client overlays.

## Testing expectations
Multiplayer features must be covered by tests with **multiple real clients** (socket clients in Vitest or browser
contexts in Playwright). Bot-only or single-client tests do not count as multiplayer tests. Report results honestly.
