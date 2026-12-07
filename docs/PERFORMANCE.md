# Performance — before / after the Polish update

**Machine:** cloud container, 2 CPU cores, **no GPU** — headless Chromium renders WebGL on the CPU
(SwiftShader). Absolute FPS is therefore far below any real device; only the *comparison* between the
two runs (same machine, same procedure, same scenario) is meaningful. 60 FPS desktop / 30 FPS mobile
targets were **not** measured on real hardware and are not claimed.

**Procedure:** `npm run profile -- <label>` (`tests/e2e/profile.spec.ts`): offline practice match with
9 bots, 1280×720. A = 3 s of secret movement; B = the reveal → danger → collapse → result window of one
round (worst frame, draw calls, shader programs compiled on the way); C = three matches in a row with
4 bots (GPU resources + JS heap after each). Raw data: `docs/perf/profile-{baseline,after}-*.json`.
Probe: `three/perf.ts` (`window.__bbPerf`; also shown in the Polish Lab).

## Client

| Quality | Metric | Before | After |
| --- | --- | --- | --- |
| Low | movement FPS / avg frame / p95 | 37 / 27.3 ms / 34.8 ms | 34 / 31.9 ms / 38.5 ms |
| Low | reveal round: worst frame · min FPS | 168 ms · 17 | 178 ms · 15 |
| Low | reveal round: draw calls (max) | 105 | 80 |
| Low | shader programs compiled **during** the reveal | +7 | **+1** |
| Medium | movement FPS / avg frame / p95 | 15 / 66.1 ms / 75.9 ms | 18 / 55.7 ms / 72.8 ms |
| Medium | reveal round: worst frame · min FPS | 236 ms · 8 | 193 ms · 8 |
| Medium | reveal round: draw calls (max) | 118 | 80 |
| Medium | shader programs compiled during the reveal | +7 | **+1** |
| High | movement FPS / avg frame / p95 | 15 / 71.5 ms / 99.1 ms | 12 / 72.1 ms / 93.3 ms |
| High | reveal round: worst frame · min FPS | **760 ms** · 4 | **220 ms** · 7 |
| High | reveal round: draw calls (max) | 105 | 70 |
| High | shader programs compiled during the reveal | +10 | **+1** |

Movement-phase FPS differences (±3 FPS) are within run-to-run noise of software rendering. The reveal
now *also* renders a full destruction effect (45–127 live particles at peak) and is still cheaper.

**Three matches in a row (Medium):**

| After match | Before: geometries · textures · programs · heap | After |
| --- | --- | --- |
| 1 | 18 · 5 · 25 · 12.5 MB | 38 · 5 · 28 · 16.4 MB |
| 2 | 29 · 7 · 25 · 14.2 MB | 38 · 7 · 30 · 15.9 MB |
| 3 | 24 · 9 · **45** · 14.5 MB | 42 · 7 · **29** · 15.9 MB |

No growth trend after the update (programs and textures previously grew with each match/world; the
remaining small variation follows the world being played — world textures are cached once each).
The higher geometry count is the effect pools, created once and reused.

### What changed

* Removed per-block point lights that were added/removed mid-round (every lit material recompiled at the
  collapse) → fixed `LightPool` (0/1/2/3 lights by quality) + shader **warm-up** (`renderer.compile`)
  for every effect material when the game scene mounts.
* Characters: torso merged into one vertex-coloured geometry → 5 draw calls per character instead of 9;
  shared materials per colour.
* Effects: two pooled `Points` buffers, three pooled `InstancedMesh` debris pools, pooled rings,
  one bolt; idle pools skip their update loop; per-effect materials are tracked and disposed at cleanup;
  shared block materials cached per world (`blockMaterials.ts`).
* Platform edge strips: one `InstancedMesh` (+~2k triangles, 1 draw call).
* React: the 3D canvas no longer re-renders when unrelated settings change (volume sliders etc.).
* Polish Lab is a lazy chunk and absent from production.

## Server (`npm run measure:server`, 20 matches × 10 players, real CPU time)

| Metric | Before | After |
| --- | --- | --- |
| Simulation tick (20 Hz) avg / p99 / max | 0.023 / 0.117 / 4.8 ms | 0.021 / 0.105 / 4.7 ms |
| Phase handler avg / p99 / max | 0.17 / 1.74 / 13.9 ms | 0.15 / 1.49 / 9.0 ms |
| Public state per message | 3618 B | 3723 B (+ effect, moments; history now capped at 8 rounds) |
| Public state per client over a match | 1834 B/s | 1887 B/s |
| During MOVEMENT (public) | 444 B/s | 456 B/s |
| Own movement snapshot | 105 B, ≤ 20/s while moving (≈ 2.1 KB/s) | unchanged |

The number of simulated ticks was identical in both runs (56 032) — same matches, same rules.


---

# Gameplay Refinement update — before / after

See [GAMEPLAY-REFINEMENT.md → Performance](GAMEPLAY-REFINEMENT.md#performance) for the fixed-world A/B against the
previous release (draw calls 15 → 13 while moving, no shader-program growth over consecutive matches, server tick
0.022 → 0.028 ms, an unexplained software-rendering sprint FPS difference that the trails do not cause). Raw data:
`docs/perf/ab/` and `docs/perf/profile-refinement-*.json`. No real GPU / phone was available.
