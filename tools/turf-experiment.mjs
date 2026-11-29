/** Shared Stage 1/2 capture and score flag validation; historical captures remain readable. */
import assert from 'node:assert/strict';

export function experimentFromUrl(url) {
  const p = new URL(url).searchParams;
  const flag = p.get('turfContinuity');
  assert(flag === null || ['0', '1', '2'].includes(flag), 'Unexpected continuity query flag');
  const stage = flag === '2' ? 2 : flag === '1' ? 1 : 0;
  const rawMask = p.get('turfContinuityMask');
  assert(rawMask === null || (stage === 2 && /^[0-7]$/.test(rawMask)), 'Invalid continuity comparison mask');
  const mask = stage === 2 ? Number(rawMask ?? '7') : 0;
  const rawLoad = p.get('turfLoad');
  assert(rawLoad === null || ['0', '1'].includes(rawLoad), 'Invalid direct-load flag');
  return { stage, mask, load: rawLoad === '1' };
}

export function assertModeExperiment(mode, requested) {
  const stage2 = /^stage2-([0-7])-(depth|trim)(-load)?$/.exec(mode);
  const expected = stage2
    ? { stage: 2, mask: Number(stage2[1]), load: Boolean(stage2[3]) }
    : { stage: mode.startsWith('continuity-') ? 1 : 0, mask: 0, load: mode.endsWith('-load') };
  assert.deepEqual(requested, expected, 'Comparison mode and requested experiment mismatch');
}

export function experimentTelemetry(report, requested) {
  const p = report.params;
  const trial = report.world?.grass?.worldTurf?.trial;
  const requestedStage = p.turfContinuityStage ?? (p.turfContinuity === true ? 1 : 0);
  const effectiveStage = trial?.continuityStage ?? (trial?.continuity === true ? 1 : 0);
  const requestedMask = p.turfContinuityMask ?? 0;
  const effectiveMask = trial?.continuityMask ?? 0;
  const requestedLoad = p.turfLoad === true;
  const effectiveLoad = trial?.directLoad === true;
  const continuity = requested.stage > 0;
  const localIncidence = requested.stage === 2 && (requested.mask & 2) !== 0
    && p.turfFrame === 'surface' && p.turfRibbon !== 'solid' && p.turfOff !== 'ribbon';
  assert.deepEqual({ stage: requestedStage, mask: requestedMask, load: requestedLoad }, requested, 'Requested experiment telemetry mismatch');
  assert.deepEqual({ stage: effectiveStage, mask: effectiveMask, load: effectiveLoad }, requested, 'Effective experiment telemetry mismatch');
  assert.equal(p.turfContinuity === true, continuity, 'Continuity parameter mismatch');
  assert.equal(trial?.continuity === true, continuity, 'Continuity not effective as requested');
  assert.equal(trial?.localIncidence === true, localIncidence, 'Local incidence not effective as requested');
  if (requested.stage === 2) {
    assert.equal(p.turfContinuityMask, requested.mask, 'Missing requested stage2 mask');
    assert.equal(trial?.continuityMask, requested.mask, 'Missing effective stage2 mask');
  }
  return {
    requestedContinuity: continuity, effectiveContinuity: continuity,
    requestedContinuityStage: requestedStage, effectiveContinuityStage: effectiveStage,
    requestedContinuityMask: requestedMask, effectiveContinuityMask: effectiveMask,
    requestedDirectLoad: requestedLoad, effectiveDirectLoad: effectiveLoad,
    effectiveLocalIncidence: localIncidence,
  };
}

/** Only legacy 0/1 stage captures may lack the newer manifest properties. */
export function assertManifestExperiment(c, verified) {
  const stage = c.requestedContinuity ? 1 : 0;
  const effectiveStage = c.effectiveContinuity ? 1 : 0;
  const historical = {
    requestedContinuity: false, effectiveContinuity: false,
    requestedContinuityStage: stage, effectiveContinuityStage: effectiveStage,
    requestedContinuityMask: 0, effectiveContinuityMask: 0,
    requestedDirectLoad: false, effectiveDirectLoad: false, effectiveLocalIncidence: false,
  };
  for (const [name, value] of Object.entries(verified)) {
    if (verified.requestedContinuityStage === 2 || verified.requestedDirectLoad) {
      assert.equal(c[name], value, `Manifest missing/mismatched experiment: ${name}`);
    } else {
      assert.equal(c[name] ?? historical[name], value, `Manifest mismatched experiment: ${name}`);
    }
  }
}

export function stageTwoModes(depth, trim) {
  const modes = {};
  for (const [ribbon, baseline] of [['depth', depth], ['trim', trim]]) {
    for (let mask = 0; mask <= 7; mask++) {
      const candidate = { ...baseline, turfContinuity: '2', turfContinuityMask: String(mask) };
      modes[`stage2-${mask}-${ribbon}`] = candidate;
      modes[`stage2-${mask}-${ribbon}-load`] = { ...candidate, turfLoad: '1' };
    }
    modes[`continuity-aa-${ribbon}`] = { ...baseline, turfContinuity: '1' };
    modes[`continuity-${ribbon}-load`] = { ...baseline, turfContinuity: '1', turfLoad: '1' };
    modes[`current-${ribbon}-load`] = { ...baseline, turfLoad: '1' };
  }
  return modes;
}
