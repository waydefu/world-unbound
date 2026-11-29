/** Paired image diagnostics, not a quality gate. Requires stage1 captures at identical conditions.
 * node tools/turf-score.mjs DIR current-depth continuity-depth
 * WU_CHROMIUM can select the same browser binary used for captures.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { chromium } from 'playwright';
import { assertModeExperiment, assertManifestExperiment, experimentFromUrl, experimentTelemetry } from './turf-experiment.mjs';

const [dir, baseMode, testMode, ...extra] = process.argv.slice(2);
if (!dir || !baseMode || !testMode || baseMode === testMode || extra.length) {
  console.error('Usage: node tools/turf-score.mjs DIR BASE_MODE TEST_MODE');
  process.exit(2);
}
const load = async file => JSON.parse(await readFile(file, 'utf8'));
const manifest = await load(join(dir, 'manifest.json'));
const captures = manifest.captures;
assert(Array.isArray(captures), 'Stage 1 capture manifest required');
const key = c => JSON.stringify([c.site, c.view, c.motion, c.elapsedMs, c.backend]);
function byMode(mode) {
  const entries = captures.filter(c => c.mode === mode);
  const index = new Map(entries.map(c => [key(c), c]));
  assert.equal(index.size, entries.length, `Duplicate capture for ${mode}`);
  return index;
}
const base = byMode(baseMode);
const test = byMode(testMode);
const pairs = [];
const rejected = [];
for (const [mode, entries] of [[baseMode, base], [testMode, test]]) {
  if (!entries.size) rejected.push({ mode, reason: `No accepted captures for ${mode}` });
}

function fixedFile(name) {
  assert(typeof name === 'string' && basename(name) === name && name !== '.' && name !== '..', 'Invalid capture file name');
  return join(dir, name);
}

// Validate the underlying telemetry, not merely the capture filename or URL.
async function captureInfo(c) {
  const r = await load(fixedFile(c.telemetry));
  const turf = r.world?.grass?.worldTurf;
  assert(turf && turf.overflow === false && turf.trial && !turf.reference, 'Scoring needs a non-reference world-turf capture without overflow');
  assert.equal(r.backend.active, c.backend, 'Backend fell back or mismatched');
  assert.equal(r.params.backend, c.backend, 'Requested backend mismatch');
  assert(['webgpu', 'webgl2'].includes(c.backend), 'Unknown backend');
  assert(Number.isSafeInteger(c.elapsedMs) && c.elapsedMs >= 0 && typeof c.motion === 'boolean', 'Invalid capture time/motion');
  assert.equal(r.params.turfSite, c.site, 'Turf site mismatch');
  assert.equal(r.params.turfView, c.view, 'Turf view mismatch');
  assert.equal(r.params.walk, c.motion, 'Motion mismatch');
  assert.equal(r.params.captureMs, c.elapsedMs, 'Capture time mismatch');
  assert.equal(r.viewport.renderScale, 1, 'Render scale mismatch');
  assert.equal(r.viewport.renderScaleLocked, true, 'Render scale not locked');
  assert.equal(turf.ribbonLod?.mode, c.actualRibbon, 'Actual ribbon mode mismatch');
  assert(c.actualRibbon, 'Missing actual ribbon mode');
  assert(c.frameStats?.stdDev >= 4 && c.frameStats?.colours >= 12, 'Missing/blank capture frame stats');
  assert.equal(r.params.turfRibbon, c.requestedRibbon, 'Requested ribbon mode mismatch');
  const requested = experimentFromUrl(c.url);
  assertModeExperiment(c.mode, requested);
  const experiment = experimentTelemetry(r, requested);
  assertManifestExperiment(c, experiment);
  const pose = r.camera.pose;
  assert(pose?.eye && pose.direction && [...Object.values(pose.eye), ...Object.values(pose.direction), pose.fovDeg, pose.nearM, pose.aspect].every(Number.isFinite), 'Missing/invalid pose');
  assert.deepEqual(pose, c.pose, 'Manifest pose mismatch');
  const buffer = [r.viewport.drawingBufferWidth, r.viewport.drawingBufferHeight];
  assert(buffer.every(v => Number.isSafeInteger(v) && v > 0), 'Invalid buffer dimensions');
  assert.deepEqual(buffer, c.buffer, 'Manifest buffer mismatch');
  const environment = {};
  for (const name of ['day', 'hour', 'weather', 'sunAltitudeDeg', 'moonIllumination', 'exposure', 'windDirDeg', 'windSpeedMs']) {
    const value = r.environment[name];
    assert(name === 'weather' ? typeof value === 'string' : Number.isFinite(value), `Missing environment value: ${name}`);
    assert.equal(value, c[name], `Manifest environment mismatch: ${name}`);
    environment[name] = value;
  }
  // Params differ only in explicitly selected experiment and requested depth/trim; actual mode must still match.
  const { turfContinuity: _continuity, turfContinuityStage: _stage, turfContinuityMask: _mask,
    turfLoad: _load, turfRibbon: _requestedRibbon, ...params } = r.params;
  return {
    effective: experiment.effectiveContinuity, experiment, buffer,
    conditions: { params, pose, buffer, environment, terrainVersion: r.terrainVersion,
      quality: r.quality.tier, backend: r.backend.active, devicePixelRatio: r.viewport.devicePixelRatio,
      actualRibbon: turf.ribbonLod.mode, rangeM: turf.ribbonLod.rangeM,
      trial: turf.trial.mode, detailBlendM: turf.trial.detailBlendM,
      reducedCrownDivisor: turf.trial.reducedCrownDivisor, targetLeavesPerM2: r.world.grass.targetLeavesPerM2 },
  };
}

for (const id of new Set([...base.keys(), ...test.keys()])) {
  const a = base.get(id);
  const b = test.get(id);
  try {
    assert(a && b, 'Missing pair');
    const [ia, ib] = await Promise.all([captureInfo(a), captureInfo(b)]);
    assert.deepEqual(ia.conditions, ib.conditions, 'Unmatched pose, buffer, renderer/trial settings or environment');
    pairs.push({ id, a, b, ia, ib });
  } catch (error) {
    rejected.push({ key: JSON.parse(id), reason: error.message });
  }
}

// Report any explicitly omitted captures in either selected mode, even if both are absent.
for (const omission of [...(manifest.omitted ?? []), ...(manifest.rejected ?? [])]) {
  if ([baseMode, testMode].some(mode => omission.mode ? omission.mode === mode : omission.name?.startsWith(`${mode}-`))) {
    rejected.push({ omitted: omission.name, reason: omission.reason ?? 'Capture omitted',
      image: omission.image ?? null, telemetry: omission.telemetry ?? null, frameStats: omission.frameStats ?? null });
  }
}

const result = {
  schema: 'world-unbound.turf-image-diagnostics/1', baseMode, testMode,
  limitations: [
    'Image-space ROIs are fixed screen rectangles, not measured world distances or guaranteed grass coverage.',
    'This compares identical site/view/time pairs; walk frames are compared within a timestamp, not tracked across pixels.',
    'Scores are descriptive only; improvement in one statistic may reflect blur, darkening, or aliasing rather than better turf.',
    'Reference master is excluded: its 4x4 m patch does not cover the whole scene. Inspect its interior separately.',
    'Exact MSAA sample count is not reported; matching backend and actual ribbon mode is only a proxy.',
    'No real-device performance or objective final quality conclusion follows from software renderer captures.',
  ],
  roi: {
    profile: 'x=0.3125..0.6875, y=0.15..0.95, 16 equal image-space bins (not metres)',
    macro: 'x=0.3125..0.6875, y=0.50..0.95 (lower screen ROI; macro shot only has macro meaning)',
    mid: 'x=0.25..0.75, y=0.15..0.55',
    highPass: 'Y minus 3x3 neighbourhood mean; linear sRGB luminance',
    direction: 'max signed positive correlation across 4 directions, lags 4,8,12,16,24,32 px (at width 1280, scaled to capture width)',
  },
  matched: [], rejected,
};

// Leverage the already-installed browser to decode PNGs at full resolution in sRGB, no extra package.
if (pairs.length) {
  const browser = await chromium.launch({ executablePath: process.env.WU_CHROMIUM });
  try {
    const page = await browser.newPage();
    async function uriFor(c) {
      const bytes = await readFile(fixedFile(c.image));
      return `data:image/png;base64,${bytes.toString('base64')}`;
    }
    for (const { id, a, b, ia, ib } of pairs) {
      try {
        const [baseUri, testUri] = await Promise.all([uriFor(a), uriFor(b)]);
        const m1 = await page.evaluate(imageMetrics, { uri: baseUri, buffer: ia.buffer });
        const m2 = await page.evaluate(imageMetrics, { uri: testUri, buffer: ib.buffer });
        const pixelDiff = await page.evaluate(exactPixelDiff, { baseUri, testUri, buffer: ia.buffer });
        result.matched.push({ key: JSON.parse(id), actualRibbon: a.actualRibbon,
          baseContinuity: ia.effective, testContinuity: ib.effective,
          baseExperiment: ia.experiment, testExperiment: ib.experiment,
          base: m1, test: m2, relative: ratios(m1, m2), pixelDiff });
      } catch (error) {
        rejected.push({ key: JSON.parse(id), reason: error.message });
      }
    }
  } finally {
    await browser.close();
  }
}
console.log(JSON.stringify(result, null, 2));
// Refusal to compare is not a quality judgement, and incomplete pairs must never appear successful.
if (rejected.length || !result.matched.length) process.exitCode = 1;

function ratios(a, b) {
  const ratio = (x, y) => x > 1e-9 ? y / x : null;
  return {
    maxLogMedianStep: ratio(a.maxLogMedianStep, b.maxLogMedianStep),
    macroMedianY: ratio(a.macro.medianY, b.macro.medianY),
    macroHighPassRms: ratio(a.macro.highPassRms, b.macro.highPassRms),
    midMedianY: ratio(a.mid.medianY, b.mid.medianY),
    midHighPassRms: ratio(a.mid.highPassRms, b.mid.highPassRms),
    midDirectionalPeak: ratio(a.midDirectionalPeak.correlation, b.midDirectionalPeak.correlation),
  };
}

// Runs in the browser; only the numeric summaries cross the Playwright boundary.
async function imageMetrics({ uri, buffer }) {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const [width, height] = buffer;
  if (image.width !== width || image.height !== height) throw new Error('PNG dimensions differ from telemetry');
  if (width < 64 || height < 64) throw new Error('Capture too small for ROI diagnostics');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  const lut = Float64Array.from({ length: 256 }, (_, i) => {
    const s = i / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  });
  const y = new Float32Array(width * height);
  for (let i = 0; i < y.length; i++) y[i] = .2126 * lut[data[i * 4]] + .7152 * lut[data[i * 4 + 1]] + .0722 * lut[data[i * 4 + 2]];
  const residual = new Float32Array(y.length);
  for (let row = 1; row < height - 1; row++) for (let col = 1; col < width - 1; col++) {
    const i = row * width + col;
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) sum += y[i + j * width + k];
    residual[i] = y[i] - sum / 9;
  }
  function rect(x0, x1, y0, y1) {
    return { x0: Math.max(1, Math.floor(x0 * width)), x1: Math.min(width - 1, Math.floor(x1 * width)),
      y0: Math.max(1, Math.floor(y0 * height)), y1: Math.min(height - 1, Math.floor(y1 * height)) };
  }
  function stats(r) {
    const samples = new Float32Array((r.x1 - r.x0) * (r.y1 - r.y0));
    let i = 0;
    let energy = 0;
    for (let row = r.y0; row < r.y1; row++) for (let col = r.x0; col < r.x1; col++) {
      const p = row * width + col;
      samples[i++] = y[p];
      energy += residual[p] ** 2;
    }
    if (!i) throw new Error('Empty diagnostic ROI');
    samples.sort();
    return { medianY: (samples[Math.floor((i - 1) / 2)] + samples[Math.floor(i / 2)]) / 2,
      highPassRms: Math.sqrt(energy / i) };
  }
  const profile = Array.from({ length: 16 }, (_, i) => ({
    y0: (.15 + i * .05), y1: (.15 + (i + 1) * .05),
    ...stats(rect(.3125, .6875, .15 + i * .05, .15 + (i + 1) * .05)),
  }));
  // Max box-to-box log-luminance change, insensitive to uniform linear multiplication.
  const logSteps = profile.slice(1).map((b, i) => Math.abs(Math.log(Math.max(b.medianY, 1e-6) / Math.max(profile[i].medianY, 1e-6))));
  const peak = Math.max(...logSteps);
  const midRect = rect(.25, .75, .15, .55);
  const midDirectionalPeak = { correlation: 0, dx: 0, dy: 0 };
  // Pearson correlation of high-pass residuals at an offset; fixed sampling across A/B.
  const lags = [...new Set([4, 8, 12, 16, 24, 32].map(v => Math.max(2, Math.round(v * width / 1280))))];
  for (const lag of lags) for (const [dx, dy] of [[lag, 0], [0, lag], [lag, lag], [lag, -lag]]) {
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
    for (let row = Math.max(midRect.y0, midRect.y0 - dy); row < Math.min(midRect.y1, midRect.y1 - dy); row += 2) {
      for (let col = midRect.x0; col < midRect.x1 - dx; col += 2) {
        const p = row * width + col;
        const u = residual[p], v = residual[p + dy * width + dx];
        n++; a += u; b += v; aa += u * u; bb += v * v; ab += u * v;
      }
    }
    const d = Math.sqrt(Math.max(0, aa - a * a / n) * Math.max(0, bb - b * b / n));
    const score = d > 1e-12 ? (ab - a * b / n) / d : 0;
    if (score > midDirectionalPeak.correlation) Object.assign(midDirectionalPeak, { correlation: score, dx, dy });
  }
  return { profile, maxLogMedianStep: peak, peakStepAtY: profile[logSteps.indexOf(peak) + 1].y0,
    macro: stats(rect(.3125, .6875, .5, .95)), mid: stats(midRect), midDirectionalPeak };
}

// Exact decoded RGBA parity; compare image pixels, not compressed PNG bytes.
async function exactPixelDiff({ baseUri, testUri, buffer }) {
  const [width, height] = buffer;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  const pixels = async uri => {
    const image = new Image();
    image.src = uri;
    await image.decode();
    if (image.width !== width || image.height !== height) throw new Error('PNG dimensions differ from telemetry');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  };
  const a = await pixels(baseUri);
  const b = await pixels(testUri);
  let differingPixels = 0;
  let maxChannelDelta = 0;
  let absoluteDelta = 0;
  for (let i = 0; i < a.length; i += 4) {
    let maxDelta = 0;
    for (let j = 0; j < 4; j++) {
      const delta = Math.abs(a[i + j] - b[i + j]);
      maxDelta = Math.max(maxDelta, delta);
      absoluteDelta += delta;
    }
    if (maxDelta > 0) differingPixels++;
    maxChannelDelta = Math.max(maxChannelDelta, maxDelta);
  }
  return { differingPixels, totalPixels: width * height,
    identicalFraction: 1 - differingPixels / (width * height), maxChannelDelta,
    meanAbsoluteChannelDelta: absoluteDelta / a.length };
}
