# Test report

Run date: 2026-12-06 · Node 22 · Linux container (2 CPU cores) · Chromium (Playwright, SwiftShader software WebGL).
Covers the **Polish update** (destruction effect engine, audio engine, animation, camera, HUD/moments,
Polish Lab, performance work) on top of the core gameplay and real-time movement systems.

| Step | Command | Result |
| --- | --- | --- |
| Typecheck (shared, server, client) | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **72 / 72** passed (7 files), 2 consecutive full runs green; new integration files 3× green |
| Production build | `npm run build` | ✅ (`scripts/check-no-lab.mjs`: no Polish Lab code in the production bundle) |
| E2E | `npm run test:e2e` (Playwright) | ✅ **15 / 15** passed (≈7 min), 3 opt-in profile tests skipped by design |
| Rules unchanged | `npm run simulate` (same command as BALANCE-REPORT) | ✅ all 12 result rows of 3000 matches **byte-identical** to the pre-update report |
| Performance profile | `npm run profile -- baseline / after` | ✅ before/after → [PERFORMANCE.md](PERFORMANCE.md) |

Integration tests use **real `socket.io-client` connections**; E2E tests use **independent Playwright browser
contexts** against the production-style build + bundled server. Bot-only runs are **not** counted as multiplayer tests.

## Polish update → tests

| Requirement | Test |
| --- | --- |
| All 11 destruction effects run (single + multi-block), then release every pooled/owned object | `e2e lab › all 11 effects…` (22 plays, `Cleanup check` = clean, no page errors) |
| Reveal sequence and victory through the real scene | `e2e lab › reveal sequence and victory…` |
| Same effect on every client at the same moment; quality does not change the outcome | `integration presentation › every client — players and a spectator — gets the SAME effect…`, `e2e effects › Low and Ultra clients see the same effect, at the same break, with the same outcome` |
| Effects never change the game | `unit presentation › effects never change the game…` (same match, different effect sequences → identical history + winner) + 3000-match simulator identity |
| Effect rotation (no immediate repeats) | `unit presentation › rotates…` |
| Effect only from REVEAL, moments only at ROUND_RESULT, trail never sent | `unit presentation › the effect is chosen at the freeze…`, `integration security › never sends live positions…` (5 clients + spectator), `unit presentation › last-second escape…` |
| Close Call / Last Second accuracy (server-verified) | `unit presentation › close call…`, `› last second escape…`, `› elimination counts, final two and the per-round limit`, engine-level `› last-second escape is detected from the server trail` |
| A slow / vanished client does not delay the others | `integration presentation › a stalled / vanished client never delays the round…` (phase gaps = configured timings) |
| 10-client multiplayer, rematch, reconnect, spectator, mobile, movement, attacks, eliminations, match result | all previous tests kept and green (`rooms`, `rounds`, `reconnect`, `security`, `e2e multiplayer/ui`) |
| Memory over consecutive matches | `npm run profile` scenario C (3 matches; no growth trend — see PERFORMANCE.md) |
| Production build clean of dev tools | `scripts/check-no-lab.mjs` (also a step in the Pages workflow) |

## Not verified here (honest list)

- **Real GPU / phone performance** — only software rendering in a container. Use Settings → Show FPS or the Polish Lab.
- **How the effects and sounds feel to real players** — visuals were checked through frame-exact screenshots; the
  audio was implemented and exercised (no errors, voice counters), but nobody listened to it here (test browsers are muted).
- **Windows, Safari, Firefox, real phones** — Chromium + device emulation only.
- **Real internet latency** — localhost only.

---

## Previous update (core gameplay) — requirement → test mapping

| Requirement | Test |
| --- | --- |
| Attack shapes: sizes, rotations, bounds/holes validation, valid placements | `unit › attack shapes` (5 tests) |
| Classic = single block default; mixed + sudden-death weights | `unit › classic mode is always a single block…` |
| Type public before moving, placement + rotation secret, server resolves cells | `rounds › mixed attack shapes…` (3 real clients, up to 4 rounds), `e2e multiplayer` (both browsers see the same type, runner never receives `anchor`) |
| Hover preview, R rotation, click to place / move | `e2e multiplayer` (R changes the rotation counter when the drawn shape can rotate; click sets the target), `rounds › target rules…` (moving the placement) |
| Invalid placement refused | `rounds › target rules…` (out of board, bad rotation, old payload → `BAD_PAYLOAD`/`INVALID_TARGET`) |
| Destroyer eliminated by own attack (+ self-hit stat) | `unit › the destroyer places a shape…`, `rounds › everyone standing on the target falls…` |
| Target lock in the last 2 s | `unit › target lock…`, `rounds › target lock…` (real clients, `TARGET_LOCKED`) |
| Dynamic round time from GameBalanceConfig | `unit › dynamic round time follows GameBalanceConfig…`, `unit › dynamic round length depends on alive players` |
| Sudden death: trigger, 5 s rounds, big attacks, shrink announced before moving, hard end | `unit › sudden death starts after stalled rounds…`, `unit › shrinks the outer ring only while enough blocks remain` |
| Phase order FREEZE → REVEAL → DANGER → COLLAPSE → ROUND_RESULT; secrets gated per phase | `unit › runs FREEZE → REVEAL → …`, `security › never sends live positions…` (no reveal during FREEZE, no target before DANGER) |
| No tunnelling through holes at sprint speed; quantized state (no reconciliation jitter) | `unit › never tunnels through a hole…`, `unit › state is quantized identically…` |
| Match-end stats + duration over the network | `rounds › everyone standing on the target falls…` (stats of each player in `gameOver.rankings`) |
| 2 / 3 / 5 / 10 real players | `rounds` (2- and 3-client tests), `security` (5 clients + spectator), `rooms › ten real clients play a full round`, `e2e › two browsers…`, `e2e › ten browsers…` |
| Network leak inspection incl. spectators | `security` (every payload of every client and the spectator searched for others' final coordinates, `anchor`, `cells`, target coordinates, `destroyer`) + raw WebSocket frames in `e2e multiplayer` |
| Bots: public information only, hard bots pick placements | `security › bots act from public information only` (exact key set of `BotView`) |
| Camera: wheel zoom smooth + clamped, zoom buttons | `e2e ui › camera…` |
| Graphics: Low/Medium/High/Ultra, FPS counter | `e2e ui › settings…`, `e2e perf` (FPS sample per quality) |
| Regression: movement, sprint, edges, reconnect, rate limit, CORS, mobile joystick | all previous tests kept and green |

## FPS sample (not a benchmark)

`tests/e2e/perf.spec.ts`, offline round with 4 bots, 1280×720, **SwiftShader CPU rendering on 2 cores**:

| Quality | Avg FPS (6 samples, run 1) | Run 2 |
| --- | --- | --- |
| Low | 22.0 | 23.0 |
| Medium | 17.0 | 19.8 |
| High | 14.7 | 12.7 |
| Ultra | 11.0 | 10.2 |

These numbers only show that the presets scale cost in the expected order. They say **nothing** about real devices
with a GPU; 60 FPS (desktop) / 30 FPS (mobile) targets were **not measured** and are not claimed.

## Not verified here (honest list)

- **Real GPU / phone performance** — only SwiftShader in a container; use the in-game FPS counter (Settings → Show FPS).
- **Real players' experience of the balance** — the balance report comes from bots.
- **Audio** — sounds/music are procedural Web Audio; the E2E browsers run muted, nobody listened to them here.
- **Windows, Safari, Firefox, real phones** — Chromium + device emulation only.
- **Real-world latency** — prediction/reconciliation tested on localhost.
- **R rotation in E2E** depends on the randomly drawn attack type in that run (single/cross cannot rotate); rotation
  itself is covered by unit and integration tests.
