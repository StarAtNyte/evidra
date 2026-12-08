"""First autocorrelation inequality: the construction Evidra evolves.

construct() returns the heights h (length N, nonnegative) of a step function f on
[-1/4, 1/4] with N equal steps. The score is

    C(h) = 2N * max(h conv h) / (sum h)^2        (lower is better)

which is exactly max(f*f) / (integral f)^2, an upper bound on the constant C1.
It may optimize internally but must finish within about 180 seconds on one CPU core.

State carry-over: if heights.b64 (written by the parent program) exists, construct() may
start from it; it writes its result there so its children can continue.

Baseline: the constant function (C = 2), or the carried heights if better.
"""
import base64
import os

import numpy as np

STATE = "heights.b64"


def load_state():
    """The parent's heights, or None."""
    if not os.path.exists(STATE):
        return None
    try:
        h = np.frombuffer(base64.b64decode(open(STATE).read()), dtype="<f8").copy()
        return h if h.size and np.all(np.isfinite(h)) and h.min() >= 0 and h.sum() > 0 else None
    except (ValueError, OSError):
        return None


def save_state(h: np.ndarray) -> None:
    with open(STATE, "w") as f:
        f.write(base64.b64encode(np.asarray(h, dtype="<f8").tobytes()).decode())


def score(h: np.ndarray) -> float:
    n = len(h)
    size = 1 << int(np.ceil(np.log2(2 * n)))
    conv = np.fft.irfft(np.fft.rfft(h, size) ** 2, size)[: 2 * n - 1]
    return 2 * n * conv.max() / h.sum() ** 2


def construct() -> np.ndarray:
    best = np.ones(64)
    carried = load_state()
    if carried is not None and score(carried) < score(best):
        best = carried
    save_state(best)
    return best
