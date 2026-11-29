import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { float } from 'three/tsl';
import { expect, it } from 'vitest';
import { CANOPY_AREA_RANGE, CANOPY_DIM } from '../src/render/worldTurfAssets';
import { blendCanopyAo, blendCanopyAoValue, MOTHER_AO_BY_LAYER, MOTHER_CONTACT_BY_LAYER } from '../src/render/worldTurfCanopy';

it('mixes visible-leaf indirect AO with bounded influence and zero-mass neutrality', () => {
  const ao = .91;
  const layers = MOTHER_AO_BY_LAYER;
  for (const [root, middle, tip] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [.03, .2, .5]]) {
    const weights = [root, middle, tip];
    const mass = weights.reduce((a, b) => a + b, 0);
    const weighted = weights.reduce((sum, w, i) => sum + w * layers[i], 0);
    expect(blendCanopyAoValue(ao, weighted, mass, 0)).toBe(ao);
    for (const mask of [0, .2, .5, 1]) {
      const result = blendCanopyAoValue(ao, weighted, mass, mask);
      expect(Number.isFinite(result)).toBe(true);
      expect(result).toBeGreaterThanOrEqual(Math.min(ao, ...layers) - 1e-12);
      expect(result).toBeLessThanOrEqual(Math.max(ao, ...layers) + 1e-12);
      if (mass === 0) expect(result).toBe(ao);
      else expect(result).toBeCloseTo((1 - mask) * ao + mask * weighted / mass, 10);
    }
  }
  // Tiny/empty foliage does not make uncovered soil dark or yield NaN.
  expect(blendCanopyAoValue(ao, 1e-10 * layers[0], 1e-10, 1)).toBeCloseTo(ao, 5);
  expect(blendCanopyAo(float(ao), float(.1), float(.2), float(.5)).isNode).toBe(true);
});

// Packed, unwarped mother atlas; same RMS and ordered passes as the canopy.
// This is an aggregate area/pigment expectation, not a GPU or irradiance test.
it('retains angular dependence rather than using an unconditional leaf-AO multiplier', () => {
  const bytes = readFileSync(fileURLToPath(new URL('../assets/grass/sod-world-canopy.bin', import.meta.url)));
  const texels = CANOPY_DIM * CANOPY_DIM;
  const weightedAo = (incidence: number) => {
    const x = Math.sqrt((1 - incidence * incidence) / 2);
    let mass = 0, weighted = 0;
    for (let i = 0; i < texels; i++) {
      let transmittance = 1;
      // Ordered tip, middle, root; only unoccluded layers contribute.
      for (let layer = 2; layer >= 0; layer--) {
        const offset = 16 + (layer * texels + i) * 4;
        const area = Math.hypot(bytes[offset] * x, bytes[offset + 1] * incidence, bytes[offset + 2] * x) * CANOPY_AREA_RANGE / 255;
        const pass = Math.exp(-area / Math.max(incidence, .16));
        const weight = transmittance * (1 - pass) * (bytes[offset + 3] / 255) * MOTHER_CONTACT_BY_LAYER[layer];
        weighted += weight * MOTHER_AO_BY_LAYER[layer];
        mass += weight;
        transmittance *= pass;
      }
    }
    return weighted / mass;
  };
  // Measured expectations from actual authored layers, deliberately broad bounds
  // because this probe ignores phase, footprint, wind, terrain and radiance.
  const overhead = weightedAo(1), oblique = weightedAo(.4), grazing = weightedAo(.16);
  expect(overhead).toBeGreaterThan(.82);
  expect(overhead).toBeLessThan(.85);
  expect(oblique).toBeGreaterThan(overhead);
  expect(grazing).toBeGreaterThan(oblique);
  expect(grazing).toBeLessThan(MOTHER_AO_BY_LAYER[2]);
});
