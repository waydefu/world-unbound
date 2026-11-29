import type { DataTexture, Node } from 'three/webgpu';
import { abs, dFdx, dFdy, dot, exp, floor, length, mix, positionWorld, sin, smoothstep, texture, uint, vec2, vec3 } from 'three/tsl';
import { CANOPY_AREA_RANGE } from './worldTurfAssets';
import { grassCrownField } from './grassPalette';
import { refineTurfBroadRgb } from './turfBroadRefinement';
import { canopyWind, type GrassWindUniforms } from './grassWind';

/** Pigment × triangle-area weighted native contact factors, integrated over the SOD1 master
 * using the same 4×4 barycentric quadrature and .025/.055 m layer edges as bake-world-turf.py.
 * Contact in worldTurfMesh is mix(.54, 1, smoothstep(.005, .076, h)). These are albedo factors,
 * not ambient occlusion or a fitted scene exposure. */
export const MOTHER_CONTACT_BY_LAYER = [.569, .765, .957] as const;

/** Area × pigment × contact weighted AO from the same SOD1 quadrature.
 * worldTurfMesh uses mix(.38, 1, smoothstep(0, .068, h)).
 * These are indirect-light factors, independent of the albedo calibration above. */
export const MOTHER_AO_BY_LAYER = [.460416, .776502, .982622] as const;
const MIN_AO_MASS = 1e-5;

/** Blend the visible-leaf AO into existing terrain AO. With zero leaf mass the
 * correction is exactly zero; at low mass the blend fades continuously rather
 * than dividing tiny numbers or arbitrarily darkening uncovered soil. */
export function blendCanopyAo(base: Node<'float'>, weightedAo: Node<'float'>, mass: Node<'float'>, weight: Node<'float'>) {
  return base.add(weightedAo.sub(base.mul(mass)).div(mass.max(MIN_AO_MASS)).mul(weight));
}

/** Scalar specification for the weighted indirect-light blend. */
export function blendCanopyAoValue(base: number, weightedAo: number, mass: number, weight: number): number {
  return base + ((weightedAo - base * mass) / Math.max(mass, MIN_AO_MASS)) * weight;
}

/** The approved native green pigment multiplier relative to grassCarpetColour's green base. */
export const MOTHER_CANOPY_GREEN_SCALE = .34 / .105;

export const TURF_PHASE_CELL_M = 4;
export const TURF_PHASE_AMPLITUDE_M = .60;

export interface TurfCanopySample {
  tone: Node<'float'>;
  lean: Node<'vec3'>;
  soilGaps: Node<'float'>;
  leafAo?: { weighted: Node<'float'>, mass: Node<'float'> };
}

/** Two independent 12-bit phases from one uint PCG hash (same scramble as three/tsl hash).
 * Split the integer before conversion to float so neither shader backend loses the low bits. */
function phaseCorner(seed: Node<'uint'>) {
  const state = seed.mul(uint(747796405)).add(uint(2891336453)).toVar();
  const word = state.shiftRight(state.shiftRight(uint(28)).add(uint(4))).bitXor(state).mul(uint(277803737)).toVar();
  const bits = word.shiftRight(uint(22)).bitXor(word).toVar();
  return vec2(bits.shiftRight(uint(20)).toFloat(), bits.shiftRight(uint(8)).bitAnd(uint(4095)).toFloat()).div(4096);
}

/** Seamless, world-fixed phase in metres. Four hashed corners replace a repeated noise tile.
 * C1 interpolation and a unit-length lattice rotation bound ||dPhase/dXZ|| by
 * 2 * (2 * .60 * 1.5 / 4) = .90, so the phase does not fold the one-metre source atlas.
 * No texture fetches, camera coordinate or distance fade enter this field. */
export function turfAtlasPhase(xz: Node<'vec2'>) {
  const grid = vec2(xz.x.mul(.93).sub(xz.y.mul(.37)), xz.x.mul(.37).add(xz.y.mul(.93)))
    .div(TURF_PHASE_CELL_M * Math.hypot(.93, .37)).toVar();
  const cell = floor(grid).toVar();
  const f = grid.sub(cell).toVar();
  const w = f.mul(f).mul(vec2(3).sub(f.mul(2))).toVar();
  // The rotated 4096 m world fits within +/-725 lattice cells. A positive offset
  // and 4096 stride keep signed map coordinates collision-free, including the +1 corners.
  const seed = cell.x.add(1024).toUint().add(cell.y.add(1024).toUint().mul(uint(4096))).toVar();
  const a = mix(phaseCorner(seed), phaseCorner(seed.add(uint(1))), w.x);
  const b = mix(phaseCorner(seed.add(uint(4096))), phaseCorner(seed.add(uint(4097))), w.x);
  return mix(a, b, w.y).mul(2).sub(1).mul(TURF_PHASE_AMPLITUDE_M);
}

/** Three rooted depth layers preserve projected leaf area for overhead and grazing views. */
export function worldTurfCanopy(
  layers: readonly DataTexture[], noise: DataTexture, wind: DataTexture, motion: GrassWindUniforms,
  xz: Node<'vec2'>, dist: Node<'float'>, normal: Node<'vec3'>, macro: Node<'float'>, multiscale = false, filtered = false,
  continuity?: { u: Node<'float'>, grain: Node<'float'>, surfaceFrame?: boolean, mask?: number },
): TurfCanopySample {
  const { gust, velocity } = canopyWind(xz, dist, wind, motion);
  const speed = length(velocity);
  const dir = velocity.div(speed.max(.1));
  const bend = speed.mul(.064).add(gust.mul(.57)).min(1);
  const sight = positionWorld.normalize();
  const incidence = abs(dot(sight, normal)).max(.16);
  const slopeRay = sight.xz.mul(normal.y.max(.15).div(incidence));
  const crownSample = grassCrownField(noise, xz, macro);
  const crowns = continuity ? crownSample.toVar() : crownSample;
  const phase = vec2(sin(xz.y.mul(.71).add(xz.x.mul(.29))), sin(xz.x.mul(.83).sub(xz.y.mul(.32)))).mul(.53);
  // Keep one world-fixed phase shared by all three depths and the broader patch.
  // The legacy path keeps its original periodic crown/sine UV exactly.
  const uv = continuity ? xz.add(turfAtlasPhase(xz)).toVar()
    : filtered ? xz.add(crowns.rg.sub(.5).mul(.72)) : xz.add(phase);
  const dX = dFdx(uv);
  const dY = dFdy(uv);
  const viewAxis = abs(sight);
  // Invert the same shortest +Y-to-terrain-normal rotation as worldTurfMesh.fromTurfPlane.
  // The legacy pass and upright geometry continue to use the original world axes.
  let rmsViewAxis = viewAxis;
  if (continuity?.surfaceFrame) {
    const lateral = sight.xz.sub(normal.xz.mul(sight.y.add(dot(normal.xz, sight.xz).div(normal.y.add(1))))).toVar();
    rmsViewAxis = abs(vec3(lateral.x, dot(sight, normal), lateral.y)).toVar();
  }
  const sample = (index: number, h: number) => {
    const at = uv.sub(slopeRay.mul(h)).sub(dir.mul(bend).mul(5.7 * h * h));
    // Include the footprint of the sloped ray and the moving leaf tips in the mip choice.
    const layerSample = texture(layers[index], at).grad(filtered || continuity ? dFdx(at) : dX, filtered || continuity ? dFdy(at) : dY);
    const layer = continuity ? layerSample.toVar() : layerSample;
    const directional = filtered ? dot(layer.rgb, viewAxis).mul(.78) : length(layer.rgb.mul(viewAxis));
    const area = directional.mul(CANOPY_AREA_RANGE).div(incidence);
    const pass = exp(area.mul(-1));
    // Cross-fade expected transmittance rather than optical depth: mixing tau would take the
    // geometric mean of the two passes, artificially darkening the overlap. The upright mother
    // uses world-axis projected areas. Upright unfiltered already uses the same RMS approximation.
    if (continuity && (filtered || continuity.surfaceFrame)) {
      const rms = length(layer.rgb.mul(rmsViewAxis)).mul(CANOPY_AREA_RANGE).div(incidence);
      return { pass: mix(pass, exp(rms.mul(-1)), continuity.u).toVar(), green: layer.a, dir: layer.rgb };
    }
    return { pass, green: layer.a, dir: layer.rgb };
  };
  const root = sample(0, .014);
  const middle = sample(1, .040);
  const tip = sample(2, .069);
  const ground = root.pass.mul(middle.pass).mul(tip.pass);
  // Emergent crest and deep trough contrast from the three height layers without extra texture fetches.
  const crestRelief = tip.pass.oneMinus().sub(root.pass.oneMinus().mul(tip.pass).mul(.42));
  const light = tip.pass.oneMinus().mul(tip.green.mul(1.36)).add(middle.pass.oneMinus().mul(tip.pass).mul(middle.green))
    .add(root.pass.oneMinus().mul(tip.pass).mul(middle.pass).mul(root.green.mul(.62)));
  const grazing = smoothstep(.09, .48, incidence).oneMinus();
  // Retain aggregated canopy relief after the individual leaf mips average out.
  const patchUv = uv.sub(dir.mul(bend).mul(.047)).mul(.31);
  const foliageSample = texture(layers[2], patchUv).grad(continuity ? dFdx(patchUv) : dX.mul(.31), continuity ? dFdy(patchUv) : dY.mul(.31));
  const foliage = continuity ? foliageSample.toVar() : foliageSample;
  const patch = length(foliage.rgb).mul(CANOPY_AREA_RANGE).min(1.25);
  const visible = ground.oneMinus().max(.15);
  let base = light.div(visible).mul(3.74).add(grazing.mul(.21));
  let leafAo: { weighted: Node<'float'>, mass: Node<'float'> } | undefined;
  // The opaque proxy must shade like the visible foliage, not unconditionally boost its
  // saturated tip colour at grazing angles. Preserve the legacy base and clamp at u=0.
  if (continuity) {
    const [rootContact, middleContact, tipContact] = MOTHER_CONTACT_BY_LAYER;
    let nativeLight: Node<'float'>;
    if ((continuity.mask ?? 0) & 1) {
      // Same visibility × pigment × contact quadrature as the albedo. Tip is in
      // front of middle and root. Keep the mass unclamped for the AO expectation.
      const tipLight = tip.pass.oneMinus().mul(tip.green.mul(tipContact)).toVar();
      const middleLight = middle.pass.oneMinus().mul(tip.pass).mul(middle.green.mul(middleContact)).toVar();
      const rootLight = root.pass.oneMinus().mul(tip.pass).mul(middle.pass).mul(root.green.mul(rootContact)).toVar();
      nativeLight = tipLight.add(middleLight).add(rootLight).toVar();
      const [rootAo, middleAo, tipAo] = MOTHER_AO_BY_LAYER;
      leafAo = { weighted: tipLight.mul(tipAo).add(middleLight.mul(middleAo)).add(rootLight.mul(rootAo)), mass: nativeLight };
    } else {
      nativeLight = tip.pass.oneMinus().mul(tip.green.mul(tipContact))
        .add(middle.pass.oneMinus().mul(tip.pass).mul(middle.green.mul(middleContact)))
        .add(root.pass.oneMinus().mul(tip.pass).mul(middle.pass).mul(root.green.mul(rootContact)));
    }
    const nativeBase = nativeLight.div(visible).mul(MOTHER_CANOPY_GREEN_SCALE);
    base = mix(base, nativeBase, continuity.u);
  }
  // The native contact-weighted deep-root green alone is around .35 of the base palette;
  // allow the existing relief terms to vary it instead of flattening it at the legacy floor.
  const toneMin = continuity ? mix(.50, .30, continuity.u) : .50;
  let tone = base.add(crestRelief.mul(.12)).add(patch.sub(.26).mul(.21)).add(crowns.a.sub(.5).mul(.095))
    .add(dot(dir, sight.xz).mul(bend).mul(.15)).clamp(toneMin, 1.48);
  const microSway = tip.dir.rb.sub(root.dir.rb).mul(.18);
  let lean = dir.mul(bend).mul(.125).add(microSway).sub(crowns.rg.mul(2).sub(1).mul(mix(.065, .038, smoothstep(6, 28, dist))));
  if (multiscale) {
    // Once leaf frequencies mip away, retain broader variations in the source canopy's height and pigment.
    const bent = patchUv;
    const coarseBase = vec2(bent.x.mul(.79).sub(bent.y.mul(.62)), bent.x.mul(.62).add(bent.y.mul(.79))).mul(.36);
    // Keep the warp world-fixed at every distance: u only affects extinction, never texture phase.
    // Reuse the terrain's macro/grain field instead of sampling an extra noise texture.
    const coarseUv = continuity ? coarseBase.add(vec2(
      macro.mul(.35).add(continuity.grain.mul(.19)),
      macro.mul(-.27).add(continuity.grain.mul(.31)),
    )).toVar() : coarseBase;
    const coarseSample = texture(layers[2], coarseUv).grad(dFdx(coarseUv), dFdy(coarseUv));
    const coarse = continuity ? coarseSample.toVar() : coarseSample;
    const footprint = length(dX).max(length(dY));
    const closer = smoothstep(.035, .24, footprint);
    const broad = mix(foliage, coarse, closer);
    const broadRgb = continuity && ((continuity.mask ?? 0) & 4) ? refineTurfBroadRgb(broad.rgb, continuity.u, closer).toVar() : undefined;
    const leaflet = broad.a.sub(.24).mul(.62).add(length(broadRgb ?? broad.rgb).mul(CANOPY_AREA_RANGE).sub(.36).mul(.16));
    tone = tone.mul(.88).add(leaflet.clamp(-.15, .19)).add(gust.mul(.12)).clamp(toneMin, 1.48);
    lean = lean.add((broadRgb ? broadRgb.rb.sub(broadRgb.g) : broad.rb.sub(broad.g)).mul(.24 * CANOPY_AREA_RANGE));
    if (filtered) {
      const silhouette = dot(broadRgb ?? broad.rgb, viewAxis).mul(CANOPY_AREA_RANGE).clamp(0, 1);
      tone = tone.add(silhouette.sub(.29).mul(.16)).clamp(toneMin, 1.50);
      lean = lean.add(dir.mul(bend).mul(silhouette.mul(.115)));
    }
  }
  return { tone, lean: vec3(lean.x, 0, lean.y), soilGaps: ground.mul(.18).add(.008).min(.13), leafAo };
}
