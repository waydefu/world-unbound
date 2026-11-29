import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertModeExperiment, assertManifestExperiment, experimentFromUrl,
  experimentTelemetry, stageTwoModes } from './turf-experiment.mjs';

const url = query => `https://test.invalid/?${query}`;
const report = (params, trial) => ({ params, world: { grass: { worldTurf: { trial } } } });

test('historical B2 telemetry and manifest use legacy boolean without pretending to be stage2', () => {
  const requested = experimentFromUrl(url('turfContinuity=1'));
  const actual = experimentTelemetry(report({ turfContinuity: true }, { continuity: true }), requested);
  assert.equal(actual.effectiveContinuityStage, 1);
  assertManifestExperiment({ requestedContinuity: true, effectiveContinuity: true }, actual);
  assert.throws(() => assertManifestExperiment({ requestedContinuity: true }, actual));
  assert.throws(() => experimentTelemetry(report({ turfContinuity: true }, { continuity: true }),
    experimentFromUrl(url('turfContinuity=2&turfContinuityMask=0'))));
});

test('new stage2 telemetry must match requested mask and effective surface incidence', () => {
  const params = { turfContinuity: true, turfContinuityStage: 2, turfContinuityMask: 2, turfFrame: 'surface' };
  const trial = { continuity: true, continuityStage: 2, continuityMask: 2, localIncidence: true };
  const requested = experimentFromUrl(url('turfContinuity=2&turfContinuityMask=2'));
  const actual = experimentTelemetry(report(params, trial), requested);
  assert.equal(actual.effectiveLocalIncidence, true);
  assertManifestExperiment(actual, actual);
  assert.throws(() => assertManifestExperiment({ ...actual, effectiveContinuityMask: 0 }, actual));
  assert.throws(() => experimentTelemetry(report(params, { ...trial, localIncidence: undefined }), requested));
  assert.throws(() => experimentTelemetry(report(params, { ...trial, continuityMask: 1 }), requested));
  for (const disabled of [{ turfRibbon: 'solid' }, { turfOff: 'ribbon' }, { turfFrame: 'upright' }]) {
    assert.throws(() => experimentTelemetry(report({ ...params, ...disabled }, trial), requested));
    assert.equal(experimentTelemetry(report({ ...params, ...disabled }, { ...trial, localIncidence: undefined }), requested).effectiveLocalIncidence, false);
  }
});

test('stage2 mask0 requires explicit telemetry even though mask is zero', () => {
  const params = { turfContinuity: true, turfContinuityStage: 2, turfContinuityMask: 0 };
  const trial = { continuity: true, continuityStage: 2, continuityMask: 0 };
  const requested = experimentFromUrl(url('turfContinuity=2&turfContinuityMask=0'));
  const actual = experimentTelemetry(report(params, trial), requested);
  assertManifestExperiment(actual, actual);
  assert.throws(() => experimentTelemetry(report(params, { ...trial, continuityMask: undefined }), requested));
  assert.throws(() => experimentTelemetry(report({ ...params, turfContinuityMask: undefined }, trial), requested));
});

test('direct load is independently requested, effective and audited', () => {
  const params = { turfContinuity: true, turfLoad: true };
  const requested = experimentFromUrl(url('turfContinuity=1&turfLoad=1'));
  const trial = { continuity: true, directLoad: true };
  const actual = experimentTelemetry(report(params, trial), requested);
  assertModeExperiment('continuity-depth-load', requested);
  assertManifestExperiment(actual, actual);
  assert.throws(() => assertModeExperiment('continuity-depth', requested));
  assert.throws(() => experimentTelemetry(report(params, { continuity: true }), requested));
});

test('AA is the same B2 experiment; all stage2 masks have exact mode names', () => {
  const modes = stageTwoModes({ turfRibbon: 'depth' }, { turfRibbon: 'trim' });
  assert.deepEqual(modes['continuity-aa-depth'], { turfRibbon: 'depth', turfContinuity: '1' });
  for (const [name, flags] of Object.entries(modes)) {
    assertModeExperiment(name, experimentFromUrl(url(new URLSearchParams(flags))));
  }
  assert.deepEqual(experimentFromUrl(url('turfContinuity=2')), { stage: 2, mask: 7, load: false });
  for (const bad of ['turfContinuity=2&turfContinuityMask=8', 'turfContinuity=1&turfContinuityMask=1', 'turfLoad=yes']) {
    assert.throws(() => experimentFromUrl(url(bad)));
  }
});

test('baseline without stage telemetry stays baseline', () => {
  const requested = experimentFromUrl(url(''));
  assertModeExperiment('current-depth', requested);
  const actual = experimentTelemetry(report({}, {}), requested);
  assertManifestExperiment({}, actual);
  assert.throws(() => experimentTelemetry(report({}, { continuity: true }), requested));
});
