import type { Node } from 'three/webgpu';
import { saturate } from 'three/tsl';
import { TURF_PROXY_CROWN_DIVISOR } from '../world/turfPopulation';

const MIN_HANDOFF_SPAN_M = 1e-4;

/** Continuous expectation of the discrete, world-seeded native crown handoff. */
export function continuityU(distance: Node<'float'>, reach: Node<'vec2'>): Node<'float'> {
  return saturate(distance.sub(reach.x).div(reach.y.sub(reach.x).max(MIN_HANDOFF_SPAN_M)));
}

/** Projected-area proxy, not an exact optical-depth or visible-coverage correction.
 * Folded crowns are thinned by the crown divisor and their scale is uniform per leaf.
 */
export function continuityRibbonWeight(u: Node<'float'>, fadeScale: Node<'float'>): Node<'float'> {
  return u.mul(fadeScale.mul(fadeScale).div(TURF_PROXY_CROWN_DIVISOR).oneMinus());
}

/** CPU reference for the handoff invariant (shader parity also needs a render check). */
export function continuityUValue(distance: number, start: number, end: number): number {
  return Math.min(1, Math.max(0, (distance - start) / Math.max(end - start, MIN_HANDOFF_SPAN_M)));
}

/** CPU reference: use only bounded u and native fade in [0, 1], as in the node path. */
export function continuityRibbonWeightValue(u: number, fadeScale: number): number {
  return u * (1 - fadeScale * fadeScale / TURF_PROXY_CROWN_DIVISOR);
}
