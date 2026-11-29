import type { Node } from 'three/webgpu';
import { mix, saturate, vec3 } from 'three/tsl';

// Exact channel sums of the shipped sod-world-canopy.bin tip layer (index 2,
// after the 16-byte header), normalized by 256² UNORM8 texels. The asset test
// verifies these values; this is not a fitted exposure or artificial pigment.
const TIP_CHANNEL_DENOMINATOR = 256 ** 2 * 255;
export const TURF_TIP_RGB_MEAN = [470002 / TIP_CHANNEL_DENOMINATOR, 523554 / TIP_CHANNEL_DENOMINATOR, 468531 / TIP_CHANNEL_DENOMINATOR] as const;
export const TURF_BROAD_REFINEMENT_STRENGTH = .5;

/** Attenuate only the broad relief's directional-area deviations around its
 * own atlas mean. Preserve the native handoff endpoint and limit the mix to
 * 50% at large projected footprints. Does not sample a texture or alter UV,
 * pigment alpha, the three root-to-tip extinction passes, or the leaf geometry.
 * The RGB mean is preserved under a fixed mix weight, not necessarily scene
 * luminance after nonlinear shading, which requires paired render verification.
 */
export function refineTurfBroadRgb(rgb: Node<'vec3'>, u: Node<'float'>, closer: Node<'float'>): Node<'vec3'> {
  const weight = saturate(u).mul(saturate(closer)).mul(TURF_BROAD_REFINEMENT_STRENGTH);
  return mix(rgb, vec3(...TURF_TIP_RGB_MEAN), weight);
}

/** CPU reference for the mix invariant; not a GPU shader evaluation. */
export function refineTurfBroadRgbValue(rgb: readonly [number, number, number], u: number, closer: number): [number, number, number] {
  const weight = Math.min(1, Math.max(0, u)) * Math.min(1, Math.max(0, closer)) * TURF_BROAD_REFINEMENT_STRENGTH;
  return [
    rgb[0] * (1 - weight) + TURF_TIP_RGB_MEAN[0] * weight,
    rgb[1] * (1 - weight) + TURF_TIP_RGB_MEAN[1] * weight,
    rgb[2] * (1 - weight) + TURF_TIP_RGB_MEAN[2] * weight,
  ];
}
