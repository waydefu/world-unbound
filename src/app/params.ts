/** URL debug parameters (pure parsing; invalid values fall back to defaults). */
import { WEATHERS, type Weather } from '../env/weather';
import type { BackendChoice } from '../render/renderer';
import type { TurfRibbonTrial } from '../render/turfRibbonGeometry';
import { CAMERAS, type TurfSite, type TurfView } from './cameras';
import { parseInspectionPose, type InspectionPose } from './inspectionPose';
import type { SoilPreview } from './soilRuntime';
import type { TurfBenchmark, TurfTrial } from '../world/turfPopulation';

export type { BackendChoice, Weather };
export type QualityName = 'low' | 'med' | 'high';
export type SodView = 'edge' | 'standing' | 'elevated' | 'backlight';
export type TurfDrawOff = 'full' | 'folded' | 'ribbon' | 'canopy';
export type TurfContinuityStage = 0 | 1 | 2;
export interface TurfContinuitySettings { stage: TurfContinuityStage; mask: number }

export interface DebugParams {
  /** Index of a fixed test camera. */
  cam: number;
  /** Lock the initial camera and collect CPU frame timing. */
  perf: boolean;
  cpuTrace: boolean;
  backend: BackendChoice;
  /** null = choose automatically from device capabilities. */
  quality: QualityName | null;
  /** null = dynamic resolution; otherwise a pinned render scale in [0.5, 1.5]. */
  scale: number | null;
  /** Local solar hour in [0, 24). */
  hour: number;
  weather: Weather;
  /** Day of the 32-day year in [0, 32): 0 spring equinox, 8 summer solstice. */
  day: number;
  /** False when the value is a default, so a camera preset may override it. */
  hourExplicit: boolean;
  weatherExplicit: boolean;
  dayExplicit: boolean;
  /** Sun shadows; ?shadows=0 turns them off for A/B cost measurements. */
  shadows: boolean;
  hud: boolean;
  /** Terrain renderer: CDLOD on a GPU height texture (default) or per-chunk meshes (?terrain=chunks, rollback). */
  terrain: 'cdlod' | 'chunks';
  /** Grass; ?grass=0 turns it off for A/B comparisons (CDLOD only). */
  grass: boolean;
  /** The grass sod on CDLOD. Use ?sward=0 to restore the previous procedural grass. */
  sward: boolean;
  worldTurf: boolean;
  turfStats: boolean;
  turfFrame: 'surface' | null;
  captureMs: number | null;
  turfBench: TurfBenchmark | null;
  turfLod: 20 | 30 | null;
  turfTrial: TurfTrial | null;
  /** Opt-in continuity material trial; requires canopy LOD and a non-low quality tier. */
  turfContinuity: boolean;
  turfContinuityStage: TurfContinuityStage;
  /** Stage 2 only: 1 = canopy AO, 2 = surface ribbon incidence, 4 = canopy texture/colour. */
  turfContinuityMask: number;
  /** Independent integer texture-address experiment, canopy LOD only. */
  turfLoad: boolean;
  turfOff: TurfDrawOff | null;
  turfCull: boolean;
  turfRibbon: TurfRibbonTrial | null;
  /** Experimental ambient calibration from the same atmosphere as the sky. */
  skyLighting: boolean;
  /** Pre-exposure multiplier for matched A/B captures. */
  exposure: number | null;
  turfSite: TurfSite | null;
  turfView: TurfView;
  turfReference: boolean;
  inspect: boolean;
  inspectPose: InspectionPose | null;
  /** ?sod=full compares the complete high-poly tile on camera 2. */
  sodView: SodView | null;
  /** Deterministic soil moisture states for fixed-light A/B captures. */
  soilPreview: SoilPreview | null;
  /** Repeat the eye-height grass test path on camera 1 or 2. */
  walk: boolean;
}

/** Late spring: long evenings, so the dusk camera gets a real golden hour. */
export const DEFAULT_DAY = 6;
const QUALITIES: readonly QualityName[] = ['low', 'med', 'high'];

function numberIn(raw: string | null, min: number, max: number): number | null {
  if (raw === null || raw.trim() === '') return null;
  const v = Number(raw);
  return Number.isFinite(v) && v >= min && v <= max ? v : null;
}

export function parseParams(search: string): DebugParams {
  const p = new URLSearchParams(search);
  const cam = numberIn(p.get('cam'), 0, CAMERAS.length - 1);
  const backend = p.get('backend');
  const q = p.get('q') as QualityName | null;
  const wx = p.get('wx') as Weather | null;
  const hour = numberIn(p.get('hour'), 0, 24);
  const day = numberIn(p.get('day'), 0, 32);
  const view = p.get('sodView');
  const soil = p.get('soil');
  const turfSite = p.get('turfSite');
  const turfView = p.get('turfView');
  const terrain = p.get('terrain') === 'chunks' ? 'chunks' : 'cdlod';
  const grass = p.get('grass') !== '0';
  const sodView = p.get('sod') === 'full' && grass && terrain === 'cdlod'
    ? (view === 'standing' || view === 'elevated' || view === 'backlight' ? view : 'edge') : null;
  const worldTurf = p.get('sward') === 'world' && grass && terrain === 'cdlod' && sodView === null;
  const rawBench = p.get('turfBench');
  const turfBench = worldTurf ? (rawBench === 'all' ? 'all' : numberIn(rawBench, 0, 64)) : null;
  const turfReference = worldTurf && turfBench === null && p.get('turfReference') === '1';
  const perf = p.get('perf') === '1';
  const inspect = !perf && p.get('inspect') === '1' && turfBench === null;
  const inspectPose = turfBench === null ? parseInspectionPose(p.get('inspectPose')) : null;
  const knownSite = turfSite === 'slope' || turfSite === 'lowland' || turfSite === 'highland' || turfSite === 'seam';
  const useSlope = (inspect && turfReference) || turfView === 'macro';
  const lod = p.get('turfLod');
  const trial = p.get('turfTrial');
  const drawOff = p.get('turfOff');
  const ribbon = p.get('turfRibbon');
  const turfLod = worldTurf && turfBench === null && !turfReference ? (lod === '30' ? 30 : lod === '20' ? 20 : null) : null;
  const turfTrial = turfLod !== null && (trial === 'mesh' || trial === 'canopy') ? trial : null;
  const continuityEligible = turfTrial === 'canopy' && q !== 'low';
  const rawContinuity = p.get('turfContinuity');
  const turfContinuityStage: TurfContinuityStage = !continuityEligible ? 0 : rawContinuity === '2' ? 2 : rawContinuity === '1' ? 1 : 0;
  const rawMask = p.get('turfContinuityMask');
  const turfContinuityMask = turfContinuityStage === 2 ? rawMask !== null && /^[0-7]$/.test(rawMask) ? Number(rawMask) : 7 : 0;
  return {
    cam: cam === null ? (sodView !== null ? 2 : inspect || inspectPose || turfView === 'macro' ? 6 : 5) : Math.floor(cam),
    perf,
    cpuTrace: perf || p.get('perf') === 'trace',
    backend: backend === 'webgpu' || backend === 'webgl2' ? backend : 'auto',
    quality: turfBench !== null ? (q === 'high' ? 'high' : 'med') : q !== null && QUALITIES.includes(q) ? q : null,
    scale: numberIn(p.get('scale'), 0.5, 1.5),
    hour: hour === null ? 13 : hour % 24,
    weather: wx !== null && WEATHERS.includes(wx) ? wx : 'clear',
    day: day === null ? DEFAULT_DAY : day % 32,
    hourExplicit: hour !== null,
    weatherExplicit: wx !== null && WEATHERS.includes(wx),
    dayExplicit: day !== null,
    shadows: p.get('shadows') !== '0',
    hud: p.get('hud') !== '0',
    terrain,
    grass,
    sward: p.get('sward') !== '0',
    worldTurf,
    turfFrame: worldTurf && !turfReference && p.get('turfFrame') === 'surface' ? 'surface' : null,
    captureMs: numberIn(p.get('captureMs'), 0, 12_000),
    turfStats: p.get('turfStats') === '1',
    turfBench,
    turfLod,
    turfTrial,
    turfContinuity: turfContinuityStage !== 0,
    turfContinuityStage,
    turfContinuityMask,
    turfLoad: continuityEligible && p.get('turfLoad') === '1',
    turfOff: turfTrial === 'canopy' && (drawOff === 'full' || drawOff === 'folded' || drawOff === 'ribbon' || drawOff === 'canopy') ? drawOff : null,
    turfCull: turfTrial === 'canopy' && p.get('turfCull') === '1',
    turfRibbon: turfTrial === 'canopy' && (ribbon === 'trim' || ribbon === 'depth' || ribbon === 'quality' || ribbon === 'solid') ? ribbon : null,
    skyLighting: p.get('lighting') === 'sky',
    exposure: numberIn(p.get('exposure'), 0.4, 1e6),
    turfSite: knownSite ? turfSite : useSlope ? 'slope' : null,
    turfView: turfView === 'macro' || turfView === 'standing' || turfView === 'raised' || turfView === 'wide' ? turfView : 'close',
    turfReference,
    inspect,
    inspectPose,
    sodView,
    soilPreview: soil === 'dry' || soil === 'rain' || soil === 'drained' ? soil : null,
    walk: !perf && p.get('walk') === '1',
  };
}
