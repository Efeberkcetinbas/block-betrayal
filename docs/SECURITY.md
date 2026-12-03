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
