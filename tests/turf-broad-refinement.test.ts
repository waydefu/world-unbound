import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { float, vec3 } from 'three/tsl';
import { refineTurfBroadRgb, refineTurfBroadRgbValue, TURF_TIP_RGB_MEAN } from '../src/render/turfBroadRefinement';
import { CANOPY_AREA_RANGE, CANOPY_DIM } from '../src/render/worldTurfAssets';

const asset = readFileSync(fileURLToPath(new URL('../assets/grass/sod-world-canopy.bin', import.meta.url)));
const tipOffset = 16 + 2 * CANOPY_DIM ** 2 * 4;

it('derives the broad directional-area mean from the approved tip atlas', () => {
  const header = new DataView(asset.buffer, asset.byteOffset, asset.byteLength);
  expect(header.getUint16(8, true)).toBe(CANOPY_DIM);
  expect(header.getUint16(10, true)).toBe(3);
  const sum = [0, 0, 0];
  for (let i = 0; i < CANOPY_DIM ** 2; i++) {
    for (let channel = 0; channel < 3; channel++) sum[channel] += asset[tipOffset + i * 4 + channel];
  }
  expect(TURF_TIP_RGB_MEAN).toEqual(sum.map(v => v / (CANOPY_DIM ** 2 * 255)));
});

it('keeps the original RGB at either near endpoint and bounds its far refinement', () => {
  const input = [0, .8, .25] as const;
  for (const gate of [-2, 0, .5, 1, 2]) {
    expect(refineTurfBroadRgbValue(input, 0, gate)).toEqual(input);
    expect(refineTurfBroadRgbValue(input, gate, 0)).toEqual(input);
  }
  const far = refineTurfBroadRgbValue(input, 1, 1);
  for (let channel = 0; channel < 3; channel++) {
    expect(far[channel]).toBeCloseTo((input[channel] + TURF_TIP_RGB_MEAN[channel]) * .5, 12);
    const full = Math.abs(input[channel] - TURF_TIP_RGB_MEAN[channel]);
    for (const u of [-1, 0, .2, .6, 1, 3]) for (const closer of [-1, 0, .2, .6, 1, 3]) {
      const value = refineTurfBroadRgbValue(input, u, closer)[channel];
      expect(value).toBeGreaterThanOrEqual(Math.min(input[channel], TURF_TIP_RGB_MEAN[channel]));
      expect(value).toBeLessThanOrEqual(Math.max(input[channel], TURF_TIP_RGB_MEAN[channel]));
      expect(Math.abs(value - TURF_TIP_RGB_MEAN[channel])).toBeGreaterThanOrEqual(full * .5 - 1e-12);
    }
  }
  expect(refineTurfBroadRgb(vec3(...input), float(1), float(1)).isNode).toBe(true);
});

// Fixed box mips of the shipped atlas, using the broad leaflet and silhouette
// equations before final tone clamping. No shader, view projection, actual mip
// selection, lighting, wind or final-frame quality is modeled here.
it('reduces broad relief variation around an almost unchanged mean at representative box mips', () => {
  for (const level of [3, 4, 5]) {
    const side = 2 ** level;
    const mips: [number, number, number, number][] = [];
    for (let z = 0; z < CANOPY_DIM; z += side) for (let x = 0; x < CANOPY_DIM; x += side) {
      const p: [number, number, number, number] = [0, 0, 0, 0];
      for (let dy = 0; dy < side; dy++) for (let dx = 0; dx < side; dx++) {
        const at = tipOffset + ((z + dy) * CANOPY_DIM + x + dx) * 4;
        for (let channel = 0; channel < 4; channel++) p[channel] += asset[at + channel];
      }
      mips.push(p.map(v => v / (side ** 2 * 255)) as typeof p);
    }
    for (const view of [[0, 1, 0], [.5, .5, Math.SQRT1_2], [Math.SQRT1_2, 0, Math.SQRT1_2]]) {
      const tone = (rgb: readonly number[], alpha: number) => {
        const area = Math.hypot(...rgb) * CANOPY_AREA_RANGE;
        const silhouette = Math.min(1, Math.max(0, rgb.reduce((sum, v, i) => sum + v * view[i], 0) * CANOPY_AREA_RANGE));
        const leaflet = Math.min(.19, Math.max(-.15, (alpha - .24) * .62 + (area - .36) * .16));
        return leaflet + (silhouette - .29) * .16;
      };
      const stats = (samples: number[]) => {
        const mean = samples.reduce((sum, v) => sum + v, 0) / samples.length;
        return { mean, rms: Math.sqrt(samples.reduce((sum, v) => sum + (v - mean) ** 2, 0) / samples.length) };
      };
      const old = stats(mips.map(([r, g, b, a]) => tone([r, g, b], a)));
      const next = stats(mips.map(([r, g, b, a]) => tone(refineTurfBroadRgbValue([r, g, b], 1, 1), a)));
      expect(Math.abs(next.mean - old.mean)).toBeLessThan(.0005);
      expect(next.rms / old.rms).toBeLessThan(.55);
    }
  }
});
