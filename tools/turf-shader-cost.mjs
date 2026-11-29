/**
 * Headless static shader-cost comparison for the Stage 1 turf continuity trial.
 *
 * Captures real WGSL/GLSL submissions before the app runs. This does not
 * measure GPU execution time, bandwidth, dynamic fetch counts or phone FPS.
 * Use the same production build for both candidates, and capture one camera
 * at a time. The original turf-capture tool remains the visual acceptance gate.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright';

const help = `Usage: node tools/turf-shader-cost.mjs [directory] [both|webgpu|webgl2] [site] [view] [--sources] [--baseline-only] [--static-only]
Defaults: out/turf-cost both slope standing
WU_BASE: production preview URL (default http://127.0.0.1:4174/world-unbound/)
WU_CAPTURE_REVISION: revision of the SERVED build (not inferred from this tool's checkout)
WU_CHROMIUM: optional Chromium executable
WU_TURF_WIDTH / WU_TURF_HEIGHT: viewport, default 640 × 360
WU_TURF_COST_TIMEOUT_MS: timeout per page, default 300000
--sources: also save the captured shader sources
--baseline-only: capture an older build; never issue a comparison verdict
--static-only: stop at first ready frame; omit geometry readback and population verdict
Output: shader-cost.json, including failures, static call-site counts and actual modes.
`;
const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(help);
  process.exit(0);
}
const [dir = 'out/turf-cost', backendArg = 'both', site = 'slope', view = 'standing', ...extra] = argv.filter(arg => !arg.startsWith('--'));
const sources = argv.includes('--sources');
const baselineOnly = argv.includes('--baseline-only');
const staticOnly = argv.includes('--static-only');
const backends = backendArg === 'both' ? ['webgl2', 'webgpu'] : [backendArg];
if (extra.length || argv.some(arg => arg.startsWith('--') && !['--sources', '--baseline-only', '--static-only'].includes(arg))
  || !backends.every(backend => ['webgl2', 'webgpu'].includes(backend))) throw new Error(help);
const origin = process.env.WU_BASE ?? 'http://127.0.0.1:4174/world-unbound/';
const width = Number(process.env.WU_TURF_WIDTH ?? 640);
const height = Number(process.env.WU_TURF_HEIGHT ?? Math.round(width * 9 / 16));
const timeout = Number(process.env.WU_TURF_COST_TIMEOUT_MS ?? 300_000);
if (![width, height, timeout].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('Invalid viewport or timeout');
const settings = {
  q: 'med', cam: '6', hud: '0', day: '6', hour: '13', wx: 'clear', exposure: '1.428', scale: '1',
  turfSite: site, turfView: view, captureMs: '0', walk: '0', sward: 'world',
  turfLod: '20', turfTrial: 'canopy', turfRibbon: 'depth', turfFrame: 'surface', turfStats: staticOnly ? '0' : '1',
};

function gitRevision() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); }
  catch { return null; }
}
const project = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const output = {
  schema: 'world-unbound.turf-shader-cost/1',
  startedAt: new Date().toISOString(),
  producer: {
    toolGitRevision: gitRevision(),
    servedBuildRevision: process.env.WU_CAPTURE_REVISION ?? null,
    localThreeDependency: project.dependencies.three,
    localPlaywrightDependency: project.devDependencies.playwright,
    node: process.version,
  },
  origin, viewport: { width, height, deviceScaleFactor: 1 }, settings, baselineOnly, staticOnly,
  limitations: [
    'SwiftShader headless: never a device FPS or GPU time verdict.',
    'Counts are static built-in call sites (including helper functions), not executed operations or bytes.',
    'Absolute GPU indirect triangles are taken from turfStats readback, not renderer.info alone.',
    'Static-only mode does not assert complete GPU populations or draw counts; it is a shader-site check only.',
    'Shader pairing uses named turf varyings, WGSL labels and linked GLSL CDLOD vertex + canopy fragment signatures; ambiguous matches fail.',
  ],
  results: [],
};
await mkdir(dir, { recursive: true });

/** Runs in the page, before the app uses either graphics API. */
function installHooks({ backend, staticOnly }) {
  const records = [];
  const errors = [];
  const state = { records, errors, hooks: [], frame: null };
  window.__turfShaderCost = state;
  const wrap = (prototype, name, replacement) => {
    const original = prototype?.[name];
    if (typeof original !== 'function') {
      errors.push(`Unavailable hook: ${name}`);
      return;
    }
    try {
      prototype[name] = function (...args) { return replacement.call(this, original, args); };
      if (prototype[name] === original) throw new Error('not replaced');
      state.hooks.push(name);
    } catch (error) {
      errors.push(`Could not install ${name}: ${error.message}`);
    }
  };
  const familyFromSource = source => {
    if (/\bworldTurf(?:Pigment|Height|Normal)\b/.test(source)) return 'native';
    if (/\bturfRibbon(?:Tip|Normal)\b/.test(source)) return 'ribbon';
    return null;
  };
  const mark = (record, family) => {
    if (record && family && !record.families.includes(family)) record.families.push(family);
  };
  if (backend === 'webgpu') {
    const modules = new WeakMap();
    wrap(window.GPUDevice?.prototype, 'createShaderModule', function (original, args) {
      const descriptor = args[0];
      const source = String(descriptor.code);
      const label = String(descriptor.label ?? '');
      const stage = /@vertex\s*\b/.test(source) ? 'vertex' : /@fragment\s*\b/.test(source) ? 'fragment' : /@compute\s*\b/.test(source) ? 'compute' : 'unknown';
      const record = { stage, label, source, families: [] };
      mark(record, familyFromSource(source) ?? (/^(vertex|fragment)_terrain$/.test(label) ? 'terrain' : null));
      const module = original.apply(this, args);
      modules.set(module, record);
      records.push(record);
      return module;
    });
    // Labels alone can be ambiguous when three.js reuses a programmable stage.
    const notePipeline = (original, args, device) => {
      const pipeline = args[0];
      const vertex = modules.get(pipeline.vertex?.module);
      const fragment = modules.get(pipeline.fragment?.module);
      const label = String(pipeline.label ?? '');
      const explicitFamily = /renderPipeline_terrain_\d+$/.test(label) ? 'terrain' : null;
      const family = explicitFamily ?? familyFromSource(fragment?.source ?? '') ?? familyFromSource(vertex?.source ?? '');
      mark(vertex, family);
      mark(fragment, family);
      return original.apply(device, args);
    };
    for (const method of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      wrap(window.GPUDevice?.prototype, method, function (original, args) { return notePipeline(original, args, this); });
    }
  } else {
    const prototype = window.WebGL2RenderingContext?.prototype;
    const stages = new WeakMap();
    const shaders = new WeakMap();
    const attached = new WeakMap();
    wrap(prototype, 'createShader', function (original, args) {
      const shader = original.apply(this, args);
      if (shader) stages.set(shader, args[0] === this.VERTEX_SHADER ? 'vertex' : args[0] === this.FRAGMENT_SHADER ? 'fragment' : 'unknown');
      return shader;
    });
    wrap(prototype, 'shaderSource', function (original, args) {
      const [shader, code] = args;
      const source = String(code);
      const record = { stage: stages.get(shader) ?? 'unknown', label: '', source, families: [] };
      mark(record, familyFromSource(source));
      shaders.set(shader, record);
      records.push(record);
      return original.apply(this, args);
    });
    wrap(prototype, 'attachShader', function (original, args) {
      const [program, shader] = args;
      const list = attached.get(program) ?? [];
      list.push(shader);
      attached.set(program, list);
      return original.apply(this, args);
    });
    wrap(prototype, 'linkProgram', function (original, args) {
      const list = (attached.get(args[0]) ?? []).map(shader => shaders.get(shader)).filter(Boolean);
      const vertex = list.find(record => record.stage === 'vertex');
      const fragment = list.find(record => record.stage === 'fragment');
      // CDLOD shadow-only programs use the same attributes but no canopy samples.
      const terrain = /\bnodeInfo\b/.test(vertex?.source ?? '') && /\bnodeEdge\b/.test(vertex?.source ?? '')
        && /\btextureGrad\s*\(/.test(fragment?.source ?? '');
      const family = terrain ? 'terrain' : familyFromSource(fragment?.source ?? '') ?? familyFromSource(vertex?.source ?? '');
      for (const record of list) mark(record, family);
      return original.apply(this, args);
    });
  }

  // Follow turf-capture's fixed-time RAF freeze, but wait for actual indirect
  // counts as well; no screenshot readback is needed for this static analysis.
  const next = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => next(time => {
    if (state.frame) return;
    const ready = window.__wu?.ready();
    callback(time);
    if (!ready) return;
    const report = window.__wu.report();
    const turf = report.world?.grass?.worldTurf;
    if (staticOnly || (report.world?.grass?.triangleCountComplete && turf?.trial?.full?.triangles != null && turf.trial.folded?.triangles != null)) {
      state.frame = report;
    }
  });
}

const textureFunctions = /\b(textureLoad|textureSample(?:BaseClampToEdge|Bias|CompareLevel|Compare|Grad|Level)?|textureGather(?:Compare)?|texelFetch(?:Offset)?|texture(?:ProjLodOffset|ProjGradOffset|ProjOffset|LodOffset|GradOffset|ProjLod|ProjGrad|Offset|Lod|Grad|Proj)?|textureGather(?:Offset|Offsets)?)\s*\(/g;
const controls = /\b(if|for|while|switch)\s*\(|\bdiscard\b/g;
const sfu = /\b(pow|exp2?|log2?|sqrt|inverseSqrt|inversesqrt|sin|cos|length|normalize)\s*\(/g;
function histogram(source, regex) {
  const counts = {};
  for (const match of source.matchAll(regex)) {
    const name = match[1] ?? match[0].trim();
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}
const sum = object => Object.values(object).reduce((acc, value) => acc + value, 0);
function summarize(records) {
  const unique = new Map();
  for (const record of records) {
    const hash = createHash('sha256').update(record.source).digest('hex');
    const key = [record.stage, hash].join(':');
    const existing = unique.get(key);
    if (existing) {
      if (record.label && !existing.labels.includes(record.label)) existing.labels.push(record.label);
      for (const family of record.families) if (!existing.families.includes(family)) existing.families.push(family);
      continue;
    }
    const code = record.source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const textureCalls = histogram(code, textureFunctions);
    unique.set(key, {
      hash, stage: record.stage, labels: record.label ? [record.label] : [], families: [...record.families],
      sourceBytes: Buffer.byteLength(record.source), source: record.source,
      textureCalls, fetchCallSites: sum(textureCalls), controlFlow: histogram(code, controls),
      specialMath: histogram(code, sfu),
      // Metadata, not a GPU count: record declared named turf varyings where visible.
      namedTurfVaryings: [...new Set(code.match(/\b(?:worldTurf|turfRibbon)[A-Z]\w*/g) ?? [])].sort(),
      observedThreeRevision: record.source.match(/three\.js\s+r(\d+)/i)?.[1] ?? null,
    });
  }
  return [...unique.values()].sort((a, b) => `${a.stage}:${a.hash}`.localeCompare(`${b.stage}:${b.hash}`));
}

function conditions(report) {
  const { day, hour, weather, sunAltitudeDeg, moonIllumination, exposure, windDirDeg, windSpeedMs } = report.environment;
  return {
    backend: report.backend.active, actualRibbon: report.world.grass.worldTurf.ribbonLod.mode,
    camera: report.camera.pose, q: report.quality.tier, day, hour, weather, sunAltitudeDeg, moonIllumination,
    exposure, windDirDeg, windSpeedMs, buffer: [report.viewport.drawingBufferWidth, report.viewport.drawingBufferHeight],
    renderScale: report.viewport.renderScale, locked: report.viewport.renderScaleLocked,
  };
}
function population(report) {
  const grass = report.world.grass;
  const turf = grass.worldTurf;
  return {
    worldDrawCalls: report.world.drawCalls, worldReportedTriangles: report.world.triangles,
    turfDrawCalls: turf.drawCalls, fullCrowns: turf.trial.full.crowns, fullTriangles: turf.trial.full.triangles,
    foldedCrowns: turf.trial.folded.crowns, foldedTriangles: turf.trial.folded.triangles,
    ribbonCells: turf.ribbonLod.cells, ribbonTriangles: turf.ribbonLod.triangles,
    logicalLeavesPerM2: grass.targetLeavesPerM2, grassSubmittedTriangles: grass.submittedTriangles,
  };
}
function checkMode(report, backend, mode) {
  const turf = report?.world?.grass?.worldTurf;
  const errors = [];
  if (report?.backend?.active !== backend) errors.push('Requested backend is not active');
  if (report?.backend?.deviceLostCount !== 0) errors.push('Device lost during capture');
  if (report?.quality?.tier !== 'med' || report?.viewport?.renderScale !== 1 || !report?.viewport?.renderScaleLocked) errors.push('Medium scale1 was not locked');
  if (report?.params?.turfFrame !== 'surface' || report.params?.turfRibbon !== 'depth' || report.params?.captureMs !== 0
    || report.params?.turfSite !== site || report.params?.turfView !== view || report.params?.walk) errors.push('Incorrect fixed capture parameters');
  if (turf?.reference !== false || turf?.trial?.mode !== 'canopy' || turf?.ribbonLod?.rangeM !== 20 || turf?.overflow !== false) errors.push('Unexpected turf mode or overflow');
  const allowed = backend === 'webgpu' ? ['depth', 'trim'] : ['trim'];
  if (!allowed.includes(turf?.ribbonLod?.mode)) errors.push('Unexpected actual ribbon mode');
  if (mode === 'continuity' && turf?.trial?.continuity !== true) errors.push('Continuity not active in telemetry');
  if (mode === 'baseline' && turf?.trial?.continuity === true) errors.push('Baseline unexpectedly enables continuity');
  if (!staticOnly && (!report?.world?.grass?.triangleCountComplete || turf?.submittedTriangles == null
    || turf?.trial?.full?.triangles == null || turf?.trial?.folded?.triangles == null)) errors.push('Indirect triangle counts not complete');
  if (report?.world?.grass?.targetLeavesPerM2 !== 79524) errors.push('Logical mother-model density changed');
  return errors;
}

async function capture(browser, backend, mode) {
  const url = new URL(origin);
  url.search = new URLSearchParams({ ...settings, backend, ...(mode === 'continuity' ? { turfContinuity: '1' } : {}) });
  const captured = { mode, backend, url: url.href, problems: [] };
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('pageerror', error => captured.problems.push(`pageerror: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') captured.problems.push(`console.error: ${message.text()}`); });
  page.on('requestfailed', request => captured.problems.push(`request failed: ${request.url()}`));
  page.on('response', response => { if (response.status() >= 400) captured.problems.push(`HTTP ${response.status()}: ${response.url()}`); });
  try {
    await page.addInitScript(installHooks, { backend, staticOnly });
    await page.goto(url.href, { timeout });
    await page.waitForFunction(() => window.__turfShaderCost?.frame || document.querySelector('#boot-message')?.textContent.startsWith('Could not start'),
      null, { timeout, polling: 250 });
    const { records, errors, hooks, frame } = await page.evaluate(() => window.__turfShaderCost);
    captured.hooks = hooks;
    captured.problems.push(...errors);
    captured.report = frame;
    if (!frame) throw new Error(await page.locator('#boot-message').textContent() ?? 'No captured report');
    captured.problems.push(...checkMode(frame, backend, mode));
    captured.conditions = conditions(frame);
    captured.population = population(frame);
    const summaries = summarize(records);
    captured.shaders = summaries.map(({ source: _source, ...rest }) => rest);
    if (sources) {
      const sourceDir = join(dir, `${backend}-${mode}-sources`);
      await mkdir(sourceDir, { recursive: true });
      for (const shader of summaries) {
        await writeFile(join(sourceDir, `${shader.stage}-${shader.hash}.${backend === 'webgpu' ? 'wgsl' : 'glsl'}`), shader.source);
      }
    }
    for (const family of ['native', 'ribbon', 'terrain']) {
      for (const stage of ['vertex', 'fragment']) {
        if (!captured.shaders.some(shader => shader.stage === stage && shader.families.includes(family))) {
          captured.problems.push(`Missing ${family} ${stage} shader; cannot verify static costs`);
        }
      }
    }
    if (captured.shaders.some(shader => shader.stage === 'unknown')) captured.problems.push('Unknown shader stage');
  } catch (error) {
    captured.problems.push(error.message);
  } finally {
    await page.close();
  }
  captured.status = captured.problems.length ? 'fail' : 'captured';
  console.log(`${backend}/${mode}: ${captured.status} (${captured.shaders?.length ?? 0} unique shaders)`);
  return captured;
}

function compare(baseline, continuity) {
  const verdict = { status: 'fail', problems: [], matches: [], unmatched: [] };
  if (baseline.status !== 'captured' || continuity.status !== 'captured') {
    verdict.problems.push('One or both captures failed');
    return verdict;
  }
  if (!isDeepStrictEqual(baseline.conditions, continuity.conditions)) verdict.problems.push('Camera, lighting, buffer or actual ribbon mode differs');
  verdict.populationCompared = !staticOnly;
  if (!staticOnly && !isDeepStrictEqual(baseline.population, continuity.population)) verdict.problems.push('Population, draw or submitted/reported triangle counts differ');
  for (const family of ['native', 'ribbon', 'terrain']) for (const stage of ['vertex', 'fragment']) {
    const group = shaders => shaders.filter(shader => shader.stage === stage && shader.families.includes(family));
    const b = group(baseline.shaders);
    const c = group(continuity.shaders);
    const match = (before, after, identity) => {
      const delta = after.fetchCallSites - before.fetchCallSites;
      verdict.matches.push({
        family, stage, identity, before: before.hash, after: after.hash,
        beforeFetch: before.fetchCallSites, afterFetch: after.fetchCallSites, delta,
        beforeControls: before.controlFlow, afterControls: after.controlFlow,
      });
      if (delta > 0) verdict.problems.push(`${family}/${stage}: added ${delta} static texture call site(s)`);
    };
    // Exact source hashes first (often native stages); only pair changed
    // sources when the remaining family+stage has a unique match.
    const remainingB = b.filter(before => {
      const after = c.find(shader => shader.hash === before.hash);
      if (after) match(before, after, 'same-source');
      return !after;
    });
    const remainingC = c.filter(after => !b.some(before => before.hash === after.hash));
    if (remainingB.length === 1 && remainingC.length === 1) match(remainingB[0], remainingC[0], 'unique-family-stage');
    else if (remainingB.length || remainingC.length) {
      verdict.unmatched.push({ family, stage, baseline: remainingB.map(shader => shader.hash), continuity: remainingC.map(shader => shader.hash) });
      verdict.problems.push(`${family}/${stage}: unmatched or ambiguous static shader pairing`);
    }
  }
  // Non-target shaders are listed in each capture. Guard against changes in
  // their number and aggregate static fetch counts without overclaiming that
  // generated shader identifiers are stable across materials.
  const other = capture => {
    const groups = {};
    for (const shader of capture.shaders.filter(shader => shader.families.length === 0)) {
      (groups[shader.stage] ??= []).push(shader.fetchCallSites);
    }
    for (const values of Object.values(groups)) values.sort((a, b) => a - b);
    return groups;
  };
  verdict.otherStaticFetchSites = { baseline: other(baseline), continuity: other(continuity) };
  if (!isDeepStrictEqual(verdict.otherStaticFetchSites.baseline, verdict.otherStaticFetchSites.continuity)) {
    verdict.problems.push('Unclassified shader stage counts or static texture call sites differ');
  }
  verdict.status = verdict.problems.length ? 'fail' : 'pass';
  return verdict;
}

for (const backend of backends) {
  const result = { backend, chromium: null, captures: [], comparison: null };
  output.results.push(result);
  try {
    const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
    if (backend === 'webgpu') args.push('--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader');
    // A heavy grass WebGPU device can retain large allocations after page.close().
    // Isolate each capture in a fresh browser; do not compare different browser builds.
    for (const mode of baselineOnly ? ['baseline'] : ['baseline', 'continuity']) {
      const browser = await chromium.launch({ executablePath: process.env.WU_CHROMIUM, args });
      try {
        const version = browser.version();
        if (result.chromium && result.chromium !== version) throw new Error('Chromium build changed between captures');
        result.chromium = version;
        result.captures.push(await capture(browser, backend, mode));
      } finally {
        await browser.close();
      }
    }
    if (!baselineOnly) result.comparison = compare(...result.captures);
    result.status = baselineOnly ? (result.captures[0].status === 'captured' ? 'baseline-only' : 'fail') : result.comparison.status;
  } catch (error) {
    result.error = error.message;
    result.status = 'fail';
  }
  await writeFile(join(dir, 'shader-cost.json'), JSON.stringify(output, null, 2) + '\n');
}
output.finishedAt = new Date().toISOString();
output.status = output.results.some(result => result.status === 'fail') ? 'fail' : baselineOnly ? 'baseline-only' : staticOnly ? 'static-only-pass' : 'pass';
await writeFile(join(dir, 'shader-cost.json'), JSON.stringify(output, null, 2) + '\n');
console.log(`Shader cost ${output.status}: ${join(dir, 'shader-cost.json')}`);
if (output.status === 'fail') process.exitCode = 1;
