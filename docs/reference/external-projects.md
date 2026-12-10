# External reference projects

Projects the owner pointed to as references. Links only: no code is copied into this repository. If code is ever reused, its licence notice must come with it.

## Abyssal Garden

- Repository: https://github.com/Noniv/abyssal-garden (reviewed at commit `a596354`, 2026-11-14)
- Licence: MIT (Copyright (c) 2026 Maksymilian Dendura)
- What it is: a procedural underwater scene in one ~96 KB HTML file. Raw WebGPU and WGSL, no engine, no texture or model files, synthesized audio. Its README reports ~180 fps at 2560×1440 on an RTX 5070 Ti and ~20 fps at 670×372 on Low on a Samsung Galaxy A16.

### What is relevant to WORLD UNBOUND

| Idea | Where it applies here |
| --- | --- |
| **Blind visual critic**: a separate agent sees only renders from 6 fixed camera poses plus a fly-through recording (never the code), returns prioritised defects, and the work iterates until nothing above "minor" remains (`prompt.txt`) | Matches ADR-0002 §7 (blind review). Our six fixed test cameras and the visual audit already exist; adding a render-only critic subagent to each G-step is cheap and catches what pixel statistics miss |
| **Scripted fly-through benchmark** with GPU timestamps, reporting average / p99 / max frame and GPU time (`dev.js`) | Our telemetry measures fixed cameras only; a scripted camera path would expose streaming hitches, shimmer and popping |
| **Adaptive quality order**: lower resolution first, then draw distance, in small steps; the settled values are remembered per device; a crash restarts one level lower | We have dynamic resolution and crash recovery; draw-distance stepping and remembering settled values are not implemented |
| **GPU-side world generation at load** and ~2 million instanced kelp leaves | Reference for G2 vegetation (instancing, density per tier: High full, Medium half, Low a quarter) |
| **Zero per-frame JS allocation** as a hard rule | Same rule as our `@hot` audit |

### Where it differs (do not copy blindly)

- WebGPU only, no WebGL2 path; ADR-0002 requires a flagged WebGL2 Lite tier.
- Desktop RTX target; the phone figure above shows how far a mobile GPU falls behind with this approach.
- A bounded art scene: no streaming world, gameplay, saves, determinism or governance.
- Hand-written WGSL and a custom renderer; ADR-0001/0002 keep three.js + TSL and allow hand-written WGSL only where profiling justifies it.

## Grass and foliage references (for G2)

Looked at 2026-11-17 from page source and marketing text only (not run; no performance verified).

| Project | What it is | Licence | Ideas for G2 |
| --- | --- | --- | --- |
| Duskward (https://agnt.gg/creation?id=DmDSpPYm) | Single-file raw WebGPU/WGSL world by a user of the AGNT platform; instanced terrain, trees, grass, water, birds; packed vertex formats; desktop only per the page | None stated: learn only | Per-instance variation from a hash of the instance index, nothing stored per blade |
| Three.js Grassworks (https://grassworks.techredux.co/forest-demo) | Commercial three.js WebGPURenderer + TSL grass system (Tech Redux): instanced blades, distance/frustum culling, LODs, billboard mode, wind, terrain-aware placement, camera-recentred grid | All rights reserved; paid licence: do not copy code | Camera-centred cell grid; blades near, cards mid-distance, nothing far, density fading with distance; density as a quality setting (WebGL2 Lite: hash placement in the vertex stage, lower density) |

## Sky and clouds reference (for the weather step)

- [takustaqu/atmosphere](https://github.com/takustaqu/atmosphere) (MIT). Procedural sky in one WebGL1 fragment shader (raw GLSL, no three.js dependency): the ten cloud genera reduced to four forms at three altitudes, cumulonimbus optionally ray-marched as a volume, value noise baked to a small tiling texture, clouds rendered at a fraction of resolution (`cloudScale`), an experimental keyframed sky cache, screen-space crepuscular rays, precipitation and optics. Desktop timings only (M2 Max 5.3 ms at 1080p); no mobile data.
- Relevant: the genus-to-form-and-altitude reduction, reduced-resolution clouds, the baked tiling noise (as in our G1.4.1 noise texture), crepuscular rays.
- Differs: its sky colour is hand-tuned and a function of elevation, not physical; ours is Hillaire (ADR-0002) and must stay the light source for clouds. Read from the README only; `src/` not reviewed yet.
## FOV Maker (environment look development and first-person validation)

- Repository: https://github.com/s045pd/fov-maker (README and LICENSE reviewed 2026-12-10; README blob `5e16bc41ab0a6917bc033c8974bf80306e883eea`).
- Licence: AGPL-3.0-only according to the upstream README and LICENSE; upstream identifies three shared stage/XR files as MIT exceptions. Reference only: no code, generated scenes, assets, skills or dependencies imported. Any reuse requires a separate compatibility and provenance review, including network source availability obligations where applicable.
- What it is: an agent-oriented workflow for procedural walkable browser scenes using three.js r186, with scale-accurate blockouts, fixed-view visual critiques, lighting/weather iteration, collision and camera-path checks, quality tiers and optional audio/XR.

### Relevant to WORLD UNBOUND

| Idea | Where to evaluate |
| --- | --- |
| Agree a metric-scale plan, geometry blockout and walk path before expensive visual work; compare finished geometry with the approved blockout | G2 Hanseatic town and harbour; extend the existing environment production and acceptance process without replacing terrain or architecture contracts |
| Separate render-only critic, six fixed views, resolve root causes before moving to the next look-development iteration | Existing [visual review process](../process/visual-review.md); keep current independent review requirements |
| Light-driven fog, precipitation lit by local lamps, wet-surface reflections and visibility changes | W1/W2 weather and night readability; preserve the physical sky, exposure model and Hellesylt climate rather than adopting a camera-effects aesthetic |
| Walkable paths, solid-object collision and close-range detail | Future player controller and G2 town; propose a reproducible camera path covering terrain, transitions and streaming |
| Real-device frame-time measurements and quality degradation | Existing telemetry and dynamic resolution; assess on POCO F8 Ultra, not from upstream laptop timings |
| Optional spatial sound and synchronisation with movement | G3 audio research only; no external audio service or API key dependency implied |

### Interactive references

- [Foggy Royal Capital](https://skillbay.dev/demos/foggy-royal-capital/): historic urban scale, mist, lantern lighting, wet paving.
- [Typhoon Container Port](https://skillbay.dev/demos/typhoon-container-terminal/): rain under local light and wind-driven visibility; modern assets are not period references.
- [Whiteout Polar Station](https://skillbay.dev/demos/whiteout-polar-station/): precipitation, overcast lighting and limited visibility.
- [Night Vision Mountain Forest](https://skillbay.dev/demos/night-vision-mountain-forest/): woodland depth and near-field detail; night vision is not a proposed game feature.

### Limits and follow-up

- Upstream reports manually timed Apple-silicon laptop results, including 14–16 ms at 1920×1080 for the port and 14.6–18.3 ms at 2387×1550 for the capital. These are not directly comparable across scenes or to WORLD UNBOUND's mobile tests. No demo, source implementation, or device benchmark was executed for this reference entry.
- Do not replace the TypeScript/three.js WebGPURenderer + TSL architecture, required flagged WebGL2 fallback, deterministic streamed world, or existing render-bundle and visual acceptance contracts. The upstream camera style and bounded scenes are not an open-world architecture.
- Proposed follow-up, not an accepted implementation milestone: when W1/W2 or the player-controller work is scheduled, derive an original bounded test scene and repeatable walk; use existing visual review and telemetry, compare both backends, and collect phone frame intervals, streaming stalls, quality and sustained thermal evidence before claiming the 60 FPS target is met. No change to existing priorities is implied.

