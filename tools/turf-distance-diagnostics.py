#!/usr/bin/env python3
"""Optional turf research tool; needs existing numpy/Pillow (not a CI dependency).

Run with paired Stage 1 PNG files (adjacent telemetry JSON required):
  python tools/turf-distance-diagnostics.py /tmp/wu-high/master-slope-standing-0-webgl2.png \
    /tmp/wu-high/current-depth-slope-standing-0-webgl2.png
  python tools/turf-distance-diagnostics.py /tmp/ab/current-depth-slope-standing-0-webgl2.png \
    /tmp/ab/continuity-depth-slope-standing-0-webgl2.png

Only compare an identical pose, projection, viewport, light, wind and actual backend.
With a master capture, restrict ALL images to the interior of the source 4x4m patch.
Distance is eye-to-ground ray length (NOT eye-to-leaf-root distance). Canopy height,
patch inset, ground sampling and image sampling are explicitly approximate; output is
post-tone-map linear-sRGB luminance, not a shader multiplier or a visual quality gate.
"""
import argparse
import json
import zlib
from pathlib import Path

import numpy as np
from PIL import Image


SITES = {"slope": (20, -40), "lowland": (684, 444), "highland": (-660, 492), "seam": (0, -40)}
EDGES = [1.8, 2, 2.2, 2.4, 2.6, 2.8, 3.2, 3.6, 4, 5, 6, 8, 10, 13, 15]
ENVIRONMENT = ("day", "hour", "weather", "sunAltitudeDeg", "moonIllumination", "exposure", "windDirDeg", "windSpeedMs")


def require(test, message):
    if not test:
        raise ValueError(message)


def load_grid(asset_dir):
    # Same layout and wrapped row cumulative sums as src/world/terrainData.ts.
    grid = np.empty((2048, 2048), dtype=np.int16)
    for row in range(4):
        for col in range(4):
            raw = zlib.decompress((asset_dir / f"t_{col}_{row}.bin").read_bytes(), -15)
            tile = np.frombuffer(raw, dtype="<i2").reshape(512, 512)
            grid[row * 512:(row + 1) * 512, col * 512:(col + 1) * 512] = np.cumsum(tile, axis=1, dtype=np.int16)
    return grid


def ground_height(grid, x, z):
    # Same 2m lattice, triangle diagonal and 2cm dequantization as heightField.ts.
    x, z = x / 2 + 1024, z / 2 + 1024
    ix, iz = np.floor(x).astype(int), np.floor(z).astype(int)
    require(np.all((ix >= 0) & (ix < 2047) & (iz >= 0) & (iz < 2047)), "Rays outside terrain lattice")
    fx, fz = x - ix, z - iz
    h00, h10 = grid[iz, ix].astype(float), grid[iz, ix + 1].astype(float)
    h01, h11 = grid[iz + 1, ix].astype(float), grid[iz + 1, ix + 1].astype(float)
    h = np.where(fx + fz <= 1, h00 + (h10 - h00) * fx + (h01 - h00) * fz,
                 h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz))
    return 600 + .02 * h


def camera_rays(pose, width, height, step):
    # Three.js perspective camera, local -Z forward; rotate by reported quaternion.
    x, y = np.meshgrid(2 * (np.arange(0, width, step) + .5) / width - 1,
                       1 - 2 * (np.arange(0, height, step) + .5) / height)
    f = np.tan(np.deg2rad(pose["fovDeg"] / 2))
    rays = np.stack([x * f * pose["aspect"], y * f, -np.ones_like(x)], axis=-1)
    q = np.array([pose["rotation"][k] for k in "xyz"])
    qw = pose["rotation"]["w"]
    require(np.isclose(np.dot(q, q) + qw * qw, 1), "Invalid camera quaternion")
    rays += 2 * np.cross(q, np.cross(q, rays) + qw * rays)
    rays /= np.linalg.norm(rays, axis=2)[..., None]
    eye = np.array([pose["eye"][k] for k in "xyz"])
    return eye, rays, x


def first_intersection(grid, eye, rays, level):
    # First sampled crossing of height + level; refine the 0.1m bracket by bisection.
    # Not a triangle-accurate ray tracer. Discard rays with no crossing within 15m.
    distance = np.full(rays.shape[:2], np.nan)
    active = np.ones(distance.shape, dtype=bool)
    for high in np.arange(.1, EDGES[-1] + .01, .1):
        points = eye + rays[active] * high
        hit = points[:, 1] <= ground_height(grid, points[:, 0], points[:, 2]) + level
        new = np.zeros_like(active)
        new[active] = hit
        if np.any(hit):
            directions = rays[new]
            lo, hi = np.full(hit.sum(), high - .1), np.full(hit.sum(), high)
            for _ in range(10):
                mid = (lo + hi) / 2
                points = eye + directions * mid[:, None]
                below = points[:, 1] <= ground_height(grid, points[:, 0], points[:, 2]) + level
                lo, hi = np.where(below, lo, mid), np.where(below, mid, hi)
            distance[new] = (lo + hi) / 2
        active &= ~new
        if not active.any():
            break
    return distance, eye + rays * distance[..., None]


def load_capture(path, step):
    report = json.loads(path.with_suffix(".json").read_text())
    turf = report["world"]["grass"]["worldTurf"]
    require(turf and turf["overflow"] is False, f"Not a valid world-turf capture: {path}")
    params = report["params"]
    require(report["backend"]["active"] == params["backend"], f"Backend mismatch: {path}")
    require(report["viewport"]["renderScale"] == 1 and report["viewport"]["renderScaleLocked"], f"Not fixed scale1: {path}")
    require(params["captureMs"] is not None, f"Missing fixed capture time: {path}")
    with Image.open(path) as image:
        width, height = image.size
        require([width, height] == [report["viewport"]["drawingBufferWidth"], report["viewport"]["drawingBufferHeight"]], f"PNG/telemetry size mismatch: {path}")
        rgb = np.asarray(image.convert("RGB"), dtype=float)[::step, ::step] / 255
    linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    y = linear @ np.array([.2126, .7152, .0722])
    conditions = {
        "pose": report["camera"]["pose"], "backend": report["backend"]["active"],
        "size": [width, height], "tier": report["quality"]["tier"],
        "terrainVersion": report["terrainVersion"],
        "environment": {k: report["environment"][k] for k in ENVIRONMENT},
        "captureMs": params["captureMs"], "walk": params["walk"],
        "site": params["turfSite"], "view": params["turfView"], "shadows": params["shadows"],
    }
    return conditions, turf, params, y


def summarize(image, mask):
    samples = image[mask]
    if samples.size < 11:
        return None
    return {"medianY": float(np.median(samples)), "meanY": float(np.mean(samples)), "stdY": float(np.std(samples))}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("images", nargs="+", type=Path, help="Paired PNGs; master, if used, must be first")
    parser.add_argument("--terrain", type=Path, default=Path(__file__).resolve().parents[1] / "assets/terrain/hellesylt")
    parser.add_argument("--pixel-step", type=int, default=3)
    parser.add_argument("--patch-inset", type=float, default=.25, help="Metres inset from the 4x4m reference patch edge")
    parser.add_argument("--canopy-height", type=float, default=.15, help="Upper reference envelope, metres above ground")
    parser.add_argument("--centre-fov-factor", type=float, default=.64, help="Keep abs(ndcX)*aspect < factor; central view-plane ROI")
    args = parser.parse_args()
    require(len(args.images) >= 2 and args.pixel_step >= 1, "At least two images and a positive pixel step required")
    require(0 < args.patch_inset < 2 and 0 < args.canopy_height < 1 and args.centre_fov_factor > 0, "Invalid ROI settings")
    captures = [load_capture(path, args.pixel_step) for path in args.images]
    conditions, first_turf, first_params, _ = captures[0]
    reference = first_turf["reference"]
    for other, turf, params, _ in captures[1:]:
        require(other == conditions, "Unmatched pose, projection, time, light, renderer or terrain")
        require(not turf["reference"], "Master can only be the first image")
        if not reference:
            require(turf["ribbonLod"]["mode"] == first_turf["ribbonLod"]["mode"], "Unmatched actual ribbon mode")
            require(params["turfFrame"] == first_params["turfFrame"], "Unmatched surface frame")
    grid = load_grid(args.terrain)
    width, height = conditions["size"]
    eye, rays, x = camera_rays(conditions["pose"], width, height, args.pixel_step)
    distance, ground = first_intersection(grid, eye, rays, 0)
    legal = np.isfinite(distance)
    # Fence ground and canopy-envelope endpoints inside the inset patch; otherwise
    # the reference can contain background turf outside the full-model source.
    if reference:
        require(conditions["site"] in SITES, "Unknown reference patch center")
        _, canopy = first_intersection(grid, eye, rays, args.canopy_height)
        cx, cz = SITES[conditions["site"]]
        limit = 2 - args.patch_inset
        for points in (ground, canopy):
            legal &= (np.abs(points[:, :, 0] - cx) < limit) & (np.abs(points[:, :, 2] - cz) < limit)
    require(np.any(legal), "No valid ground ray intersections in analysis region")
    roi = legal & (np.abs(x) * conditions["pose"]["aspect"] < args.centre_fov_factor)
    images = [y for _, _, _, y in captures]
    bins = []
    for near, far in zip(EDGES, EDGES[1:]):
        mask = roi & (distance >= near) & (distance < far)
        statistics = [summarize(image, mask) for image in images]
        bins.append({"nearM": near, "farM": far, "samples": int(mask.sum()), "statistics": statistics})
    print(json.dumps({
        "images": [str(path) for path in args.images], "conditions": conditions,
        "settings": {"pixelStep": args.pixel_step, "referencePatchMasked": reference,
                     "patchInsetM": args.patch_inset, "canopyHeightM": args.canopy_height,
                     "centreFovFactor": args.centre_fov_factor},
        "legalSamplesBeforeCentralRoi": int(legal.sum()),
        "legalDistanceRangeM": [float(np.min(distance[legal])), float(np.max(distance[legal]))],
        "distanceBins": bins,
        "limitations": ["Estimated ray-ground distance, not leaf-root distance or exact occlusion.",
                        "Patch envelope is conservative but approximate; no comparison outside the valid reference ROI.",
                        "sRGB-decoded post-tone-map Y reflects lighting, occlusion, material and AgX together; not shader albedo.",
                        "Image diagnostics only, not a visual or real-device quality gate."],
    }, indent=2))


if __name__ == "__main__":
    main()
