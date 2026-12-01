# Multiplayer security model

The core promise of the game is secrecy. It is enforced on the **server**, never by hiding things in the UI.

## Secrets never sent early
- `StateSerializer.toPublic()` is the only producer of broadcast state. It omits the destroyer, includes
  `reveal` only from `REVEAL`, `destruction` only from `DESTRUCTION`, and `gameOver.destroyerHistory` only at `GAME_OVER`.
- `StateSerializer.toPrivate(id)` is emitted only to the `player:<id>` channel and contains only that player's role
  and (for the destroyer) targets. Spectators and eliminated players get `role: null`.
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
destroyer-only targets, max targets. Movement: clients send inputs only (`|x|,|y| ≤ 1`, ≤ 12 per message, normalized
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
`tests/integration/security.test.ts`, `rooms.test.ts`, `rounds.test.ts`, `reconnect.test.ts` and
`tests/e2e/multiplayer.spec.ts` (which inspects raw WebSocket frames received by a runner's browser).
