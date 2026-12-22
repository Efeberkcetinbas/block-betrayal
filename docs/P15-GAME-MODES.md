# P15 — Multiverse Game Modes Update

Nine game modes on the one existing engine. Classic is unchanged (same rules, same seeded results, same balance);
no accounts, database, payments, new items, new maps or video. Every number below comes from automated tests or
bot simulations on the real engine — **bots and automated browsers, not players**; rendering numbers are
SwiftShader (CPU), not GPU; sounds were measured offline, **not listened to**.

## Status

| Mode | Playable | Players | Online / practice / Lab | Notes |
| --- | --- | --- | --- | --- |
| Classic | ✅ | 2–10 | ✅ / ✅ / ✅ | unchanged; Quick Play stays Classic |
| Chaos | ✅ | 5–10 | ✅ / ✅ / ✅ | 1–3 hidden destroyers |
| Brawl Royale | ✅ | 2–10 | ✅ / ✅ / ✅ | single / Bo3 / Bo5, 15 / 20 / 30 s bouts |
| Team Betrayal | ✅ | 2v2–5v5 | ✅ / ✅ / ✅ | Red / Blue |
| Speed | ✅ | 2–10 | ✅ / ✅ / ✅ | own tempo config |
| Power-Up | ✅ | 2–10 | ✅ / ✅ / ✅ | 5 powers |
| Random Madness | ✅ | 2–10 | ✅ / ✅ / ✅ | 13 round rules |
| Tournament | ✅ | 3–10 | ✅ / ✅ / ✅ | 3 / 5 / 10 / random length |
| Infection | ✅ | 3–10 | ✅ / ✅ / ✅ | 8 / 10 / 12 round limit |

All nine are finished, so no mode is behind the `ready: false` flag (the flag, the "coming soon" card and the
server's `MODE_UNAVAILABLE` refusal still exist and are tested). No fake matchmaking pool: Quick Play is Classic
only; the other modes are played by room code / invite link, with bots, or in practice.

## Commits

| Phase | Commit | Summary |
| --- | --- | --- |
| P15.0 | `e859671` | Classic baseline: seeded fingerprint test (10 matches), 3000-match bot baseline |
| P15.1 | `0ab38e0` | Mode registry + strategy hooks on the one GameEngine; protocol v2 |
| P15.2 | `1b9f227` | PLAY → mode screen (9 cards), mode-aware lobby |
| P15.4–7 | `d70dc1c`, `63d9bae` | Chaos, Brawl Royale, Team Betrayal, Speed: rules + tests, then presentation |
| P15.8/9/11 | `02c9b7c`, `f146131` | Power-Up, Random Madness, Infection: rules + tests, then presentation |
| P15.10 | `06241c6` | Tournament |
| P15.13 | `e962f6e` | Per-mode stats, 10 achievements, save v2, intro notice, podium |
| P15.12 | `6f5de70` | Mode-aware bots (public state only) |
| P15.20 | `662d19d` | Polish Lab mode tools |
| P15.16 | `bef56cd` | 250-match simulation for every mode × player count |
| P15.19 | `ca6022e` | Brawl patches on the wire, per-mode server cost, bench scenarios |
| P15.17/18 | `9b88890` | Host migration / reconnect tests, browser tests incl. phones |
| P15.13 | `a0f4675` | Tournament bonus proportional to the tournament length |
| P15.15 | `0683ec0` | Procedural sound cues per mode |
| P15.18 | `a4c7380` | PLAY card fits short desktop windows; mode screen at 7 sizes; test fixes |
| docs | this commit | This report, README, AGENTS.md, benchmark data |

The rules and the presentation of Waves 2 and 3 were committed as two commits per wave (rules + tests first,
presentation second) instead of one commit per mode, because the modes share the same engine hooks.

## Architecture (P15.1)

- `packages/shared/src/modes.ts` — `MODES` registry. A `ModeDef` has id, TR/EN name / short text / rules, icon,
  colour, min / max players, teams, individual (tournament-eligible), practice / bots, the settings it uses, HUD
  parts, maps and its reward policy — plus **policies** the engine reads: `destroyers` (`single | chaos | teams |
  infection`), `brawls` (`normal | team | off | only`), `powers`, `modifiers`. `ready` gates unfinished modes.
- `GameEngine` keeps one phase timer and one flow; `this.rules = MODES[matchMode]` selects the hooks
  (`drawDestroyers`, `sharedAttackCap`, `respawnInfected`, `grantPowers`, `matchOver`, `winningSide`,
  brawl policy, `ms(phase)` for Speed). Classic takes exactly the old code paths: no extra RNG draws, no new payload
  fields — guarded by the seeded fingerprint test (`classicRegression.test.ts`).
- Numbers live in `GameBalanceConfig.modes` (`chaos`, `speed`, `brawlRoyale`, `team`, `powerup`, `madness`,
  `tournament`, `infection`); pure rule helpers in `powers.ts`, `modifiers.ts`, `tournament.ts`, `modeRewards.ts`.
- Mode selection is server-authoritative: `createRoom` / `updateSettings` validate the mode (Zod + `validateNewRoom`),
  only the host, only in the lobby; the start checks player counts / teams. Old saves and old room configs without a
  `mode` are Classic; the client sends no `mode` field for Classic.
- **Protocol:** clients send `v=2` in the Socket.IO handshake; `/health` reports `protocol` and `modes`. A pre-P15
  client can still play Classic but is refused from other modes with `CLIENT_OUTDATED` (tested).

## Rules per mode

**Classic** — unchanged.

**Chaos (5–10)** — hidden destroyers by alive count from `modes.chaos.destroyersByAlive`: 1 at 2–4, 2 at 5–7, 3 at
8–10. Always different players, drawn with the existing weighted fair pick; each destroyer learns only its own role
and target — not the others. Each sets an independent target; all targets are applied together at the one server
break as a union: a block is destroyed once, a victim falls once. Credit: one destroyer whose attack alone was needed
gets the kill (and its kill effect); overlapping / ambiguous → no credit, standard effect, never a random player.
A shared destruction budget (`maxBlocksShare` 0.16 of the board per round) caps every destroyer's attack size; the
public state shows only how many destroyers there are (role card + HUD), never who. First-round wipe-outs: measured
0.0 % in every Chaos player count (table below).

**Brawl Royale (2–10)** — no secret phase: everyone starts on one island (3×3 blocks under 6 fighters, 5×5 from 6;
presentation scale only, hitboxes unchanged), 3 s countdown, then the existing Block Brawl (SPACE / PUSH, same
15/s press cap for keyboard and touch). Ring stage until two are left, then the duel. Series single / best of 3 /
best of 5, computed on the server; every bout scored once, one game-over, one reward. Bout length 15 / 20 / 30 s.
Ties at time-out: the decisive rule (most valid presses, then the server's announced draw) — bots: 0 % draws.

**Team Betrayal (2v2–5v5)** — lobby: Red / Blue columns, pick a side (`team:set`, full team refused), host balance
or Random Teams (`team:auto`), uneven teams block the start with a reason, bots fill the missing seats. Play: one
hidden destroyer per team while both teams have ≥ 2 alive, otherwise one fair single destroyer; roles are secret
even from teammates; teammates' positions are never sent during the secret movement. Team colours appear on rings
from the reveal on. Hitting a teammate gives no reward, no kill credit and no progress (`kills.friendly`). A team
wins when every opponent is out — its eliminated members share the win; both last teams out together = draw.
Team brawl: teammates stranded together never fight each other; opponents on one block do. Team ceremony: team name
and colour, survivors, MVP, stats, several characters on the stage (camera frames all of them), before the results.

**Speed** — own config (`modes.speed`): secret movement 5 / 6 / 7 s by alive count, freeze 0.45 s, reveal 0.65 s,
shorter result phases, sudden death earlier (after 3 stalled rounds / 100 s / round 9), match cap 240 s, shorter
brawls (15 s duel). Classic's timings are untouched. Per-round visual effects are reset at each round start.

**Power-Up** — everyone starts with one power; everyone alive without one gets a new one every 2 rounds (same chance
for all). Single use, known only to its owner (private state), never broadcast:

| Power | Effect | When |
| --- | --- | --- |
| Energy Boost | +60 % stamina at once | secret movement |
| Turbo Sprint | sprint 20 % faster for 2.5 s (still drains) | secret movement |
| Second Breath | sprint drains 60 % less for 4 s | secret movement |
| Phase Step | ~1.5-block dash in the walking direction; gaps and the map edge stop it (never over a hole) | secret movement |
| Repair Token | repairs an attack hole next to you (never shrink) | observation phase |

The server validates every use (round, phase, ownership, seq window; `NO_POWER`, `POWER_ACTIVE`, `INVALID_POWER`);
client prediction and server physics are identical (tested for every power). PC key **F**, mobile **POWER** button
between sprint (left) and joystick (right); the slot shows icon, name, single use and the active window. Not tied to
the shop or coins. (Power Reserve was optional and not added.)

**Random Madness** — the server draws one public rule per round at the round start (before anything else of the
round), shows it during observation and clears it when the round ends; never the same rule twice in a row; rules
that don't fit are filtered (players, shrink, attack mode, sudden death). Rules: SHORT TIMER (−3 s), LONG TIMER
(+4 s), DOUBLE DESTROYER (≥ 4 alive), FAST FEET (+20 %), LOW STAMINA (1.5 s), SUPER STAMINA (5 s), SINGLE STRIKE,
HEAVY STRIKE, EDGE DANGER, EDGE PROTECTION, EARLY SHRINK, POWER ROUND (a one-round power for all), BRAWL ROUND
(short brawls). Conflicting pairs are declared (only one rule per round is ever active). If the host turned Edge
Falling **OFF**, EDGE DANGER is excluded unless the host explicitly ticks the Madness override (non-blocking notice
in the lobby).

**Tournament (3–10)** — length 3 / 5 / 10 / random; the host picks the individual modes (Classic, Chaos, Brawl
Royale, Speed, Power-Up, Madness), the map and settings. All matches in the same room, 20 s between matches (the host
may start the next one earlier), no lobby return halfway. Points 15/12/10/8/6/5/4/3/2/1 computed on the server;
shared places get the average (no points created or lost); ties → wins → 2nd places → further places → co-champions.
Podium with gold / silver / bronze at the end. The roster is fixed at the start (late joiners watch; a player who
leaves keeps their points). **Not persistent:** a server restart ends a running tournament.

**Infection (3–10)** — one random patient zero; at most two infected attack in secret per round (the others wait);
a survivor who falls (attack, edge, shrink) turns infected — public at the round result — and respawns at the next
round start on a safe standing block (chosen by the server, never during the secret movement, no position leak).
Infected bots and players cannot farm: an infected player who falls just waits for the next round; respawns earn
nothing; rewards once per match. Survivors win if one is still standing at the round limit (8 / 10 / 12); the
infected win when everyone is turned. Brawls are off (no individual Final Showdown decides a side).

## Settings (P15.14)

Mode, max players, map, Edge Falling, bots, and per-mode settings (team size, series, bout length, Infection
rounds, Madness edge override, tournament length / modes). Settings a mode doesn't use are shown disabled with the
reason. Only the host changes the mode, only in the lobby (`NOT_HOST`, `WRONG_PHASE`). Invite links open the room in
its mode; the lobby shows the mode, its rules and the teams. Quick Rematch keeps mode and settings. A running
tournament refuses lobby / rematch actions (`TOURNAMENT_RUNNING`). Host migration keeps the mode and settings
(tested).

## Durations and balance — bot simulation (P15.16)

15 900 bot matches on the real engine, 250 per mode × player count (Tournament: 50 three-match tournaments per
count). Full table: [P15-SIMULATION.md](P15-SIMULATION.md); raw data `docs/perf/p15-sim.json`. The durations on the
mode cards come from these runs (`modeEstimates.ts`, P25–P75).

| Mode | Median match length | Draws | Wipe-out in round 1 | Coins / min* |
| --- | --- | --- | --- | --- |
| Classic 2 → 10 | 1:13 → 4:34 | 2.0–6.0 % | 0 % | 120 → 22 |
| Chaos 5 → 10 | 2:39 → 3:57 | 3.2–5.2 % | 0 % | 37 → 23 |
| Brawl Royale 2 → 10 | 0:23 → 0:26 | 0 % | — | 45 → 25 |
| Team 2v2 → 5v5 | 2:12 → 4:13 | 3.2–12.8 % | 0 % | 49 → 34 |
| Speed 2 → 10 | 0:42 → 2:30 | 1.2–6.8 % | 0 % | 63 → 33 |
| Power-Up 2 → 10 | 1:13 → 4:20 | 0.4–5.6 % | 0 % | 50 → 23 |
| Random Madness 2 → 10 | 0:53 → 4:07 | 0.8–5.6 % | 0 % | 52 → 23 |
| Tournament (3 matches) 3 / 6 / 10 | 5:54 / 9:07 / 12:05 | 0–4 % | 0 % | 44 / 44 / 32 |
| Infection 3 → 10 | 1:37 → 3:06 | 0 % | 0 % | 73 → 42 |

\* online, before the practice multiplier / daily cap, average of all players. Classic's coin values are unchanged;
other modes scale their match lines by `mul × min(1, length / fullRewardSec)` (Brawl Royale 0.8 / 75 s, Speed 0.9 /
75 s, Team / Power-Up / Infection 1 / 120 s, Madness 1 / 100 s, Chaos / Tournament 1 / 90 s), so a short mode never
earns faster per minute than Classic at the same player count. The tournament finale bonus (300 / 180 / 120 / 60
coins for 1st / 2nd / 3rd / others) is scaled by the tournament length (`total / 10`) and paid once per tournament.

Findings, reported and **not auto-tuned** (bots are not players):
- **Speed with 8–10 players** runs 2:14–2:30 (median), above the 1–2 min target; 2–7 players are within it.
- **Infection side balance** depends strongly on the player count: infected win 72 % at 3 players, 47 % at 4,
  12 % at 10 (survivors 88 %). Bots don't hunt as people would; this needs real play-tests before tuning
  (`maxAttackers`, round limits).
- **Team Betrayal 5v5** showed Red 41.6 % vs Blue 56.8 % in the 250-match run; 600 more matches on fresh seeds gave
  Red 297 vs Blue 272 wins — no structural side advantage, it was sampling noise.
- **Team draws** (both last teams out together) are 7–13 % for 2v2–4v4 with bots.
- **Brawl Royale bots** almost always reach the bout time-out (fixed press rates); seat order is fair (±5 pts).
- **Power-Up:** players who used a power win slightly more often (e.g. 8 players: 13.0 % vs 9.5 %), no runaway.

Classic: the P15.0 baseline (`docs/perf/p15-baseline-classic-sim.md`, 3000 matches) was re-run after every engine
change and after the bot changes — byte-identical except wall time. The 10-match seeded fingerprint is unchanged.

## Bots (P15.12)

Bots still decide only from `botViewFromPublic()` (the public broadcast): per mode they weigh public facts — the
public destroyer count (more destroyers → spread out more), the announced Madness speed, the public infected flag
(survivors keep away from the infected) — and use powers / repairs by simple rules. Difficulty changes behaviour,
never the rules (tested: same destroyer counts and timings for easy and hard). Brawl Royale bots have ±25 % press
rate variance so bouts are decided.

## Rewards, stats, achievements (P15.13)

Demo save v2 (safe migration from v1: coins, inventory, quests, presets and stats kept) with per-mode stats:
matches, wins, losses, eliminations, best place / rounds, brawl / team / tournament / infection / survivor wins.
10 achievements, no new items: Chaos Survivor, Brawl Champion, Team Player, Speed Master, Power Master, Madness
Survivor, Tournament Champion, Last Survivor, Infection Master, Multiverse Champion. Every reward is applied once per
match key; the tournament bonus once per tournament key; Brawl Royale series = one reward; Infection respawns earn
nothing; friendly kills never count. Local demo economy only — not a secure economy, no real ownership checks.

## Presentation, sound (P15.15)

Mode colour + icon on the cards, lobby, HUD strip and intro notice; Chaos attack groups outlined per destroyer at
DANGER (colours only, no names); team rings (from the reveal), infected rings, Brawl Royale arena framing, Madness
rule banner in the role card, power slot, championship podium. The 81 kill effects keep the P14 attribution rules
(multi-attack ambiguity → standard effect). The 12 victory ceremonies: team / infection wins use a cast stage with
several characters. Reduced Motion / Reduce Flashing are respected by the new banners.

Sound: procedural cues on the existing mixer — a short signature motif per mode at the match intro, a rule sting
when Madness announces its rule, an infection sting at a public conversion, and a power zap that plays only on the
user's own device (never for others — same rule as the destroyer's target sound). **Measured offline only** (peak,
RMS, clipping — `tests/e2e/audio.spec.ts`), not listened to.

## Security (P15.17)

Tested with real Socket.IO clients (`tests/integration/modes.test.ts`) and on the engine:
- several destroyers: each learns only its own role and target; everybody gets the same public state; only the
  count is public; no `killerId` on ambiguous kills;
- teams: teammates' positions are never sent during the secret movement; team switch after the start refused
  (also through a reconnect);
- powers: only the owner learns its power; fake / repeated / wrong-round uses refused; a use is never broadcast;
  a reconnect does not refill a power;
- invalid mode settings and unknown modes refused (`BAD_PAYLOAD`, `MODE_UNAVAILABLE`); mode change only by the host,
  only in the lobby;
- no duplicate elimination or reward with overlapping attacks; tournament points only from the server (clients have
  no scoring event); lobby / rematch can't break a running tournament;
- infection: conversions public at the round result, attackers secret, respawn only at the round start;
- disconnect / reconnect / host migration keep mode, team, role and power; an old client can't join a non-Classic
  room (`CLIENT_OUTDATED`).

## Mobile (P15.18)

Playwright, emulated (not real phones): the mode screen at the 7 target sizes (360×800, 390×844, 412×915,
844×390, 915×412, 1280×720, 1920×1080) — every card, rules and the create / practice buttons fit without sideways
scrolling; the Team lobby panel fits. Power-Up at 390×844 and 844×390: POWER, SPRINT (left) and the joystick
(right) are on screen and don't overlap.

## Performance (P15.19)

Server (real engine, real CPU time, `docs/perf/server-p15.txt`, 10 matches × 10 players each): simulation tick
avg 0.03–0.07 ms (budget 50 ms) in every mode. Bytes per client on the wire:

| Mode (10 players) | Public B/msg | B/s per client |
| --- | --- | --- |
| Classic | 4262 | 2191 |
| Chaos | 4208 | 2160 |
| Team 5v5 | 4495 | 2346 |
| Speed | 4284 | 3178 (2909 with patches) |
| Power-Up | 4323 | 2312 |
| Random Madness | 4245 | 2144 |
| Infection | 4253 | 1965 |
| Tournament | 5822 | 2870 |
| Brawl Royale | 4915 | 21 386 → **9 416 with patches** |

Brawl Royale is one long brawl, and a brawl broadcasts up to 5 times a second. New in P15.19: during a running
brawl the server sends P15 clients only the changed fields / players (`room:patch`); the client rebuilds the exact
full state (unit test over 5 seeded series; network test: a P15 client's rebuilt states deep-equal an old client's
full states; a late spectator starts with a full state). Old clients, newcomers and sockets that just got a direct
full state still get full states. The tournament adds ~1.6 KB per message (standings) — kept, as the HUD needs it.

Client (SwiftShader = CPU rendering in headless Chromium, 1280×720, medium; `docs/perf/bench-p15.json`). Absolute
numbers are CPU-rendering numbers of a shared 2-core sandbox (the same P14 build measured 30.8 fps in P14's run and
19.3 fps today) — **not GPU or phone numbers**.

| Scenario (10 players) | avg fps | 1 % low | draw calls (max) | triangles (max) |
| --- | --- | --- | --- | --- |
| Classic secret movement | 12.0 | 6.7 | 23 | 3 606 |
| Chaos secret movement | 16.9 | 7.5 | 13 | 7 984 |
| Chaos break (3 attacks + kill effects) | 7.6 | 5.0 | 85 | 14 260 |
| Brawl Royale 10 (pressing) | 7.2 | 4.3 | 74 | 8 542 |
| Team 5v5 secret movement | 13.1 | 7.5 | 18 | 10 796 |
| Team 5v5 break | 5.6 | 2.7 | 108 | 18 308 |
| Speed / Power-Up / Madness / Infection movement | 10.2 / 16.1 / 15.3 / 15.1 | 4 / 10 / 12 / 8 | 84 / 15 / 13 / 15 | — |
| Lab multi-kill (5 kill effects) | 7.2 | 4.0 | 99 | 15 132 |
| Lab 10-player brawl | 9.1 | 5.5 | 81 | 13 724 |

Practice picks a random world, so the scenarios above ran on different worlds (different sea / particles) and are
not comparable with each other or with P14's file. **Before / after for Classic** was therefore measured as an A/B
on the same machine with the same fixed map, alternating the P14 (`11cf7ec`) and P15 production builds
(`docs/perf/ab-p14-p15-classic.txt`): identical draw calls (13) and triangles; 20.7 vs 18.8 fps on Grass, 19.6 vs
20.3 fps on Lava — within the machine's run-to-run noise, no measurable change.

10-match tournament (Lab, fast-forwarded local engine, low quality; after each match): geometries 50 → 61–64 →
70 at the final podium, textures 2–3, shader programs 22–23, JS heap 17–28 MB with no upward trend — no leak across
matches. GPU memory cannot be measured in this sandbox (no real GPU).

## Polish Lab (P15.20)

Dev / test builds only (`LAB_ENABLED`; `scripts/check-no-lab.mjs` passes on the production build). Real local
matches of every mode with ×1 / ×3 / ×6 fast-forward; scenarios: Chaos 10 (three attacks + kill effects), Team 5v5
→ team victory, Team 2v2, Brawl Royale 10, Brawl Royale best of 3, Speed 10, Power-Up 6, Madness 6, Tournament 3 ×
Brawl Royale → podium, Tournament 10 matches, Infection 8 (conversions + respawns); give-a-power and force-the-rule
tools; mode strip and power slot in the Lab; FPS / draw calls in the existing stats.

## Tests

- **Vitest: 438 / 438** (46 files; was 374 before P15): mode registry, Chaos, Brawl Royale, Team, Speed, Power-Up,
  Madness, Infection, Tournament scoring and flow, rewards / save migration, bots per mode, room patches, the Classic
  fingerprint — plus **13 real-client network tests** for the modes (`tests/integration/modes.test.ts`, several real
  Socket.IO clients per test: settings validation, old-protocol client, Chaos with 8 clients, teams, Brawl Royale,
  powers, Madness, Infection, tournament, host migration, reconnect, brawl patches vs an old client, late spectator).
- **Playwright: 56 tests** + 22 opt-in (bench / audit / profile, skipped without `BB_BENCH` / `BB_AUDIT` /
  `BB_PROFILE`); was 44. New: `tests/e2e/modes.spec.ts` (12): mode screen + a practice match in each of the 9 modes,
  online Team Betrayal lobby with **two independent browsers**, phone 390×844 / 844×390 Power-Up controls, mode screen
  at the 7 sizes, Lab scenarios; the audio check now also measures the 12 mode cues.
  Full run: 46 passed, 3 failed → fixed: (1) a real UI regression — at 960×600 the new PLAY button pushed PRACTICE
  under the footer (found by the P14 leak test; fixed in `a4c7380`); (2) a race in the ceremony test on a slow machine
  (it waited forever for the other browser's ceremony after it had already ended; the check that it was shown before
  the results is kept); (3) the Studio test still expected demo save v1. The affected groups (modes, audio,
  stability, layout, ceremony, Studio — 26 tests) then passed in one run. The complete suite in one go is CI's run.
- Bot simulations: 15 900 mode matches (P15-SIMULATION.md) + the 3000-match Classic baseline (identical).
- Multiplayer means real Socket.IO clients or independent browser contexts; none of it is a test with people.

## Release verification

- Pushed to `main` (`bb19211` for the game, then this documentation commit). GitHub Pages and Render deployed
  `bb19211` (GitHub deployment statuses: both `success`). Live `/health`: `commit: bb19211`, `protocol: 2`, all nine
  modes.
- Live check on the published site (built-in browser, two independent tabs = two real clients): a Team Betrayal
  2v2 room created on the Render server, joined by its invite link from the second tab (red / blue columns), filled
  with bots, started: both clients got their own role card (one hidden destroyer per team), the team HUD
  (RED 2/2 · BLUE 2/2), the secret movement and the freeze — no client errors. Not a full match, and not on a phone.
- CI for `bb19211`: unit / build job ✅; Playwright job: 55 passed, 1 failed in both attempts — the Low-vs-Ultra
  effects test (`effects.spec.ts`): once its 20 s wait missed the short round-result phase, once the two browsers
  rendered the same banner 1.8 s apart. The test passes locally (6 / 6) and a same-machine A/B of the Ultra
  destruction phase shows no difference between P14 and P15 (`docs/perf/ab-p14-p15-classic.txt`): a slow,
  software-rendered Ultra page on the CI runner. The round result is now recorded the moment it renders (like the
  banners already were) instead of being polled; the 1.5 s banner tolerance is unchanged. Re-run of the same job: **55 passed + 1 flaky (the same test,
  green on its retry)**. The same test was already flaky / failing on earlier CI runs of P14 (runs `50911461145`,
  `50907614474`, `50894988022`), so this is not new in P15; it is still a flaky test on the CI runner.
- Deploy window: during the minutes in which Pages and Render are on different versions, Classic keeps working in
  both directions (an old client sends no `v`; a new client sends no `mode` field for Classic); other modes need both
  sides on P15.

## Not done / not verified

- No real players, phones or GPUs: all checks are bots, emulated viewports and SwiftShader.
- Sounds were not listened to (offline measurements only).
- Tournaments live in server memory: a server restart / Render redeploy ends a running tournament.
- The demo economy is local (`localStorage`) — no real ownership verification.
- Known since P13: a destroyer's signature costume can still hint who attacked (cosmetic inference); P15 adds no
  new hint (Chaos groups are colours, not names).
- Balance of Infection (by player count) and Speed (8–10 players) is reported, not tuned — needs play-tests.
- Render runs on the free plan (cold starts).
