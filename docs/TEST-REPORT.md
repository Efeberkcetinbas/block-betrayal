# Test report

Run date: 2026-12-20 (Emerald Druid; Kill Effects & Victory Ceremony) · earlier sections 2026-12-14/15 · Node 22 · Linux container (2 CPU cores, no GPU) · Chromium (Playwright, SwiftShader software WebGL).

## Emerald Druid (character costume + signature kill effect)

Run date: 2026-12-20 · same machine (2 CPU cores, no GPU, SwiftShader). Scripted browsers / test clients, not players.

| Step | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✅ exit 0 |
| Unit + integration | `npm test` (Vitest) | ✅ **326 / 326** (29 files; 317 before + 9 new) |
| Production build | `npm run build` + `scripts/check-no-lab.mjs` | ✅ no Lab code; Emerald Spirit in its own lazy chunk (`signature-*.js`); `index` 592 KB (585 KB before) |
| E2E full run | `npm run test:e2e` (35 tests; 3 opt-in profile tests skipped by design) | ✅ **32 / 32** in one full run (23.4 min), no reruns |

New coverage: catalog / ownership (costume sold and granting the effect, effect never sold alone, price 0, repair of
older saves), `equip` rules (auto-equip with the standard effect, chosen effect kept, standard back when the costume
comes off), network form (public look shows the costume, never the kill effect), **real sockets**: 4 clients wear the
druid, every client sees the costume in every public look, the druid destroyer's two victims get `elimFx.emerald_spirit`
on every client with no killer named; the effect engine runs the new effect start to finish within its material share
(budget test), the Lab plays all 81 effects; **browser**: the druid is found in the Studio, previewed (hand auras
mounted, kill preview plays), bought, saved, kept after reload, and a second browser renders it in a real online match.

Videos (filmed frame by frame on a virtual clock in the dev build, 1280×720 / 30 fps, H.264):
`BlockBetrayal_Video1_ZumrutDruid_KarakterSecimi.mp4` (28 s) and `BlockBetrayal_Video2_ZumrutDruid_BuyuIleYokEtme.mp4`
(25.6 s). Software-rendered: they show the look, not real GPU performance.

## Kill Effects & Victory Ceremony fix

Run date: 2026-12-20 · same machine (2 CPU cores, no GPU, SwiftShader). Bot / scripted browser tests are not player tests;
software-rendered numbers are not GPU performance.

| Step | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✅ exit 0 |
| Unit + integration | `npm test` (Vitest) | ✅ **317 / 317** (28 files; 305 before + 12 new) |
| Production build | `npm run build` + `scripts/check-no-lab.mjs` | ✅, no Polish Lab code in the production bundle; `index` 585 KB (571 KB before) |
| E2E full run | `npm run test:e2e` (34 tests, 3 opt-in profile tests skipped by design) | **30 / 31** on the final full run (23 min). The one failure was the two-phone mobile test: the 1st round's secret phase ran out while the test was tapping (the attack type changed between two reads; untouched code, timing under load) → `mobile.spec.ts` rerun 2/2 ✅. An earlier full run found 2 real problems, both fixed and rerun: the Lab's "all 12 ceremonies" loop stopped itself after the first one (shared stop flag), and the name-tag page error below |

New coverage:
- **Kill attribution (engine + real sockets):** the destroyer's effect on every victim of one attack, identical on every client with the
  same seed and break time, no `killerId` in public attack kills; the victim's own effect never used (10 clients with 10 different
  kill effects); self-hit → standard fall for all victims of that attack; edge fall / shrink → standard; Final Showdown → the
  winner's effect on the loser; 3+ Block Brawl → winner's effect only for DUEL-stage eliminations, ring stage / random draw /
  forfeit → standard; public looks never contain the kill effect; `gameOver.kills` log.
- **Ceremony:** shared timings for all 12 victories (4.3–5.3 s, cap 5.7 s); the server refuses the host's rematch / lobby and emotes
  with `CEREMONY_RUNNING` until the window ends, then the rematch works; a draw has no ceremony; **two real browsers**: both see the
  ceremony before the results, a local Skip opens only that player's results, the other keeps watching, the rematch is held until
  the server window ends.
- **Polish Lab e2e:** all 12 victories played as full ceremonies → results (results never before the end, banner seen, no errors),
  kill scenarios attack / self-hit / edge / stress, all 80 kill effects on 3 victims each in the real game scene.
- **Shop e2e:** "Kill Effects" / "Rakip Yok Etme Efektleri" category, rival-centred EN/TR descriptions, attacker + target preview that
  plays and replays; existing demo saves keep owned / equipped kill effects and presets (no migration needed: ids unchanged).

Bug found and fixed during this run: when the **local player was eliminated**, React 19 could fail to unmount that player's
name tag (drei `<Html>` renders each tag through its own React root; the deferred unmount removed a node that was already gone →
`removeChild` page error). Found by the new Lab self-hit scenario. Name tags are now plain DOM positioned by the avatar's frame
loop (same markup, classes, centring and depth order), which removes the separate roots altogether.

## Party Royale demo P2–P9 (cosmetics, shop, 80 effects, progression)

Run date: 2026-12-15 · same machine (2 CPU cores, no GPU, SwiftShader). Bot / scripted browser tests are not player tests;
software-rendered numbers are not GPU performance.

| Step | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✅ exit 0 |
| Unit + integration | `npm test` (Vitest) | ✅ **305 / 305** (26 files; 159 before P2). In the first full run the 10-client cosmetics match exceeded its 90 s wait under load → wait raised to 200 s (match length is random), file rerun 2/2 ✅, full rerun 305/305 ✅ |
| Production build | `npm run build` + `scripts/check-no-lab.mjs` | ✅, no Polish Lab code in the production bundle |
| E2E full run | `npm run test:e2e` (32 tests, 3 opt-in profile tests skipped by design) | **26 / 29** on the full run. Fixed and rerun: both landscape-phone mobile tests (real bug: on a 915×412 phone the new home footer covered the Practice button → short-landscape layout), the 2-browser round test (FREEZE banner polled → recorded in-page, same fix as the reveal test). Reruns: mobile + multiplayer + UI specs 9/10, the remaining ten-browser test fixed (20 s secret phase; ten pages are read one after another), rerun ✅; Party Royale spec 5/5 ✅; Lab Party Royale test ✅ |
| All 80 personal effects in the real game scene | e2e `lab › Party Royale tools` | ✅ 80/80 played on 3 dummies each, no page errors; also 5 dummies with 5 different effects on one row of breaking blocks |

New coverage: demo save / migrations / corrupt data, repositories (atomic transactions, no negative balance, no double
purchase), shop + bundles, catalog + loadout validation, server cosmetic validation with **10 real socket clients with
10 different looks in one match** (plus invalid / malicious payloads), emotes (rate limit, phases), personal effects
(lazy chunks, 80 distinct timelines + 80 distinct sound recipes, finite audio values, **material budget: a full
concurrent budget of any effect never falls back**), motion tables, rewards (dedupe by server match key, caps, practice
daily cap, levels paid once, quests claim once, achievements once, purchases), e2e: studio presets, corrupt save,
in-match personal effects, shop purchase + reload, a bot match → reward screen → missions → achievements → profile.

Bugs found and fixed during P6–P9: defeat music used a fractional scale index (NaN frequency → page error whenever you
lost a match; pre-existing); `toy_blocks` (10 materials) and `wormhole` (6) could exhaust the pooled materials when
several players used them → classic fall; re-keying avatars per match made React 19 + drei `<Html>` throw a
`removeChild` error on the first rematch (pre-existing key) → avatars stay mounted and reset per match.

Bundle (production, minified): `index` 571 KB (545 KB after P4), `three` 704 KB, `r3f` 432 KB; on demand: effect chunks
10–23 KB each (4), Studio / Shop / Locker / Missions / Profile 4–8 KB each.

## Party Royale P1 — Block Brawl (2–10 players)

| Step | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **159 / 159** (19 files; 142 before + 17 new). 10-client + showdown integration files repeated 3× extra: 3/3 |
| Production build + no Lab | `npm run build`, `scripts/check-no-lab.mjs` | ✅ |
| E2E | `npm run test:e2e` (Playwright) | **22 / 23 on the full run** (3 opt-in profile tests skipped by design). The failure was the existing `lab › reveal sequence…` test missing the 450 ms freeze flash while the 2-core machine ran the whole suite; rerun alone 4/4 ✅, unchanged code path. The 2 new Block Brawl e2e tests passed 2/2 twice each. Reported as a load-related flake, not fixed. |
| Bot simulation | 3000 matches before (`e01b483`) vs after | ✅ → [perf/sim-compare-brawl.md](perf/sim-compare-brawl.md) |
| Brawl model simulation | `tools/brawl-sim.ts`, 28 000 brawls (2–10 fighters, final/local, mixed/equal pressers) | ✅ → [perf/brawl-sim.md](perf/brawl-sim.md) |

The **10 real clients** are Socket.IO test clients in one process against the real server (`tests/integration/brawl.test.ts`), not
people and not 10 browsers. They prove synchronisation, validation and flow.

| Requirement | Test |
| --- | --- |
| Layouts 2 / 3 / 4 / 5+ evenly spaced, no overlap with the visual scale; equal starts (normalized progress) | `unit brawl › layouts` (2–10) |
| Same press gate as the duel (cap, seq, phase, fighters only, no presses when out) | `unit brawl › same press gate…` |
| Push by deficit, push-off before the first interval | `unit brawl › ring stage…` |
| Weakest per interval; ties → totals → tie-break window → announced server draw | `unit brawl › every interval…`, e2e `lab › local ×4 tie preset` |
| Switch to the existing duel at 2 | `unit brawl › two left…`, e2e `lab › Block Brawl 6 fighters` |
| Time-out rules (final tie = draw, local tie → tie-break → draw, ring → best presser) | `unit brawl › time-out…` |
| 2–10 fighters always terminate with one winner (or a final draw) | `unit brawl › 2–10 fighters…` |
| Forfeit | `unit brawl › a fighter who leaves…`, `engine › Edge Falling OFF… disconnect forfeits` |
| Final brawl with 10 players, unique places in the ranking | `engine › 10 players stranded…`, **integration › 10 real clients final brawl** |
| Local brawl, survivor stays, normal rounds continue | `engine › local brawl…` |
| Parallel local brawls, unique ids, no re-lock, presses into another brawl refused | `engine › two stranded groups…`, **integration › parallel local brawls (4+3+2, 1 elsewhere)** |
| Local brawls only after ROUND_RESULT (attack not cancelled) | `engine › local brawls are evaluated after the round result…` |
| Edge Falling OFF still allows push-offs | `engine › Edge Falling OFF…` |
| Existing 2-player Final Showdown unchanged over the network | `integration showdown` (migrated to `{brawl, seq}`), e2e `lab › Final Showdown…` (desktop + phone) |

Tests changed because the rule changed (rewritten, none deleted): `showdown.test › scenario 5` (three on one isolated
island was "normal play", is now a 3-player FINAL brawl as specified), forfeit test (FINAL_RESULT before GAME_OVER),
movement-end test (rebuilt so the third player walks off: final brawl, no destruction), integration showdown/flexible
(`state.showdown` → `state.brawls`, `{duel}` → `{brawl}`).

## Update 2 — Final Showdown trigger & Flexible Attack System

| Step | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **142 / 142** (17 files; 120 before + 22 new/changed) |
| Production build + no Lab | `npm run build`, `scripts/check-no-lab.mjs` | ✅ |
| E2E | `npm run test:e2e` (Playwright) | ✅ **21 / 21** on the final full run (3 opt-in profile tests skipped by design). The existing `effects › Low and Ultra…` test was **flaky**: it polled for a 1-second banner and on a slow software-rendered page could step over it and catch the next round's banner. Proven pre-existing: with the round logged, it failed 4/8 on the previous release (2edbea0) and 2/8 on this update, always exactly one round apart (it also failed in CI for this push). Fixed in the test (every banner is recorded in the page with a MutationObserver and the first ones are compared): 8/8. |
| Bot simulation | 3000 matches, previous release vs this update | ✅ → [perf/sim-compare-flex.md](perf/sim-compare-flex.md) |

Tests changed because they encoded the old rules this update replaces (each rewritten to the new rule, none deleted
without replacement): `rules.test › flexible targets…` (cross overhanging a corner and a double next to a hole are now
valid), `targeting.test` (isolated block = 1-block double; "exact size" → "≤ count, largest possible, client == server";
"type fallback" → "no fallback needed"), `rounds.test › target rules` (anchor 16 is now INVALID_TARGET instead of
BAD_PAYLOAD, 17 is BAD_PAYLOAD), `rules.test › sudden death…` (asserted "never single" although the 2-player sudden-death
table allows single; it only passed by RNG path — now checks the applicable weight table), Lab e2e (1 or 2 blocks).

| Requirement | Test |
| --- | --- |
| Last block, two players → showdown | `unit showdown › scenario 1`, original engine tests |
| Isolated block while other blocks exist → showdown on that block | `unit › scenario 2`, `integration flexible › two players on an isolated block…` (3 clients, same cell, same phase end) |
| Reachable neighbour (orthogonal or diagonal) → no showdown | `unit › scenario 3` (5 neighbour positions) |
| Two players on different islands → normal | `unit › scenario 4` |
| Three on one island → normal | `unit › scenario 5` |
| Checked before the pending attack | `unit › checked when the secret movement ends…` (third player walks off: duel, no destruction) |
| Edge Falling OFF → still pushed off | `unit › Edge Falling OFF…` |
| Once per match | `unit › starts at most once per match` |
| Multiplayer phase sync | `integration flexible` (3 clients) + existing `integration showdown` (4 clients) |
| Double → 1 block, triple → 1 / 2, cross 5 → 2 remaining, square / cross every count, isolated block, partially destroyed area, voluntary fewer | `unit targeting › Flexible Attack System` (examples 1–5), `integration flexible › triple strike…`, `› double strike on an isolated block…` |
| Capacity exceeded, duplicates, outside the shape, destroyed, off board, empty, > 5 cells, non-destroyer | `unit targeting › server rejects…`, `integration flexible › double strike…` |
| Client / server agreement | `unit targeting › client pick == server set…` (random boards × all shapes × every count), Lab e2e `data-server == data-draft` |
| Mouse + mobile targeting with capacity | `e2e lab › Lab tools…` (Z/X → 2, 1, 2, 3 blocks confirmed by the shared validation), `e2e mobile › two phones…` (− button), `e2e multiplayer › two browsers…` (Z / X) |
| 11 effects on the real cell list | `e2e lab › all 11 effects run on single and multi-block targets…`, effects consume `destruction.targets` (= the accepted cells) |
| Bots use flexible attacks | `unit flexbots` (double/triple/square/cross bots hit a player alone on an isolated block) |

Not verified: real phones / touch hardware (emulation only), real GPU, real internet latency, real players.

---

# Earlier report (Gameplay Refinement update)

Covers the **Gameplay Refinement & Final Showdown update** on top of the Polish, core-gameplay and movement updates.
Details: [GAMEPLAY-REFINEMENT.md](GAMEPLAY-REFINEMENT.md).

| Step | Command | Result |
| --- | --- | --- |
| Typecheck (shared, server, client) | `npm run typecheck` | ✅ exit 0 |
| Unit + multiplayer integration | `npm test` (Vitest) | ✅ **120 / 120** (15 files) — the previous 72 kept + 48 new; run after every phase |
| Production build + no Lab | `npm run build`, `scripts/check-no-lab.mjs` | ✅ |
| E2E | `npm run test:e2e` (Playwright) | ✅ **21 / 21** (previous 15 + 6 new; 3 opt-in profile tests skipped by design). The first full run had 2 failures, both test-side: an existing multiplayer test still expected `R` to change the chip without hovering (R now cycles the placements of the hovered block — test updated to hover first), and a new Lab test assumed 40 key presses fit into one second (bound now uses the measured time). Both re-run 2× green, then the whole suite again: 21/21. |
| Balance (bots only) | `npm run simulate` (3000 matches) + old/new on the fixed simulator | ✅ → [BALANCE-REPORT.md](BALANCE-REPORT.md) |
| Destroyer selection | `npx tsx tools/destroyer-sim.ts` (100 000 selections × 7 player counts) | ✅ → [DESTROYER-SELECTION.md](DESTROYER-SELECTION.md) |
| Performance | fixed-world A/B vs previous release, `npm run profile`, `npm run measure:server` | ✅ → [GAMEPLAY-REFINEMENT.md#performance](GAMEPLAY-REFINEMENT.md#performance) |

Multiplayer tests use **real socket.io clients** (Vitest) or **independent browser contexts** (Playwright). Lab tests
run the real shared code locally and are **not** counted as multiplayer tests. Bot simulations are not player tests.

## Gameplay Refinement → tests (new)

| Requirement | Test |
| --- | --- |
| Double: all 4 neighbour directions, any chosen block (not only the anchor), every orthogonal pair on 300 random boards (>10 000 pairs) accepted by the server | `unit targeting` (11 tests) |
| Exact block count, no partial shapes, corners / edges / islands / destroyed, all shapes, rotation cycling, fallback when nothing fits | `unit targeting`, `unit rules › partial placement → NOT_STANDING` |
| Client-valid target never rejected, UI not "set" without ack, mobile tap targeting | `e2e mobile › two phones online…` (multi-touch, `data-sync=ok`), `e2e lab › Lab tools…` (35 % blocks removed: never 1-cell double, never a rejection) |
| Edge Falling ON/OFF, slide along barrier, holes / destroyed / shrink still drop, prediction = server, locked after start | `unit edge` (6), `integration refinement` (ON/OFF with real clients, host lock), `e2e lab › Lab tools…` (walk-off) |
| Weighted destroyer: equal first weights, weight growth + cap, max 2 in a row (100 k draws, 2–10 players), not round-robin, eliminated excluded, reset per match, nothing leaked | `unit roles` (6) + `tools/destroyer-sim.ts` |
| Joystick dead zone / clamp / smooth ramp / sensitivity | `unit joystick` (3) |
| Mobile layout (joystick right, sprint left, large zone), stop on release / pointercancel / blur, sprint state, no overflow | `e2e mobile › landscape layout…`, `e2e ui › mobile viewport…` |
| Final Showdown trigger before destroyer / attack / limit draw; no destroyer, no targeting, no movement; positions, equal edge distance | `unit showdown › replaces the next round…`, `› …hard-limit draw is replaced…` |
| Press cap (keyboard = touch), duplicate / stale / wrong phase / non-duellist rejected, window order independence, latency fairness | `unit showdown` (duel model 7 tests), `integration showdown › everyone sees the same duel…` (macro of 60 presses capped) |
| Push-off immediate win, time-out winner, exact tie draw, never two winners, loser ranked correctly | `unit showdown` (engine), `integration showdown` (push-off + draw over the network) |
| Reconnect mid-duel (phase, time, counts, positions; clock never stops), forfeit after grace, spectators watch but cannot press | `integration showdown › reconnect…`, `unit showdown › a duellist who leaves…`, late-joiner spectator in `integration showdown` |
| SPACE once per press, holding / auto-repeat adds nothing, client cap, PUSH button one tap = one press, joystick/sprint hidden | `e2e lab › Final Showdown…` (2 tests) |
| Trails: every world, idle = 0, density grows with speed, never over the void, budget / cap per quality, toggle OFF = none, cleared at secret phase | `unit trails` (4), `e2e lab › world trails…` (6 worlds) |
| Regression: 10 independent clients, Low vs Ultra same server result, 11 effects / 22 plays clean | `integration rooms › ten real clients…`, `e2e multiplayer › ten browsers…`, `e2e effects › Low and Ultra…`, `e2e lab › all 11 effects…` (all kept) |

## Not verified here (honest list)

- **Real GPU / real phone performance and real touch hardware** — SwiftShader + Chromium device emulation only.
- **Macro / auto-clicker detection** — not possible; the server cap only limits the gain.
- **Real internet latency in the duel** — simulated latency (unit) + localhost.
- **Sound/music feel** — synthesized and exercised; test browsers are muted.
- **Real players' balance / fun** — bots only.
- **Windows, Safari, Firefox** — Chromium only.

---

# Previous report (Polish update)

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
