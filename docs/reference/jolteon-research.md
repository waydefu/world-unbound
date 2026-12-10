# Jolteon: agent-oriented offline rendering research

Date: 2026-12-10. Status: candidate research, not an adopted dependency, engine replacement, or acceptance decision.
Owner request: study https://github.com/wrong-nebula/jolteon for WORLD UNBOUND.
Reviewed upstream commit: `19c386885f39727690f339c43cf0eb3bef6f4856` (workspace version 0.1.0).
License: [MIT](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/LICENSE), copyright 2026 Jolteon contributors. Preserve the notice if substantial code is reused; separately verify third-party models, data and weights before distribution. This note imports no code or assets.

## Source review

| Source (pinned) | Observed implementation / limitation |
| --- | --- |
| [README](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/README.md), [Cargo.toml](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/Cargo.toml) | Rust workspace, CLI, WebAssembly, optional native Metal/Vulkan; CPU renderer with realtime, fast and path-tracing modes. Release profile uses LTO, one codegen unit and symbol stripping. These are authoring tools, not a streaming gameplay engine. |
| [oracle.rs](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/crates/jolteon-cpu/src/oracle.rs) | Accumulates luminance, object IDs, exposure, non-finite pixels, camera clearance, visibility, clipping and material/energy checks; reports failure reasons. The summary caps visible objects and lights at eight each, prioritises occluded heroes; the claimed ~95 tokens is not a general bound (source comments estimate 250–350 for large scenes). |
| [eval_worker.rs](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/crates/jolteon-cli/src/eval_worker.rs) | Persistent renderer, NUL-delimited input paths, fresh Session per job; reuses GPU device but reloads scene. OK means a rendered result, not a guarantee of strict PASS: inspect the returned summary and independently validate output. Restrict file paths, isolate worker permissions, use timeouts and discard stale output on failure. |
| [bvh4.rs](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/crates/jolteon-bvh/src/bvh4.rs) | Four-way bounding volume hierarchy, 16-bin surface-area heuristic, SIMD-oriented traversal; WorldTri is asserted to be 16 bytes, storing indices and a packed geometric normal, loading other attributes on hit. This is a per-reference size, not total BVH memory or proof of mobile speed. |
| [benchmark JSON](https://github.com/wrong-nebula/jolteon/blob/19c386885f39727690f339c43cf0eb3bef6f4856/bench/results/vs_blender_threejs.json) | Checked committed raw results, not independently executed. Apple M1 only for this comparison. |

## Reported benchmark evidence

Studio 1024x1024, cold process startup including rendering; recorded upstream rc=0 for these three runs.

| Backend | Wall ms | Peak RSS MB |
| --- | ---: | ---: |
| Jolteon CPU Fast | 347.6 | 118.8 |
| Three.js WebGL2 Chromium | 3314.9 | 769.3 |
| Blender EEVEE | 5308.4 | 401.0 |

Ratios: 9.54x and 15.27x lower wall time relative to those baselines. Comparison includes browser/application launch overhead, not equivalent renderer-only workloads, and does not establish equal visual quality. JSON records MCP binary 948896 bytes, GPU binary 1199280 bytes and WASM 490344 bytes; these are not installed RAM or game package sizes. Do not extrapolate to Android/Adreno or our persistent browser. Author-reported Metal ray reconstruction and small neural weights are research leads only; no quality or performance result has been reproduced here.

## Prioritized transferable ideas

1. **P0 candidate: compact visual audit.** Extend existing visual evidence rather than replacing the runtime capture/critic: per-camera exposure distribution, invalid pixels, object visibility and camera collision where relevant, top-K actionable failures, stable machine-readable output and a bounded human summary. Use scene-appropriate exposure rules; darkness, occlusion or clipped objects can be intentional. A global hero-framing rule is unsuitable for open-world cameras. Preserve full evidence, not only top-K. Validate against known-good and deliberately broken fixtures.
2. **P1 candidate: persistent offline renderer for asset preview/reference.** Compare the existing warm headless browser against cold and warm Jolteon on matched glTF assets, camera, geometry, materials, illumination and output resolution. Test a simple material ball, isolated grass/soil master and a representative environment sample. Path-traced output is a supplemental offline lighting reference, never the authoritative game frame. Record unsupported procedural materials, transparency, coordinate/unit conversion (Jolteon IR Z-up meters versus three.js Y-up conventions), color transform and exposure differences. Do not assume an exported scene preserves TSL shaders.
3. **P2 candidate: compact geometry and ray traversal.** Use profiling first to identify a CPU memory or traversal bottleneck, then compare indices/packed normals, full structure memory, cache behavior, hit correctness, build cost and dynamic-scene updates. No Rust/WASM or native GPU dependency without the ADR-0001/0002 evidence threshold.
4. **P3 research only: temporal/spatial denoising and tiny neural reconstruction.** Study the reported five-pass diffuse/specular reconstruction, not the Metal implementation as a drop-in. Compare against a high-sample reference on held-out scenes and motion, record flicker, disocclusion, thin grass detail and GPU cost. Native Vulkan requires ray-query/acceleration-structure features; browser WebGPU does not expose those native APIs. Do not assume Android compatibility.

## Proposed evaluation (not executed)

- In an isolated, least-privilege environment, inspect upstream source before compiling, pin the commit, toolchain, lockfile and build options. Do not install upstream agent SKILL.md or MCP automatically, execute remote examples blindly, or expose credentials or repository write access. Test commands from upstream: `cargo build --locked --release --bin jolteon`; `cargo test --locked --workspace --release`. Record actual environment, exits, outputs and artifact hashes; GPU tests are separately conditional on device support.
- Run paired cold and warm repeated measurements (proposed 20 samples per condition), wall time p50/p95, peak RSS, failure rates and image quality; same scene and camera, record mismatched features. Include overhead of conversion, readback, PNG encoding and transfer. Compare against existing warm headless workflow and separately measure actual agent tokens, not text length alone.
- Require reproducible visual fixtures and intentional failure cases; worker protocol errors, timeout, strict FAIL, malformed output and unsupported materials must not silently become PASS.
- Keep the six runtime cameras, independent blind visual critic, approved worldwide grass master, actual target-phone WebGPU and flagged WebGL2 checks, and existing frame-interval gates in [visual review](../process/visual-review.md). Offline rendering cannot approve a gameplay visual PR. No new mandatory CI or policy change is proposed.

**Decision:** retain Three.js/WebGPU/TSL and WebGL2 fallback. Investigate compact evidence first; consider an optional offline comparison spike only after a separate implementation decision. No runtime changes, assets, new dependencies, or benchmark runs in this research PR. Rollback: revert the documentation changes.
