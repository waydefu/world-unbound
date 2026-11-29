"""Screen-space spectral diagnostics for matched terrain frames, not a quality gate.

Used by turf-distance-diagnostics.py --spectrum. No SciPy/new CI dependencies.
"""
import numpy as np


def band_metrics(field, window, pixel_size):
    # Parseval normalization: RMS of the relative luminance in a period band,
    # corrected by the squared window's mean. Angular means account for unequal
    # Fourier-bin counts in the twelve sectors (angles refer to frequency vectors).
    power = np.abs(np.fft.fft2(field * window)) ** 2
    fy, fx = np.meshgrid(np.fft.fftfreq(field.shape[0], d=pixel_size),
                         np.fft.fftfreq(field.shape[1], d=pixel_size), indexing="ij")
    freq = np.hypot(fx, fy)
    theta = np.mod(np.arctan2(fy, fx), np.pi)
    normalization = field.size * np.sqrt(np.mean(window ** 2))
    result = []
    for short, long in ((16, 64), (6, 16), (2, 6)):
        valid = (freq >= 1 / long) & (freq < 1 / short)
        total = float(np.sum(power[valid]))
        sectors = []
        for k in range(12):
            sector = valid & (theta >= k * np.pi / 12) & (theta < (k + 1) * np.pi / 12)
            sectors.append(float(np.mean(power[sector])) if np.any(sector) else None)
        occupied = [s for s in sectors if s is not None]
        result.append({
            "periodPxAtWidth640": [short, long], "fourierBins": int(valid.sum()),
            "relativeRms": float(np.sqrt(total) / normalization) if valid.any() and normalization > 0 else None,
            "directionMaxOverMean": (float(max(occupied) / np.mean(occupied))
                                     if len(occupied) == 12 and np.mean(occupied) > 0 else None),
            "frequencyDirectionDeg": (float((sectors.index(max(occupied)) + .5) * 15)
                                      if len(occupied) == 12 and np.mean(occupied) > 0 else None),
            "peakPowerFraction": float(np.max(power[valid]) / total) if total > 0 else None,
        })
    return result


def screen_metrics(image):
    """Fixed relative screen ROIs; row-median detrending, explicitly not ground masks."""
    height, width = image.shape
    regions = {
        "far": (.125, .875, .05, 112 / 360),
        "mid": (.25, .75, .15, .55),
        "near": (.3125, .6875, .6, .95),
    }
    results = {}
    for name, (left, right, top, bottom) in regions.items():
        # The original far ROI is x=80..560 and y=18..112 at 640x360.
        rect = image[round(top * height):round(bottom * height), round(left * width):round(right * width)]
        if min(rect.shape) < 8:
            results[name] = None
            continue
        trend = np.maximum(np.median(rect, axis=1, keepdims=True), 1e-6)
        relative = rect / trend - 1
        relative -= np.mean(relative)
        window = np.outer(np.hanning(rect.shape[0]), np.hanning(rect.shape[1]))
        results[name] = {"samples": int(rect.size), "bounds": [left, right, top, bottom],
                         "relativeStd": float(np.std(relative)),
                         "bands": band_metrics(relative, window, 640 / width)}
    return results


def distance_metrics(image, distance, mask, edges, pixel_size):
    """Remove distance-bin luminance trends before the windowed FFT.

    Rays with no ground intersection are masked to 0. Irregular boundaries and
    coarse sampled rays can inject spectral power; compare only identical masks.
    """
    if np.count_nonzero(mask) < 100:
        return None
    centres, medians = [], []
    for lo, hi in zip(edges, edges[1:]):
        inside = mask & (distance >= lo) & (distance < hi)
        if inside.sum() >= 11:
            centres.append((lo + hi) / 2)
            medians.append(np.median(image[inside]))
    if len(centres) < 2:
        return None
    mask = mask & (distance >= edges[0]) & (distance < edges[-1])
    ys, xs = np.where(mask)
    if ys.size < 100 or min(ys.max() - ys.min(), xs.max() - xs.min()) < 8:
        return None
    region = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    valid = mask[region]
    y = image[region]
    relative = np.zeros_like(y)
    trend = np.maximum(np.interp(distance[region][valid], centres, medians), 1e-6)
    values = y[valid] / trend - 1
    relative[valid] = values - np.mean(values)
    window = np.outer(np.hanning(y.shape[0]), np.hanning(y.shape[1])) * valid
    return {
        "samples": int(valid.sum()), "windowBounds": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
        "coverage": float(valid.mean()), "relativeStd": float(np.std(values)),
        "bands": band_metrics(relative, window, pixel_size),
    }
