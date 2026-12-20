# Multiplayer security model

The core promise of the game is secrecy. It is enforced on the **server**, never by hiding things in the UI.

## Secrets never sent early
- `StateSerializer.toPublic()` is the only producer of broadcast state. It omits the destroyer, includes
  `reveal` only from `REVEAL` (not during `FREEZE`), `destruction` only from `DANGER`, `targetLockAt` only during
  `MOVEMENT`, round `history` without any destroyer identity, and `gameOver.destroyerHistory` only at `GAME_OVER`.
  The attack **type** and announced sudden-death **shrink** cells are public by design; the placement is not.
- `StateSerializer.toPrivate(id)` is emitted only to the `player:<id>` channel and contains only that player's role
  and (for the destroyer) attack type + `{anchor, rotation, cells}`. Spectators and eliminated players get
  `role: null`, `target: null`.
- The destroyer's hover preview, rotation and placement are client-local until sent on their private request;
  no other client ever receives them before `DANGER`.
- **Live positions:** during `MOVEMENT` the server knows everyone's position but sends each player only their own
  `player:move` snapshot. Public state keeps the round's start positions until `REVEAL`. A player who walks off the
  edge stays `alive` in public state until the reveal (`fellDuringMove`), so their identity and spot stay secret.
- The client does not mount other players' models during `MOVEMENT` (no shadows, name tags, footsteps or particles),
  and invisible players never collide.
- The role-reveal sound is identical for every role (people in the same physical room cannot hear the difference).
- Logs contain event names and room codes only — never payloads, plans, roles or tokens.

## Validation (server side)
Every event goes through: rate limiter (token bucket per socket) → Zod `.strict()` schema → session lookup
(room membership + player identity from the socket, never from the payload) → engine checks:
alive, in match, current phase, round number, timer not expired, move count, adjacency, walkable blocks,
destroyer-only attack placement (`resolveAttack`: inside the board, ≥ 1 standing block, rotation 0–3), target lock. Movement: clients send inputs only (`|x|,|y| ≤ 1`, ≤ 12 per message, normalized
by physics so diagonals are not faster); the server applies at most `elapsed / 50 ms + 6` inputs (speed hack / input
flood protection), ignores already-applied sequence numbers (idempotent), and refuses input after falling or after the
deadline. Unknown fields such as `position`, `role` or `winner` are rejected as `BAD_PAYLOAD`; messages for an old round
return `WRONG_ROUND`.

## Transport
- CORS allow-list (GitHub Pages origin + `ALLOWED_ORIGINS`; localhost/LAN only outside production) for both HTTP and
  the Socket.IO handshake (`allowRequest`).
- `maxHttpBufferSize` 16 KB. Names: 2–16 chars, control/bidi characters and `<>` stripped.
- Reconnect: random 192-bit token per session (stored in `sessionStorage`), 30 s grace window, a newer socket
  replaces the older one.

## Verified by tests
`tests/integration/security.test.ts` (5 real clients + a spectator: every payload searched for other players'
final coordinates before `REVEAL`, for `anchor`/`cells`/target coordinates before `DANGER`, for the word `destroyer`
in public state), `rooms.test.ts` (10 clients), `rounds.test.ts` (attack shapes, target lock, phase order),
`reconnect.test.ts`, the deterministic engine tests in `packages/shared/src/rules.test.ts` (no `reveal` during
`FREEZE`) and `tests/e2e/multiplayer.spec.ts` (raw WebSocket frames received by a runner's browser).


## Presentation data (Polish update)

- `effect` (`{ id, seed }`) is public **from `REVEAL` on** only — it contains nothing secret, but keeping it
  out of `MOVEMENT`/`FREEZE` makes "nothing new before the reveal" an absolute rule. Every client and
  spectator gets the same value.
- `moments` (close call, last-second escape, …) are public **only at `ROUND_RESULT`** and are computed on
  the server from the authoritative outcome. The short movement trail used for the last-second check is
  kept server-side (`RoundManager.trails`) and is never serialized. Moments never name the destroyer
  (a destroyer caught by their own attack is announced as an ordinary elimination).
- Targeting effects, hover previews and the `target` / `targetMove` sounds exist only in the destroyer's
  own client, driven by their private state and local mouse — nothing is broadcast.
- Visual effects never decide anything: blocks disappear and players fall at the server's break moment
  even if an effect throws or the client runs at 5 FPS; the server never waits for clients
  (tested: a vanished client does not change phase timings).
- The Polish Lab is dev/test-only, uses a local fake room and no transport; the production Pages build is
  checked for its absence (`scripts/check-no-lab.mjs`).
- Tests: `tests/integration/security.test.ts` (effect null before REVEAL, moments empty before
  ROUND_RESULT, 5 clients + spectator), `tests/integration/presentation.test.ts` (same effect for players
  and spectator, stalled client), `packages/shared/src/presentation.test.ts` (trail never serialized).

## Gameplay Refinement update

- **Final Showdown / Block Brawl input.** Clients send only `final:push {brawl: id, seq}` (Zod `.strict()`, id ≤ 40
  chars, seq ≤ 1 000 000). The server (`Brawl` / `Duel` in `packages/shared/src/showdown.ts`) rejects: spectators,
  players waiting elsewhere and fighters of another brawl (`NOT_IN_MATCH`), fighters already out (`NOT_ALIVE`), unknown
  or stale brawl ids (`WRONG_ROUND`), any phase other than `FINAL_DUEL` (`WRONG_PHASE`), repeated or lower seq (`BAD_PAYLOAD`),
  presses above `maxPressRate` (default 15/s, `GameBalanceConfig.showdown`) per fixed 200 ms server-time window
  (`RATE_LIMITED`); the per-socket rate limiter applies on top. The result is computed only on the server.
  **Limits:** this caps what a macro / auto-clicker can gain but cannot detect one; it is not claimed to.
  Window evaluation + a 120 ms late grace remove most latency effects on the final count, not all of them.
- **Brawl state is public on purpose** (all fighters are visible to everyone, only during `FINAL_*`; `brawls` is empty
  in every other phase, so no position leaks during the secret movement); the pending, uncommitted presses of the
  current window are never sent. Local brawls start only after `ROUND_RESULT`, so they cannot cancel a pending attack.
- **Random tie draw** (local brawls only) uses the engine's server RNG and is announced (`reason: random`); it is never
  client-influenced.
- **Destroyer selection.** Weights, per-player counters and RNG state stay inside `RoleManager` and are never
  serialized; only the chosen player learns the role through their private state (test: no leaked keys in any payload).
- **Edge Falling** is a server-stored room setting, locked after the match starts (`WRONG_PHASE`); client prediction
  uses the same barrier, the server stays authoritative.
- **Targets** (Flexible Attack System): `target:set {round, anchor, rotation, cells?}` — Zod caps `cells` at 5 and
  coordinates at the board range (anchor −1 … 16); the shared `resolveAttack` then requires 1 … attackSize cells,
  no duplicates, all on the board, all standing, all inside the shape footprint (far-apart blocks are refused). Only
  the destroyer may set targets, only in MOVEMENT of the current round, and the target lock still applies. The client
  never shows a target as set before the server acknowledges it; the server destroys exactly the accepted cells.
- **Trails** are local presentation: no network traffic, only your own trail is drawn during the secret phase and every
  trail is cleared when it starts (others are not rendered then).

## Party Royale (cosmetics, emotes, rewards)

- `cosmetic:set {look: string[] ≤ 22}` (`.strict()`, id regex): the server keeps only ids that exist in the shared
  catalog, are built (`ready`), fit their slot, respect slot compatibility (`validateLoadout`) — otherwise
  `INVALID_COSMETIC`. Only in the lobby / after a match, never mid-match.
- **Ownership is not verified** (no accounts / database): a player can wear any built item by editing the local
  demo save. Cosmetics have no gameplay effect (same hitbox, speed, physics; motion styles are render offsets).
- Secret phase: other players' avatars, trails, motion styles, sounds and personal effects are not rendered during
  `MOVEMENT` / `FREEZE` (the existing rule); kill effects play only for server-confirmed eliminations.
- **Kill Effects** (`docs/PERSONAL-EFFECTS.md`): the server decides victim, reason, killer, effect id, seed and
  break time; clients never choose. The public look **omits the `elimFx` slot** (a player's own kill effect is only
  in their private state), public attack kills carry no `killerId`, and `destruction.kills` is public only from
  `DANGER` together with the targets. `room.killFx` (preload) is an unordered set, outside the lobby only.
  Accepted, documented limitation: someone who knows a friend's kill effect can infer that round's destroyer when
  it plays at the break (after `REVEAL`). A destroyer caught by their own attack makes every victim of that attack
  fall with the standard effect, so the missing effect isn't a tell. A costume's glowing hands flare when its kill
  effect lands only where the killer is already known: brawl / Final Showdown winners for everyone, an attack only on
  the destroyer's own screen (private state) — nothing about the destroyer is published for it.
- `player:emote {}`: lobby / game over only, 2.5 s rate limit, the server uses the emote of the validated look;
  `emotes` is serialized only in those phases; refused with `CEREMONY_RUNNING` during the victory ceremony.
- **Victory ceremony**: `gameOver.ceremony = {victory, ms}` (absent for a draw) and a server-side window
  (`ceremonyUntil`, ≤ 5.7 s) during which the host's `game:playAgain` / `game:toLobby` return `CEREMONY_RUNNING`.
  It is plain server time: the server never waits for any client animation; a local Skip only affects that client.
- Rewards: the server adds `gameOver.matchKey` and per-attack victims (`destroyerHistory[].eliminated`) to the
  game-over payload only (public after the match anyway). The client applies rewards once per key; this is a
  local demo economy, not a secure one.
