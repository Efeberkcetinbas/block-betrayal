# Test report

Run date: 2026-11-30 · Node 22.23 · Linux container · Chromium (Playwright, SwiftShader software WebGL).

| Step | Command | Result |
| --- | --- | --- |
| Typecheck (shared, server, client) | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **42 / 42** passed (5 files) |
| Production build | `npm run build` | ✅ server bundle + client (`dist/`, `404.html`, `.nojekyll`) |
| E2E | `npm run test:e2e` (Playwright) | ✅ **6 / 6** passed (2.3 min) |

## Requirement → test mapping

Integration tests use **real `socket.io-client` connections** to an in-process server (fast phase timings).
E2E tests use **independent Playwright browser contexts** against the production build + bundled server.

| Requirement | Test |
| --- | --- |
| Two real clients join the same room | `rooms › two real clients…`, `e2e multiplayer › two browsers…` |
| Ten real clients in one room | `rooms › ten real clients join…`, `rooms › ten real clients play a full round…`, `e2e › ten browsers join one room…` (10 browsers reach PLANNING, exactly one destroyer) |
| 11th player rejected | `rooms › …the 11th is rejected`, `e2e › …an eleventh is rejected` |
| Several rooms at once, no mixing | `rooms › runs several rooms at the same time…` |
| Exactly one destroyer per round | `rounds › picks exactly one destroyer every round` (3 rounds), e2e (2 and 10 browsers) |
| Secret role not sent to others | `security › never sends the secret role…` (inspects every received message), e2e raw WebSocket frames |
| Other plans not leaked before reveal | `security › never sends…` (unique 2-step paths searched in every pre-reveal payload) |
| Normal player cannot pick a target | `rounds › rejects targets from a normal player…` |
| Move limit | `rounds › …too many moves…`, `rules.test › path rules` |
| Cannot walk through destroyed blocks | `rounds › eliminates players…destroyed blocks never return` |
| Invalid paths / targets rejected | `rounds › …invalid paths…`, `security › ignores client claims…` |
| Locked plan cannot change (idempotent duplicates) | `rounds › a locked plan cannot be changed…` |
| Countdown synchronized | `rounds › shows the same countdown deadline to every client…` |
| Round starts when everyone is ready | same test + e2e (< 9 s instead of 12 s timer) |
| Players on target eliminated; passing over is safe | `rounds › eliminates players on the target block…` |
| Destroyer can fall on own target; multiple fall on one block | `rounds › the destroyer falls…several players can fall…` |
| Destroyed blocks never return | `rounds › …destroyed blocks never return` |
| Match ends with one player left | `rounds › the destroyer falls…` (winner + rankings + destroyer history) |
| Draw when everyone falls | `rounds › declares a draw…` |
| Timer expiry defaults (last plan / stay / random target) | `rounds › when time runs out…`, `rules.test › GameEngine…auto target` |
| Disconnect + reconnect, timer not paused | `reconnect › shows a disconnected player…`, e2e refresh test |
| Grace expiry removes player; game continues | `reconnect › removes a player after the grace window…` |
| Destroyer disconnect doesn't freeze | `reconnect › does not freeze when the destroyer disconnects…` |
| Spectator information security | `security › never sends…` (late-joining spectator), `security › eliminated players become spectators…`, `rooms › late joiners…` |
| New match (Play Again) | `rounds › starts a new match with Play Again…` |
| Bots: valid, public info only | `security › bots plan from public information only`, e2e practice |
| One timer per room | `rules.test › keeps exactly one timer per room…` |
| Rate limiting / CORS | `security › rate limits…`, `security › rejects socket connections from origins…` |
| Mobile layout | `e2e ui › mobile viewport…` (Pixel 7 emulation, touch d-pad, no overflow) |
| Production build | E2E runs against `vite preview` of the production build |

## Live deployment check (2026-12-01)

- GitHub Actions on `main`: **CI green** (typecheck, Vitest 42/42, build, Playwright 6/6) and **Pages deploy green**.
- Backend: `https://block-betrayal-server.onrender.com/health` → `{"ok":true,...}`.
- Frontend: `https://efeberkcetinbas.github.io/block-betrayal/` built with `VITE_SERVER_URL` pointing at Render.
- Manual end-to-end on the live site with two independent browser tabs: room created (private, 6-char code),
  second tab joined through the invite link, both readied → match auto-started, exactly one tab showed the destroyer UI,
  both locked → synchronized reveal and round result. Leaving cleaned the room (health: 0 rooms, 0 players).

## Not verified here (honest list)

- **Windows** — npm scripts are cross-platform (no shell-specific syntax), but were executed on Linux only.
- **Real phones / Safari / Firefox** — mobile was tested via Chromium device emulation only.
- **Real GPU performance** — screenshots and E2E used software rendering (SwiftShader).
