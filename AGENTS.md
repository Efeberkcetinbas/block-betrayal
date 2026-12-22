# AGENTS.md — working on Block Betrayal

Guidance for AI coding agents and contributors.

## Layout
- `packages/shared` — **source of truth** for types, rules (`rules.ts`), **all balance values** (`balance.ts`,
  `GameBalanceConfig`), attack shapes (`attacks.ts`), tempo / sudden death / shrink (`tempo.ts`), movement physics
  (`movement.ts`, `MOVE_CONFIG = GameBalanceConfig.movement`), event contract (`events.ts`), Zod schemas (`schemas.ts`), worlds (`maps.ts`) and the game engine (`engine/`). Consumed as TypeScript source by client,
  server (bundled with esbuild) and tests.
- `apps/server` — Express + Socket.IO wrapper: `createServer.ts` (handlers, validation, CORS, rate limit),
  `RoomManager`, `PlayerManager` (sessions, reconnect tokens, 30 s grace).
- `apps/client` — React + R3F. `store/game.ts` (Zustand, transport-agnostic), `game/movement.ts` (fixed-tick input,
  prediction, reconciliation), `net/` (Socket.IO + offline practice transport), `three/` (scene), `ui/` (screens), `i18n.ts` (TR/EN).
- `tests/integration` (Vitest, real socket clients), `tests/e2e` (Playwright, independent browser contexts).
- `apps/client/src/three/effects/` — destruction effect engine (manager, pools, 11 effects), `src/lab/` — dev-only Polish Lab.
- `tools/simulate.ts` — bot-only balance simulator on the real engine (`npm run simulate -- --matches 250 --out docs/BALANCE-REPORT.md`).

## Commands
```bash
npm install
npm run dev          # server :3001 + client :5173/block-betrayal/
npm run typecheck
npm test             # Vitest
npm run test:e2e     # Playwright (builds production client + server first)
npm run build
npm run profile -- <label>   # opt-in client performance profile → test-results/profile-*.json
npm run measure:server       # server tick time + bytes per client
```

## Non-negotiable invariants
1. **Server-authoritative.** Never trust client positions, deaths, roles, scores or winners. Clients only send
   movement INPUTS (`move:input` — seq, direction ≤ 1, sprint flag), the destroyer's attack placement
   (`target:set`: `{round, anchor, rotation, cells?}` — the server validates the chosen cells with the shared
   `resolveAttack`; without `cells` it uses the standing blocks of the shape), and lobby actions.
   Positions are always computed with the shared `stepMovement`; input count is capped by real time (anti speed-hack).
2. **Secrets never leave the server early.** All payloads come from `StateSerializer` / `GameEngine.moveSnapshot`:
   - public: no destroyer identity before `GAME_OVER`; no live positions during `MOVEMENT` (start positions only);
     `reveal` only from `REVEAL` (never during `FREEZE`); `destruction` (targets + shrink victims) only from `DANGER`;
     the attack TYPE and the announced sudden-death `shrink` cells are public on purpose, the placement is not;
   - private + `player:move` snapshots: only to the `player:<id>` channel and only about that player.
   - The client must not render other players during `MOVEMENT`/`FREEZE` (no model, shadow, name tag or sound).
   - Spectators and eliminated players get exactly the public state (no private role/target, no snapshots).
   Do not add fields to public state without checking `tests/integration/security.test.ts`.
   Room broadcasts omit unchanged looks (`LookDelta`, flag `lookSame`; clients restore them with `LookCache`).
   Any new path that puts a socket into a room channel must send it one FULL `engine.publicState()` first
   (`tests/integration/lookDelta.test.ts`).
3. **No secret-dependent shared sounds/visuals.** Role reveal uses the same sound for everyone.
4. **One phase timer per room** (`GameEngine.setPhase`). The 20 Hz simulation tick exists only during `MOVEMENT`
   and never changes phases. Never add independent round timers. Single exception: the Block Brawl window timer
   (`FINAL_DUEL` only) commits press windows of all running brawls and may END the phase early once every brawl is
   decided — always through `setPhase`, which clears it; the phase timer is only the safety net.
5. **Rules live in `packages/shared/src`** (`rules.ts`, `attacks.ts`, `tempo.ts`), not in React components.
6. **Validate every client payload** with a Zod schema (`.strict()`), keep handlers idempotent (inputs with an
   already-applied seq are ignored; targets are full replacements).
7. **Never log payloads** (they can contain secret positions or targets). Log event names and room codes only.
8. Bots decide from `botViewFromPublic()` only and move through the same validated inputs.
9. Assets must be original or properly licensed (currently all procedural).
10. Windows-friendly npm scripts (no `rm -rf`, no inline `FOO=bar`).
11. **All tuning lives in `GameBalanceConfig`** (speeds, round/phase times, attack weights, sudden death, limits).
    Client prediction and server must use the same physics; movement state is quantized (1e-5) inside `stepMovement`.
12. Round flow: `ROLE_ASSIGNMENT` (observe, nobody moves) → `MOVEMENT` → `FREEZE` → `REVEAL` → `DANGER` →
    `COLLAPSE` → `ROUND_RESULT`. Sudden-death shrink is announced one round before it collapses; never eliminate
    anyone at random (the only random elimination is the ANNOUNCED server draw after an exact tie in a LOCAL Block
    Brawl). **Block Brawl** (`docs/BLOCK-BRAWL.md`): a group = ≥ 2 alive players on the SAME block with no other
    standing block reachable on foot (8-neighbour reachability; other unreachable blocks may exist). All alive players
    in one group → FINAL brawl (checked at round transitions BEFORE the destroyer pick / attack draw / hard-limit draw,
    and when the secret movement ends BEFORE the pending attack/shrink) → `GAME_OVER`. Groups while others live
    elsewhere → parallel LOCAL brawls, evaluated ONLY after `ROUND_RESULT` and before the next destroyer pick (never
    cancel an attack), then a normal round. `FINAL_COUNTDOWN → FINAL_DUEL → FINAL_RESULT` (no destroyer, no targeting,
    no movement). The client only sends `final:push {brawl, seq}`; the shared `Brawl` model (`showdown.ts`, ring stage
    → the existing `Duel` at 2) counts presses in fixed server-time windows with the cap from
    `GameBalanceConfig.showdown` (same for keyboard and touch). Brawl visual scale is presentation only — never change
    hitboxes. Never claim macro detection.
13. After a balance change run `npm run simulate` and update `docs/BALANCE-REPORT.md`; bot results are not player tests.
14. **Effects are presentation only** (`docs/POLISH.md`). The server picks `{ id, seed }` with its own fx RNG
    (never the game RNG) and publishes it from `REVEAL`; blocks vanish and players fall at the server break
    (`COLLAPSE` + `COLLAPSE_BREAK_AT`) for every effect and quality level. Effects must not hide targets
    before the break, must clean up everything they own, and must not add lights/materials mid-round
    (use the pools / `LightPool`). New effect = def in `three/effects/defs`, registry entry, sound in
    `AudioManager.effect`, i18n name, then check it in the Polish Lab.
15. Moments are computed only on the server, published at `ROUND_RESULT`, never name the destroyer.
16. The Polish Lab is dev/test-only (`LAB_ENABLED`); never make it reachable in production builds.
17. Assets: everything is procedural. If you ever add an external asset, document its licence in README.
18. **Flexible attacks: the attack size is a MAXIMUM.** A target is 1 … `attackSize(type)` distinct, on-board,
    standing blocks inside the shape footprint at (anchor, rotation); the anchor may overhang the board by one.
    Client preview/click (`pickPlacement` with the chosen count), Lab, bots and server use the same `resolveAttack`;
    the preview, the server's set and the destroyed blocks are identical. Effects run on `destruction.targets` only.
    Destroyer keys: R rotate, **Z/X** (also −/+) fewer/more blocks (Q/E stay camera rotation); mobile − / + buttons.
19. **Edge Falling** (`settings.edgeFalling`, default ON; missing = ON): OFF adds the map's ORIGINAL exterior as a
    barrier in `stepMovement` (client + server build it the same way). Never put barriers around destroyed blocks.
20. **Destroyer selection** is weighted random (`RoleManager`, `GameBalanceConfig.roles`): never round-robin, never
    serialize weights / history / seeds, max 2 rounds in a row while others are alive.
21. **World trails** are presentation only (`three/effects/trails.ts`): own trail only during the secret phase,
    cleared when it starts, fixed pool + budget, no network traffic.
22. **Kill Effects** (`docs/PERSONAL-EFFECTS.md`): the effect of the KILLER plays on the victim, never the victim's
    own. Only the server attributes (`KillEvent`, `GameEngine`): attack → destroyer (self-hit → standard for every
    victim of that attack), shrink / edge / ring-stage brawl / random draw / forfeit → standard, Final Showdown and
    DUEL-stage brawl → winner. Public looks never contain `elimFx` (`publicLook`), public attack kills never contain
    `killerId`, never map an effect to a player. Never attribute an elimination to a random player.
    Costume signature effects (`grants` / `grantedBy`, e.g. Emerald Druid → Emerald Spirit) use the same rules; the
    caster's hand flare (`flashAura`) only for a public killer, or locally for the destroyer's own screen.
23. **Victory Ceremony**: logical end and presentation are separate. `gameOver.ceremony.ms` comes from the shared
    `ceremonyMs` (fixed clip per victory); the server only refuses rematch / lobby / emotes with `CEREMONY_RUNNING`
    until `ceremonyUntil` (its own clock) — never make a server timer depend on client animations. Skip is local.

24. **Game modes (P15, `docs/P15-GAME-MODES.md`).** One engine, one phase timer; a mode is a `ModeDef` in
    `modes.ts` whose policies (`destroyers`, `brawls`, `powers`, `modifiers`, …) the engine reads via `this.rules`.
    Mode numbers live in `GameBalanceConfig.modes`. **Classic must stay byte-identical**: no extra RNG draws and no new
    payload fields when `matchMode` is Classic — `classicRegression.test.ts` (seeded fingerprint) must pass unchanged;
    re-run `npm run simulate` and compare with `docs/perf/p15-baseline-classic-sim.md` after engine changes.
    Only the host changes the mode, only in the lobby; the start validates players / teams. Several destroyers:
    each knows only itself; the union of targets is applied at the one break; ambiguous kills → no credit, standard
    effect. Powers: private, server-validated, never broadcast. Madness rule: drawn at round start, public, cleared
    at round end. Infection respawns only at a round start. Tournament points only on the server (in memory).
    `ready: false` hides an unfinished mode (server refuses it with `MODE_UNAVAILABLE`).
25. **Protocol** (`PROTOCOL_VERSION` = 2, handshake query `v`): pre-P15 clients may play Classic only
    (`CLIENT_OUTDATED`). During a running brawl P15 clients get `room:patch` (changed fields / players since the
    previous broadcast, `roomPatch.ts`); only sockets that received that previous broadcast get patches — any path
    that sends a socket a direct full state must `unprime` it (see `createServer.ts`).

## Adding things
- **New game mode:** `ModeDef` in `modes.ts` (TR/EN text, limits, policies, settings, rewards) + numbers in
  `GameBalanceConfig.modes`, engine hooks behind `this.rules` (`schemas.ts` takes the ids from `MODE_IDS`), client text in
  `ui/modes/modeText.ts`, tests (rules + real clients), `npx tsx tools/simulate-modes.ts --modes <id>`, Lab scenario.
- **New world:** add an entry to `WORLDS` in `maps.ts` (+ enum in `schemas.ts` + i18n name). Sea/particle kinds in
  `three/Environment.tsx`, block style textures in `three/textures.ts`.
- **New event:** add to `C2S`/`S2C` + `ClientToServerEvents` in `events.ts`, Zod schema in `schemas.ts`, handler via
  `on(...)` in `createServer.ts`, case in `net/localTransport.ts`, and tests.
- **New phase:** extend `Phase`, `GameEngine.onPhaseTimeout`, `StateSerializer` gates, client overlays.

## Gameplay Refinement docs
Details, root causes and measurements: `docs/GAMEPLAY-REFINEMENT.md`; destroyer statistics: `docs/DESTROYER-SELECTION.md`
(`npx tsx tools/destroyer-sim.ts`). The Polish Lab (`/?lab`) has showdown, trails, Edge Falling, targeting and role tools.

## Testing expectations
Multiplayer features must be covered by tests with **multiple real clients** (socket clients in Vitest or browser
contexts in Playwright). Bot-only or single-client tests do not count as multiplayer tests. Report results honestly.
