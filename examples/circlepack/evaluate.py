"""Evaluator: validates the packing and scores the sum of radii. Do not show to the agent."""
import json
import sys
import time

import numpy as np

N = 26
TOL = 1e-9


def main() -> None:
    sys.path.insert(0, ".")
    from circles import pack  # noqa: E402

    started = time.time()
    c = np.asarray(pack(), dtype=float)
    if c.shape != (N, 3) or not np.all(np.isfinite(c)):
        raise SystemExit(f"pack() must return a finite ({N}, 3) array, got {c.shape}")
    x, y, r = c[:, 0], c[:, 1], c[:, 2]
    if np.any(r <= 0):
        raise SystemExit("all radii must be positive")
    if np.any(x - r < -TOL) or np.any(x + r > 1 + TOL) or np.any(y - r < -TOL) or np.any(y + r > 1 + TOL):
        raise SystemExit("a circle leaves the unit square")
    d = np.sqrt((x[:, None] - x[None, :]) ** 2 + (y[:, None] - y[None, :]) ** 2)
    gap = d - (r[:, None] + r[None, :])
    np.fill_diagonal(gap, np.inf)
    if gap.min() < -TOL:
        i, j = np.unravel_index(np.argmin(gap), gap.shape)
        raise SystemExit(f"circles {i} and {j} overlap by {-gap.min():.3g}")
    print(json.dumps({"score": float(r.sum()), "info": {"seconds": round(time.time() - started, 2), "min_gap": float(gap.min())}}))


if __name__ == "__main__":
    main()
