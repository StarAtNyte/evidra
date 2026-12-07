"""Circle packing construction (the program Evidra evolves).

pack() returns an (N, 3) array of circles (x, y, r) inside the unit square,
pairwise non-overlapping, maximizing the sum of radii. It may search or
optimize internally but must finish within about 60 seconds on one CPU core.

Baseline: a 6x5 grid of equal circles with 4 removed.
"""
import numpy as np

N = 26


def pack() -> np.ndarray:
    r = 1.0 / 12.0
    centers = [((2 * i + 1) * r, (2 * j + 1) * (1.0 / 10.0)) for j in range(5) for i in range(6)][:N]
    return np.array([(x, y, min(r, 0.1)) for x, y in centers])
