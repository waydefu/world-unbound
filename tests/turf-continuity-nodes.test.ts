import { float, vec2 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { continuityRibbonWeight, continuityRibbonWeightValue, continuityU, continuityUValue } from '../src/render/turfContinuityNodes';
import { TURF_PROXY_CROWN_DIVISOR } from '../src/world/turfPopulation';

describe('turf continuity weights', () => {
  it('keeps a linear, bounded handoff with safe zero-span initialization', () => {
    for (const [d, u] of [[2, 0], [3, 0], [3.25, .25], [3.5, .5], [3.75, .75], [4, 1], [5, 1]]) {
      expect(continuityUValue(d, 3, 4)).toBeCloseTo(u, 12);
    }
    expect(continuityUValue(0, 0, 0)).toBe(0);
    expect(continuityUValue(.00005, 0, 0)).toBeCloseTo(.5, 12);
    expect(continuityUValue(1, 0, 0)).toBe(1);
  });

  it('approximates the 512-phase native handoff to one phase step', () => {
    for (let cell = 0; cell <= 1_000; cell++) {
      const u = cell / 1_000;
      let handedOff = 0;
      for (let phase = 0; phase < 512; phase++) {
        if (phase / 512 <= u) handedOff++;
      }
      expect(Math.abs(handedOff / 512 - u)).toBeLessThanOrEqual(1 / 512);
    }
  });

  it('subtracts only a bounded, scale-squared expected proxy area', () => {
    expect(continuityRibbonWeightValue(0, 1)).toBe(0);
    expect(continuityRibbonWeightValue(1, 0)).toBe(1);
    expect(continuityRibbonWeightValue(1, 1)).toBeCloseTo(1 - 1 / TURF_PROXY_CROWN_DIVISOR);
    // Halving the uniform leaf scale quarters its projected area, not its visible pixels.
    expect(1 - continuityRibbonWeightValue(1, .5)).toBeCloseTo((1 - continuityRibbonWeightValue(1, 1)) / 4);
    let previous = 0;
    for (let k = 0; k <= 100; k++) {
      const u = k / 100;
      const fade = 1 - u;
      const weight = continuityRibbonWeightValue(u, fade);
      expect(weight).toBeGreaterThanOrEqual(u * (1 - 1 / TURF_PROXY_CROWN_DIVISOR));
      expect(weight).toBeLessThanOrEqual(u);
      expect(weight).toBeGreaterThanOrEqual(previous);
      previous = weight;
    }
  });

  it('preserves the ideal split optical-depth identity before alpha cutout or A2C', () => {
    const alpha = .5, w1 = .16, w2 = .189;
    const a1 = 1 - (1 - alpha) ** w1;
    const a2 = 1 - (1 - alpha) ** w2;
    expect((1 - a1) * (1 - a2)).toBeCloseTo((1 - alpha) ** (w1 + w2), 12);
  });

  it('constructs the TSL graph for the shared handoff and proxy weight', () => {
    const u = continuityU(float(3.5), vec2(3, 4));
    expect(u.isNode).toBe(true);
    expect(continuityRibbonWeight(u, float(.5)).isNode).toBe(true);
  });
});
