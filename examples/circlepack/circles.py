"""Circle packing construction (the program Evidra evolves).

pack() returns an (N, 3) array of circles (x, y, r) inside the unit square,
pairwise non-overlapping, maximizing the sum of radii. It may search or
optimize internally but must finish within about 60 seconds on one CPU core.

State carry-over: if solution.json (written by the parent program) exists in
the working directory, pack() may start from it. pack() writes its result to
solution.json so its children can continue from there.

Baseline: a square grid of equal circles (first N kept), or the carried solution
if that is better.
"""
import json
import os

import numpy as np

N = 26
STATE = "solution.json"


def load_state():
    """The parent's solution as an (N, 3) array, or None."""
    if not os.path.exists(STATE):
        return None
    try:
        c = np.asarray(json.load(open(STATE)), dtype=float)
        return c if c.shape == (N, 3) and np.all(np.isfinite(c)) else None
    except (ValueError, OSError):
        return None


def save_state(c: np.ndarray) -> None:
    with open(STATE, "w") as f:
        json.dump(np.asarray(c).tolist(), f)


def grid() -> np.ndarray:
    k = int(np.ceil(np.sqrt(N)))  # k x k grid of equal circles, first N kept
    r = 1.0 / (2 * k)
    centers = [((2 * i + 1) * r, (2 * j + 1) * r) for j in range(k) for i in range(k)][:N]
    return np.array([(x, y, r) for x, y in centers])


def pack() -> np.ndarray:
    best = grid()
    carried = load_state()
    if carried is not None and carried[:, 2].sum() > best[:, 2].sum():
        best = carried  # never worse than the parent
    save_state(best)
    return best
