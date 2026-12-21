# P14 — Ultimate Quality Update

Scope: quality, not content. No new characters, effects, maps, modes, accounts, database or payments; item ids,
prices, rarities, ownership and saves unchanged. Every phase was tested and committed separately to `main`.

Method and honesty notes:
- All visual checks were done with automated browsers (headless Chromium, **SwiftShader = CPU rendering**) using a
  frame-exact virtual clock and contact sheets; nothing was played by real players, on a real GPU or on a real phone.
- Sound was **not listened to**. Audio changes are based on offline technical measurements only (peak / RMS /
  clipping / spectrum), reported separately from any claim about how it sounds.
- Performance numbers are SwiftShader numbers: only the before/after difference on the same machine means something,
  and the machine is shared, so single scenarios vary by ±20–30 % between runs. No GPU numbers are claimed.

## Commits

| Phase | Commit | Summary |
| --- | --- | --- |
| P14.0 | `b80510f` | Audit ([QUALITY-AUDIT.md](QUALITY-AUDIT.md)) + baseline benchmark of `ec76d0d` |
| P14.14 | `bdd171d` | Stability: GPU leak fix, context-loss recovery, error boundaries, logged fallbacks |
| P14.1 | `8a5bf3e` | Characters: 24 costumes reworked (Emerald Druid kept as the reference) |
| P14.2 | `eea2f6a` | Animations: foot-synced gait, pose blending, sprint start/stop, push, edge teeter |
| P14.3 | `9254797` | Kill effects: story beats, no instant pops |
| P14.4 | `a53fc79` | Block destruction: multi-block coordination, kill-aware density, crumbling rims |
| P14.5 | `1319025` | Victory ceremony: real staged props, distinct animations, closer camera |
| P14.6 | `f15c21f` | Block Brawl readability for 5–10 fighters, edge danger, own status |
| P14.7 | `125cfd3` | UI/UX: phone layouts, Studio zoom, less banner clutter, bigger board, results |
| P14.8 | `514a6a7` | Sound: offline measurements, kill-sound levelling, softer highs, safety clipper |
| P14.9 | `b330d43` | Game feel: survivors flinch at the break |
| P14.10 | `6a7b774` | Environment: clouds no longer look like play blocks |
| P14.11 | `f429556` | Layout tests at the 7 target sizes |
| P14.12 | `5576732`, `af8fe02` | Performance: look delta on the wire (join-order fix + raw-socket test), cloud triangles, no costume particles in crowded brawls, benchmark data |
| P14.13 | `bf465b1` | Adaptive graphics: Auto resolution (settings toggle) |
| P14.15 | `6127a7f` | Presentation security tests (aura flare, brawl layout, victory props, costume fields); costume glow off at Low |
| P14.16 | `ed3b489` | Polish Lab costume gallery (dev / test builds only) |
| docs | this file | Report, performance table, test summary |

## Characters (P14.1)

All 25 costumes reviewed in a 3-angle gallery; **24 reworked**, Emerald Druid unchanged (reference).
- New per-costume layers: self-lit **glow parts** (visors, cores, lava cracks, runes, neon strips; one cached merged
  geometry per costume, +1 draw call per costumed character, skipped at Low), **ambient particles** (embers, frost,
  wisps, motes, sparks, glints, shadow, dust, fumes; one instanced mesh per character, off at Low and in crowded
  brawls) and **costume idles** (pose only, never root motion).
- Silhouette work, e.g. Shadow Ninja (crossed straps, sash, katana, shadow wisps), Cyber Robot (glowing visor,
  energy core, antenna, servo-step idle), Astronaut (gold visor, chest panel, backpack), Golden Knight (layered
  pauldrons, tabard, plume, shield), Pirate Captain (tricorn, long coat, epaulettes, parrot), Secret Agent (long
  black coat, earpiece) vs Businessman (grey suit, tie, briefcase), Gladiator (manica, one big pauldron, crested
  grille helmet, shield, gladius), Fire Warrior (obsidian plates + lava cracks, flame crest), Ice Guardian (crystal
  core, frost cape), Phantom (tattered hem, glowing eyes, lantern, hover), Samurai (sashimono banner, menpo), Viking
  (fur mantle, plank shield, crossed arms), Stone Golem (moss, glowing rune cracks) and more.
- Tests: every costume builds, distinct shape fingerprints, only visual fields, idles bounded and without root motion.

## Animations (P14.2)

- **Foot sync**: leg cadence ω = π·v / (2·L·sin(amp)) → the planted foot moves at ground speed at every world speed
  and at a sprint (before: 70–87 % → visible sliding). Continuous leg swing (no cadence jump walk ↔ run); per
  walk-style leg gain.
- **Pose blending** (0.16 s, fall 0.1 s) for every pose / animation change (move, push, teeter, panic, fall, victory,
  emote, idle ↔ walk), also in the Studio and menus.
- Lean as a light spring (overshoot + settle), sprint-start burst, brake stance on hard stops; push with arms on the
  rival, braced back leg, upper-body lunge on each press; **teeter** at the edge (windmilling arms, leaning back).
- Visual only: position, speed, hitbox and timings come from the shared physics / server (tests).

## Effects

**Kill effects (P14.3)** — 81 reviewed; 15 reworked with a three-beat story (Confetti Party, Money Shower, Diamond
Rain, Ink Splash, Paint Explosion, Platinum Burst, Star Explosion, Water Splash, Smoke Clone, Ruby Shatter — no longer
a Crystal Break recolour —, Black Hole, Chicken Escape, Fairy Wings, Treasure Chest, Rainbow Burst); 10 instant
transformations got a 0.3–0.35 s themed reaction beat (their own timeline then runs slightly faster, so the total
duration is unchanged). Before: 21 effects hid the victim within 0.35 s (min 0.03 s); now every effect keeps the
victim readable for ≥ 0.28 s (tested). Durations, attribution rules, rarities and prices unchanged.

**Block destruction (P14.4)** — the 11 effects kept; per-block spawn rates and the glitch voxel grid follow the
shared density (9 blocks < 4.5× the particles of one); block effects thin out when kill effects play on the victims at
the same break (1/(1+0.16·n)); shared crumbling-rim aftermath. Exact break time at Low and Ultra tested for all 11.

**Victory (P14.5)** — new VictoryRig with real staged props driven by clip time (same in ceremony, Studio and Shop):
crown descends onto the head; throne builds in three stages, the winner sits and it rises; fireworks from two
mortars burst beside / behind above head height (tested: never in front of the face); confetti cannons; trophy for
Champion Pose (no T-pose); "20" badge for Level 20; robot dance on a snapped 4 Hz beat; backflip with crouch, tucked
flip about the hips and an absorbed landing. Generic confetti reduced for prop victories; name tags hidden in the
ceremony; closer camera with a slow dolly-in. Clip lengths, timing, local Skip and the no-ceremony draw unchanged.

**Sound (P14.8)** — technical only, see below.

## Block Brawl (P14.6)

Crowded rings (5–10): larger visual ring (presentation only; identical to the server position at the edge), much less
lean, closer top-down framing; edge-danger bar behind every fighter (yellow → red, pulsing); a ring under my own
fighter; compact two-column fighter list for 7–10; result banner moved below the block. No rule, timing, cap, tie or
security change.

## User experience (P14.7, P14.11)

- **Phone landscape**: menu shows PLAY + navigation side by side above the fold; Studio / Shop / Locker show the
  preview on the left and items on the right (the character used to be hidden behind the buttons).
- **Phone portrait**: the preview sits between the tabs and the controls; locker buttons wrap.
- **Studio / Shop / Locker**: preview zoom (+/−, wheel, pinch).
- **Match HUD**: phase words, last-3-seconds count, role card and "BLOCK DESTROYED" smaller and under the timer
  instead of over the board; board framing accounts for the camera angle (7×7 board ~1.25× larger at 1280×720).
- **Results**: ranking + destroyer history side by side; rematch / lobby / leave sticky at the bottom.
- Layout test at 360×800, 390×844, 412×915, 844×390, 915×412, 1280×720, 1920×1080 (no sideways overflow, PLAY and
  navigation reachable, preview area, joystick right / sprint left without overlap or page scroll). Emulated sizes.

## Performance (P14.12) — SwiftShader, before (`ec76d0d`) → after

| Scenario | avg FPS | 1 % low | p95 ms | p99 ms | CPU ms/frame | draw calls | triangles | programs | JS heap MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Menu | 17.4 → 46.2 | 8.6 → 18 | 83.3 → 33.4 | 116.7 → 50 | 1.7 → 1.1 | 11 → 11 | 2372 → 6332 | 12 → 12 | 14 → 13.4 |
| Studio | 28.7 → 58.7 | 16.3 → 29.9 | 50 → 16.8 | 50.1 → 33.4 | 1.1 → 0.9 | 11 → 11 | 2372 → 6332 | 12 → 12 | 14.4 → 17 |
| Shop | 27.9 → 51.6 | 20 → 21.8 | 50 → 33.4 | 50.1 → 33.4 | 1 → 1.3 | 11 → 11 | 2372 → 6332 | 12 → 12 | 14.8 → 17.5 |
| Match, 2 players | 8.5 → 20.1 | 1.9 → 8.6 | 283.4 → 83.4 | 533.2 → 116.7 | 3.3 → 1.9 | 28 → 28 | 10260 → 10082 | 26 → 24 | 21.7 → 17.8 |
| Match, 6 players | 10.4 → 28.4 | 5 → 13.3 | 133.4 → 50.1 | 200 → 66.7 | 2.3 → 1.6 | 57 → 13 | 13164 → 2958 | 26 → 23 | 16 → 16.5 |
| Match, 10 players | 13.2 → 30.8 | 10.9 → 13.3 | 83.4 → 50 | 83.5 → 66.7 | 1.5 → 1.5 | 25 → 13 | 3630 → 7984 | 24 → 23 | 18.8 → 22.2 |
| 10-player reveal | 10.4 → 14.7 | 4.6 → 9.2 | 150 → 83.4 | 166.7 → 100 | 2.8 → 2.1 | 93 → 92 | 9452 → 15124 | 25 → 23 | 22.9 → 22.5 |
| 10 players, Low | 30.9 → 34.3 | 20 → 20 | 50 → 33.4 | 50.1 → 50.1 | 1.4 → 2.2 | 13 → 17 | 3486 → 10732 | 24 → 22 | 18 → 22.3 |
| 10 players, High | 10.2 → 13.2 | 6.7 → 7.1 | 133.3 → 100.1 | 150 → 133.3 | 2.2 → 2.8 | 21 → 15 | 3574 → 10700 | 30 → 32 | 24.1 → 21.9 |
| 10 players, Ultra | 10.4 → 15.8 | 6 → 10 | 133.3 → 83.3 | 166.7 → 100 | 1.7 → 2.2 | 12 → 14 | 3562 → 5192 | 30 → 34 | 21 → 26.5 |
| Multi destruction + 5 kill effects | 13.8 → 12.6 | 5.5 → 6.9 | 116.6 → 116.7 | 166.7 → 133.4 | 2.9 → 2.9 | 99 → 99 | 10416 → 15150 | 19 → 20 | 19.1 → 25.3 |
| 10-player brawl | 17.8 → 14.3 | 10 → 10 | 83.3 → 83.4 | 100.1 → 100 | 2.6 → 1.9 | 70 → 81 | 8972 → 13724 | 19 → 20 | 24.3 → 22.6 |
| Victory ceremony | 9.7 → 10.3 | 5.2 → 6.3 | 150 → 133.3 | 183.3 → 150.1 | 1.5 → 1.4 | 17 → 17 | 5948 → 9908 | 19 → 20 | 27.6 → 24.9 |
| Phone 390×844 menu (Low) | 60 → 59.8 | 59.5 → 44.9 | 16.8 → 16.7 | 16.8 → 16.8 | 0.9 → 0.6 | 11 → 11 | – → 6332 | 12 → 12 | 12.4 → 12.9 |
| Phone 390×844 6-player match (Low) | 59.6 → 58.8 | 36 → 30 | 16.7 → 16.8 | 16.8 → 33.3 | 1.4 → 1.3 | 13 → 15 | – → 4684 | 20 → 23 | 22.3 → 19.7 |

Load (local preview): DOMContentLoaded 191 → 185 ms, first frame 893 → 854 ms, initial JS 496 → 511 KB (3 files).
10 consecutive matches: JS heap 16.9 → 19.8 MB before, 18.1 → 22.3 MB after; geometries 48–56 before, 39–50 after; programs 21 → 42 before, 20 → 39 after.
6 shop ↔ match cycles: geometries 35 → 125 before, 32 → 41 after; textures 2 → 8 before, 2 → 8 after.
Auto resolution ON (10 players, High, round 2): 12 FPS, 1 % low 8, render scale 0.6 (vs 13.2 FPS with it off).

Notes:
- Fixed: the menu ↔ match GPU leak (geometries 35 → 125 over 6 shop ↔ match cycles before, 32 → 41 after); kill
  effects / block textures bounded by the world cache.
- Network: public room state **6058 → 4113 B per message** (−32 %, 3117 → 2117 B/s per client, 10 players): a look is
  sent only when it changed (newcomers get one full state). Server tick unchanged (~0.025 ms avg).
- **Worse after** (not hidden): 10-player brawl 17.8 → 14.3 FPS (more draw calls: edge bars + own ring, glow meshes;
  closer framing), multi destruction + kill effects 13.8 → 12.6 FPS (story beats keep the victim and props on screen
  longer), phone 1 % low 59.5 → 44.9 (menu) and 36 → 30 (6-player match) while the average stays at ~59–60 FPS
  (single slow frames; in a 20-s SwiftShader window one frame decides the 1 % low). Triangles are higher in most
  scenes (costumes, staged victory props).
- Explained costs: costumes have more geometry (+3–5k triangles with 10 costumed characters), glow meshes add one draw
  call per costumed character (not at Low), closer brawl / ceremony framing renders more pixels. Clouds were cut to
  ~100 triangles each after the first run showed +17k triangles.
- Auto resolution (P14.13) reached its 60 % floor in SwiftShader but did not raise FPS there measurably (that renderer
  is limited by per-draw CPU work, not pixels); its effect on a real GPU was not measured.
- Not measured: real GPU frame time, real phones, shader compile time per material, VRAM.

## Adaptive graphics (P14.13)

Low / Medium / High / Ultra presets kept. New **Auto resolution** (default on, settings toggle): steps the render
resolution down to 60 % of the preset's pixel ratio after ~2.5 s below 45 FPS and back up after ~8 s above 57 FPS —
resolution only (no shader recompile, no rule / visibility / timing difference; Reduced Motion / Flashing
independent). At Low the costume glow mesh and ambient particles are off.

## Stability (P14.14)

GPU leak fix (avatar geometry refcount + idle pool, environment memo disposal), WebGL context loss / restore overlay,
error boundaries for the app and the 3D scene, broken costume → default character, failed kill-effect chunk → standard
fall, all recorded in `window.__bbErrors` (not silent). Tests: context loss, leak regression, corrupt storage, blocked
chunk.

## Security (P14.15)

Server-authoritative design unchanged. New presentation uses public data only (tested): hand-aura flares only for a
public killer or on the destroyer's own client; crowded-brawl layout, edge bars, survivor flinch, victory props and
costume extras read public state only; hidden players are still not rendered during the secret phase.
Known inference (by design, documented before): a kill effect that belongs to a recognisable cosmetic (e.g. the
Emerald Druid's signature effect) lets players guess the destroyer if only one player wears that costume. No direct
leak was added. The demo economy is local-only; there is no real ownership verification.

## Sound (P14.8) — technical measurements only

Offline rendering through the real mixing graph (Lab / test builds only), report in [`perf/audio-p14.json`](perf/audio-p14.json):
- 36 UI / game sounds, 11 destruction effects, 81 kill effects, 12 victories + fanfare, 3 worst-case stacks.
- No digital clipping anywhere, before or after (max peak −0.8 dBFS).
- Kill-effect loudness spread **18 dB → 5.2 dB** RMS (fixed per-effect trims toward −33 dB).
- −5 dB high shelf at 7 kHz on the character bus (glass / shatter sounds had most energy above 5 kHz); soft clipper
  after the limiter as a safety net (measured effect: ≤ 0.4 dB on the worst stacks).
- Victory sounds re-timed to the staged animations. Whether any of this sounds better was **not** judged by ear.

## Polish Lab (P14.16)

Dev / test builds only (checked by `scripts/check-no-lab.mjs`). Added: costume gallery mode (all 25 costumes, 10 at a
time, on the Lab dummies + camera rotation), offline audio measurement hook. Existing: 11 block effects, 81 kill
effects, 12 ceremonies, brawls 2–10, Final Showdown, animation preview, quality levels, phone preview.

## Tests

All on the final P14 code, in this container (headless Chromium + SwiftShader, Node 22):

| Suite | Before P14 | After P14 | Notes |
| --- | --- | --- | --- |
| Typecheck (all workspaces) | clean | clean | |
| Vitest (unit + integration with real Socket.IO clients) | 326 | **374 passed / 374** | +48: costume distinctness / idle bounds, gait foot-sync, kill-effect visibility (≥ 0.28 s, 3-frame rule) and beat limits, destruction density + exact break time at Low / Ultra, victory rig, brawl layout, presentation security, look delta (unit + raw-socket integration) |
| Playwright (regular) | 32 | **44 passed / 44** (25 min) | +12: layout at 7 sizes, stability (context loss, leak regression, corrupt storage, blocked chunk), offline audio measurement |
| Playwright (opt-in) | – | 17 skipped by design | bench (10), audit (4), profile (3): run with `npm run bench` / `BB_AUDIT=1` / `npm run profile`; their results are in `docs/perf/` |
| Production build + `scripts/check-no-lab.mjs` | OK | OK | no Lab code; the offline audio renderer is a throwing stub in production |
| Server measurement (`tools/measure-server.ts`, 20 matches × 10 players) | 6058 B/msg | 4113 B/msg | tick ~0.025 ms avg |

- No existing test was weakened or deleted: across all P14 commits the existing test files only gained lines
  (`git diff ec76d0d -- '*.test.ts' '*.spec.ts'`: 1 import line rewritten, nothing else removed). The integration
  test helper (`tests/integration/helpers.ts`) now restores `lookSame` looks exactly like the real client; the new
  raw-socket test checks the wire format without that helper.
- Known flaky: `effects.spec` "Low and Ultra clients see the same effect" failed once in CI on the P14.1 push (round
  result not visible within the timeout, 2 tries) and passed on every later CI run and locally. Not deleted.
- The full Playwright run above was built before the last server commit (`af8fe02`, join order for the look delta);
  that change is covered by the new integration test and by CI on the pushed head.
- Bots and automated browsers are not players: no real-user, real-GPU, real-phone or listening test was done.

## Not done / limits

- M5 (look-alike kill-effect pairs Dark Portal / Shadow Hands, Clown Box / Spring Launch, Ice Shatter / Mirror Break)
  not reworked; M6 shader programs still grow with each new world (bounded, not pre-warmed); M9 menu lighting not
  changed (a new light would add shader variants); L1 Lab action cancelling not fixed.
- No real GPU, real phone or listening test; brawl readability judged from screenshots, not from play sessions.
