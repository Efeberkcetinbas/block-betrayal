# Quality audit — P14.0 (baseline ec76d0d)

Date: 2026-12-21. Method: the production build in headless Chromium (SwiftShader, CPU rendering), scripted
browsers, a real 3-browser online match, the Polish Lab, and a frame-exact gallery of every costume (3 angles),
kill effect (5 moments), victory (5 moments), walk / run / push style (3 moments). Plus code reading and
measurements. Nothing here was played by real players, on a real GPU or on a real phone; no sound was listened to.

Tools added for this audit (re-usable for the before/after comparison):
- `npm run bench -- <label>` → `bench-results/bench-<label>.json` (`tests/e2e/bench.spec.ts`, opt-in): load, menu,
  Studio, Shop, practice matches with 2 / 6 / 10 players, 10-player reveal, quality sweep, multi-destruction with
  5 different kill effects, 10-player brawl, victory ceremony, 10 consecutive matches, 6 shop↔match cycles,
  emulated phone. Frame metrics from a `requestAnimationFrame` wrapper (avg FPS, 1 % low, p50 / p95 / p99, CPU time
  per frame) + `window.__bbPerf` (draw calls, triangles, shader programs, geometries, textures, JS heap).
- `BB_AUDIT=1 npx playwright test tests/e2e/audit.spec.ts` → `audit-results/<label>/*.png`: every screen at
  1280×720, 1920×1080, 390×844, 360×800, 844×390; lobby + a real 3-browser match; Lab brawls 2 / 6 / 10,
  multi-kill, ceremony, results; phone practice HUD.
- Baseline numbers: [`docs/perf/bench-ec76d0d.json`](perf/bench-ec76d0d.json), [`docs/perf/server-ec76d0d.txt`](perf/server-ec76d0d.txt).

## Findings by severity

### Critical

| # | Area | Finding | Evidence |
| --- | --- | --- | --- |
| C1 | Stability / memory | **GPU resource leak** menu ↔ match: every round trip leaves ~17–19 geometries and ~1 texture behind (35 → 125 geometries, 2 → 8 textures, 19 → 31 programs after 6 cycles). Grows without bound in a long session. | bench `shopSwitch` |
| C2 | Stability | **No WebGL context-loss handling and no React error boundary**: a lost GPU context (driver reset, mobile tab eviction) or any render exception leaves a black / blank page with no message and no recovery. | code (`webglcontextlost`, error boundary: none) |
| C3 | Block Brawl | **5–10 fighters are drawn inside each other** on the one block: an unreadable heap; it is impossible to see who is where or near the edge. | audit `brawl6-*`, `brawl10-*` |

### High

| # | Area | Finding | Evidence |
| --- | --- | --- | --- |
| H1 | Victory | Crown, throne, fireworks and confetti exist only as rate-limited sparkles, and the Studio / Shop preview gets no sparkles at all (no world position): Golden Crown, Fireworks, Confetti and Cheer look almost the same (arms up); Floating Throne floats with no throne; Champion Pose reads as a T-pose; Robot Dance / Level Twenty weak. | gallery victories |
| H2 | Mobile landscape | 844×390: the Studio character is completely hidden behind the animation and save buttons; the menu's navigation tiles are below the fold; the automated shop flow stalled (a control not reachable). | audit `studio-844x390`, `menu-844x390` |
| H3 | Mobile portrait | 390×844 / 360×800: Studio and Shop previews are cramped and the animation buttons sit on top of the character; the kill-effect preview is hard to see. | audit `studio-390x844`, `shop-killpreview-390x844` |
| H4 | Characters | Golden Knight is a plain yellow block; Gladiator, Ice Guardian, Fire Warrior, Phantom have weak silhouettes; look-alike pairs: Businessman / Secret Agent (two suits + tie), Astronaut / Space Explorer. Most costumes are 6–11 parts vs ~50 for Emerald Druid. | gallery costumes |
| H5 | Kill Effects | ~12 effects remove the victim in the first frames, so there is no readable story (Confetti Party, Diamond Rain, Ink Splash, Money Shower, Paint Explosion, Platinum Burst, Rainbow Burst, Star Explosion, Water Splash, Treasure Chest, Smoke Clone). Ruby Shatter is a red recolour of Crystal Break. Black Hole has no pull / shrink / closure. Chicken Escape's chicken is tiny; Fairy Wings' victim is tiny and faint. | gallery kills |
| H6 | Animation | **Foot sliding**: stride phase rate `4 + 3.4·v` makes the feet cover ~70 % (walk), ~80 % (run), ~87 % (sprint) of the ground speed. | computed from `Characters.tsx` |
| H7 | Network | Public state: avg **6 KB per message**, 3.1 KB/s per client (10 players): every message repeats every player's full look (~22 ids each). | `measure-server` |
| H8 | Camera | In a 1280×720 match the 7×7 board fills only about a quarter of the screen; characters are small. | audit `match-*` |

### Medium

| # | Area | Finding |
| --- | --- | --- |
| M1 | HUD | Banners cover the action: "BLOK YIKILDI" sits over the destruction; the role countdown number sits over the world title. |
| M2 | i18n | Turkish UI shows English lines: "YOU ARE THE DESTROYER", "CHOOSE YOUR PATH", "REVEAL!". |
| M3 | Environment | Translucent white floating cubes in the background look like play blocks. |
| M4 | Studio | No zoom; the drag hint overlaps the rotate buttons; the long slot list is cut. |
| M5 | Kill Effects | Similar pairs: Dark Portal / Shadow Hands, Clown Box / Spring Launch, Ice Shatter / Mirror Break / Crystal Break. |
| M6 | Performance | Shader programs grow 21 → ~40 in the first matches (effects compile the first time they are seen → hitches). |
| M7 | Stability | A kill-effect chunk that fails to load is retried silently (no log). |
| M8 | Animation | Pose changes (move ↔ push ↔ panic ↔ victory) snap instantly; no blending. |
| M9 | Menus | Flat lighting on the 3D character; plain sky gradient behind it. |

### Low

| # | Area | Finding |
| --- | --- | --- |
| L1 | Lab | Lab actions don't cancel each other's pending steps (a ceremony started during a running kill scenario is cut); the Lab's fake ranking shows negative round numbers. |
| L2 | Lab | No costume gallery / camera-angle tool; the block-effect gallery is not automated. |

Not found: walk styles are distinct by pose (not just speed); Shop already has search, rarity / sort filters,
owned / favourite filters; Locker has collection progress, favourites, presets; the lobby has a ready state.
The audio system already has category buses, a soft limiter, a voice limiter and ducking.

## Performance baseline (SwiftShader, 1280×720 unless noted)

Absolute numbers are CPU rendering on a 2-core machine: they say nothing about a real GPU. Only before/after
differences on this machine are meaningful.

| Scenario | FPS | 1 % low | p95 ms | p99 ms | CPU ms/frame | draw calls | programs | heap MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Menu | 17.4 | 8.6 | 83.3 | 116.7 | 1.7 | 11 | 12 | 14.0 |
| Avatar Studio | 28.7 | 16.3 | 50.0 | 50.1 | 1.1 | 11 | 12 | 14.4 |
| Item Shop | 27.9 | 20.0 | 50.0 | 50.1 | 1.0 | 11 | 12 | 14.8 |
| Match 2 players (medium) | 8.5 | 1.9 | 283.4 | 533.2 | 3.3 | 28 | 26 | 21.7 |
| Match 6 players (medium) | 10.4 | 5.0 | 133.4 | 200.0 | 2.3 | 57 | 26 | 16.0 |
| Match 10 players (medium) | 13.2 | 10.9 | 83.4 | 83.5 | 1.5 | 25 | 24 | 18.8 |
| 10-player reveal → result | 10.4 | 4.6 | 150.0 | 166.7 | 2.8 | 93 | 25 | 22.9 |
| Match 10 players low / high / ultra | 30.9 / 10.2 / 10.4 | 20 / 6.7 / 6 | 50 / 133 / 133 | 50 / 150 / 167 | 1.4 / 2.2 / 1.7 | 13 / 21 / 12 | 24 / 30 / 30 | 18 / 24 / 21 |
| Multi-destruction, 5 different kill effects | 13.8 | 5.5 | 116.6 | 166.7 | 2.9 | 99 | 19 | 19.1 |
| 10-player Block Brawl | 17.8 | 10.0 | 83.3 | 100.1 | 2.6 | 70 | 19 | 24.3 |
| Victory ceremony | 9.7 | 5.2 | 150.0 | 183.3 | 1.5 | 17 | 19 | 27.6 |
| Phone 390×844 @2× low: menu / 6-player match | 60 / 59.6 | 59.5 / 36 | 16.8 / 16.7 | 16.8 / 16.8 | 0.9 / 1.4 | 11 / 13 | 12 / 20 | 12.4 / 22.3 |

Notes: the CPU time per frame is low everywhere (≤ 3.3 ms): on this machine the frame rate is bound by
SwiftShader's pixel work, so the medium / high / ultra numbers mostly measure fill rate (shadows, resolution). Match
scenarios vary by what the camera shows at that moment (2-player match framed closer than 10-player).

- Load (local preview, no network): DOMContentLoaded 191 ms, first frame 0.9 s; 3 JS files at start = 496 KB.
- Bundles (bytes / gzip): three 704 KB / 180 KB, index 593 KB / 191 KB, r3f 424 KB / 133 KB; kill-effect chunks
  3.7–7.1 KB gzip each, loaded on demand.
- 10 consecutive 3-player matches (low): geometries 43–56, textures stable, programs 21 → 42 (first effects seen),
  heap 16.9 → 19.8 MB after GC (slow rise, not yet conclusive).
- Server (20 matches × 10 players): tick avg 0.022 ms, p99 0.109 ms (budget 50 ms); phase handlers avg 0.21 ms;
  public state 6047 B/msg, 3112 B/s per client; own movement snapshot 105 B.
- Not measured: GPU frame time (no real GPU), real phones, texture memory in bytes (only texture count).

## Priorities for P14

1. C1, C2 (stability) → P14.14 first.
2. C3, H1, H4, H5, H6 (what players look at most) → characters, animations, kill effects, victory, brawl.
3. H2, H3, H8, M1–M4 (UI / mobile / camera).
4. H7, M6 (network payload, shader warm-up) → performance.

## Outcome after P14 (see [ULTIMATE-QUALITY-UPDATE.md](ULTIMATE-QUALITY-UPDATE.md))

| # | Status | How it was checked |
| --- | --- | --- |
| C1 | Fixed (P14.14): 6 shop ↔ match cycles 35 → 125 geometries before, 32 → 41 after | bench `shopSwitch`, `stability.spec` leak test |
| C2 | Fixed (P14.14): context-loss overlay + restore, app / scene error boundaries, errors in `__bbErrors` | `stability.spec` (forced context loss, thrown render) |
| C3 | Improved (P14.6): bigger visual ring, less lean, top-down closer camera, edge bars, own ring, compact list | Lab brawls 2 / 6 / 10 screenshots, `brawlVisual.test` (layout = server position at the edge); no player test |
| H1 | Fixed (P14.5): staged props for crown / throne / fireworks / confetti / trophy / badge, also in Studio / Shop | victory gallery, `victoryRig.test` |
| H2, H3 | Fixed (P14.7): landscape side-by-side and portrait layouts | `layout.spec` at 7 sizes (emulated viewports) |
| H4 | Fixed (P14.1): 24 costumes reworked, all 25 distinct shape fingerprints | costume gallery, `costumes.test` |
| H5 | Fixed (P14.3): story beats; every victim readable ≥ 0.28 s | kill gallery vs baseline frames, `personalfx.test` |
| H6 | Fixed (P14.2): foot slip ratio 1.0 at every speed | `gait.test` |
| H7 | Fixed (P14.12): 6058 → 4113 B/msg (−32 %) | `measure-server`, `lookDelta` tests |
| H8 | Fixed (P14.7): board ~1.25× larger at 1280×720 | audit screenshots |
| M1, M2, M3, M4, M7, M8 | Fixed (P14.7, P14.14, P14.10, P14.7, P14.14, P14.2) | screenshots / tests above |
| M5 | **Not done** (look-alike kill-effect pairs remain) | — |
| M6 | **Not done** (shader programs still grow per new world / effect; bounded) | bench `matches10` programs 20 → 39 |
| M9 | **Not done** (menu lighting unchanged) | — |
| L1 | **Not done** | — |
| L2 | Partly (P14.16): Lab costume gallery + camera rotation; block-effect gallery still manual | Lab |
