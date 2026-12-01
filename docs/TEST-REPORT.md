# Test report

Run date: 2026-12-01 · Node 22 · Linux container · Chromium (Playwright, SwiftShader software WebGL).
Covers the **real-time free movement** update (WASD + sprint, prediction/reconciliation, secret movement).

| Step | Command | Result |
| --- | --- | --- |
| Typecheck (shared, server, client) | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **49 / 49** passed (5 files), 4 consecutive runs green |
| Production build | `npm run build` | ✅ server bundle + client (`dist/`, `404.html`, `.nojekyll`) |
| E2E | `npm run test:e2e` (Playwright) | ✅ **6 / 6** passed (≈3 min) |

Integration tests use **real `socket.io-client` connections** that behave like the browser: they send fixed-tick
inputs in real time and predict their own position with the shared physics. E2E tests use **independent Playwright
browser contexts** against the production build + bundled server and press/hold real keys.

## Requirement → test mapping

| Requirement | Test |
| --- | --- |
| Continuous WASD movement, stop on release | `rounds › moves continuously while a key is held…`, `e2e ui › hold WASD to move continuously…` (also checks it stops) |
| Unlimited steps (no 4-block limit) | `rounds › moves continuously…` (12+ block loop in one round) |
| No teleports | same test: every server snapshot moves ≤ one tick at top speed per applied input |
| Diagonal not faster | `rounds › diagonal movement is never faster…`, `unit › normalises diagonals` |
| Sprint 1.5×, 3 s stamina, regeneration, can be disabled | `rounds › sprint is 1.5× faster…`, `unit › sprint is 1.5× for at most 3 s…`, `e2e ui › Shift sprints and drains stamina` |
| Smooth acceleration / deceleration | `unit › accelerates smoothly…` |
| Falling off the platform (secret until reveal) | `rounds › walking off the platform makes you fall; nobody else learns it before the reveal` |
| Holes from destroyed blocks; footprint support | `rounds › a footprint still touching the neighbouring block keeps you up; holes are permanent…`, `unit › falls off the platform edge or into holes; small gaps never matter` |
| Live positions never leaked over the network | `security › never sends live positions, the secret role or the target…` (unique final coordinates searched in every pre-reveal payload of every other client; `player:move` only ever matches the receiver's own trajectory; public state keeps start positions), e2e raw WebSocket frames |
| Movement locked at time-up; true final positions revealed | `rounds › locks movement when time is up and reveals everyone at their true final position` |
| Destroyer targets with the mouse; can change until the end; only destroyer | `rounds › target rules…`, `e2e multiplayer › … destroyer target …` |
| Destroyer can fall on own target; several fall at once; crossing is safe | `rounds › everyone standing on the target falls…` |
| Draw | `rounds › declares a draw…` |
| Exactly one destroyer per round; random target if none | `rounds › picks exactly one destroyer every round…` |
| Speed hack / input flood | `anti-cheat › ignores input floods…` |
| Positions / unknown fields / out-of-range inputs rejected; duplicate seq idempotent | `anti-cheat › rejects positions, out-of-range inputs…` |
| 10-player multiplayer | `rooms › ten real clients play a full round` (all 10 moving simultaneously; reveal = each client's last server state), `e2e › ten browsers join one room…` (10 browsers in MOVEMENT, all 10 move, exactly one destroyer), 11th rejected |
| Reconnect during movement | `reconnect › … restores their own position on reconnect` (position + input sequence restored, timer not paused) |
| Spectators / eliminated players get no live data | `security › eliminated players become spectators…`, spectator in the main security test |
| Bots move freely with public information only | `security › bots act from public information only`, `unit › bots move with the shared physics…` |
| One phase timer per room | `unit › one phase timer per room; the simulation tick only exists during MOVEMENT` |
| Mobile joystick | `e2e ui › mobile viewport: … the virtual joystick moves the character …` (Pixel 7 emulation) |
| Production build | E2E runs against `vite preview` of the production build |
| Rooms, invite links, refresh, CORS, rate limit | `rooms.test.ts`, `security.test.ts`, `e2e multiplayer` |

## Not verified here (honest list)

- **Windows** — npm scripts are cross-platform (no shell-specific syntax), but were executed on Linux only.
- **Real phones / Safari / Firefox** — mobile was tested via Chromium device emulation only.
- **Real GPU performance** — screenshots and E2E used software rendering (SwiftShader).
- **Real-world latency** — prediction/reconciliation was tested on localhost; over the internet corrections appear as
  small smooth adjustments, more noticeable with high packet loss.
