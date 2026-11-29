"""Optional numpy tests for spectrum diagnostics; run with Python directly."""
import unittest
import numpy as np
from turf_spectrum import band_metrics, screen_metrics, distance_metrics


class SpectrumTests(unittest.TestCase):
    def test_constant_image(self):
        image = np.ones((360, 640)) * .3
        for region in screen_metrics(image).values():
            self.assertEqual(region["relativeStd"], 0)
            for band in region["bands"]:
                self.assertEqual(band["relativeRms"], 0)
                self.assertIsNone(band["directionMaxOverMean"])

    def test_known_wave(self):
        x = np.broadcast_to(np.arange(256), (128, 256))
        field = .1 * np.cos(2 * np.pi * x / 32)
        window = np.outer(np.hanning(128), np.hanning(256))
        low, mid, high = band_metrics(field, window, 1)
        self.assertAlmostEqual(low["relativeRms"], .1 / np.sqrt(2), places=4)
        self.assertGreater(low["directionMaxOverMean"], 5)
        self.assertLess(mid["relativeRms"], .001)
        self.assertLess(high["relativeRms"], .001)

    def test_radial_trend_and_mask(self):
        distance = np.broadcast_to(np.linspace(2, 8, 128)[:, None], (128, 256))
        mask = np.ones(distance.shape, dtype=bool)
        mask[:4] = False
        result = distance_metrics(np.full(distance.shape, .2), distance, mask, [2, 3, 4, 5, 6, 7, 8], 1)
        self.assertIsNotNone(result)
        self.assertEqual(result["relativeStd"], 0)
        self.assertLess(result["samples"], distance.size)
        self.assertIsNone(distance_metrics(distance, distance, ~mask & False, [2, 3, 4], 1))


if __name__ == "__main__":
    unittest.main()
