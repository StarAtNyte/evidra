"""Evaluator for the first autocorrelation inequality. Do not show to the agent.

f is a nonnegative step function on [-1/4, 1/4] with N equal steps of heights h. Its
autoconvolution f*f is piecewise linear with knots at multiples of the step width w = 1/(2N),
with knot values w * (h conv h). So, exactly,

    max(f*f) / (integral f)^2 = 2N * max(h conv h) / (sum h)^2

and any such f proves C1 <= that value. Lower is better. The convolution is computed by FFT
in float64 (relative error ~1e-13, far below differences between known constructions); the
largest few values are recomputed directly.
"""
import json
import sys
import time

import numpy as np

MAX_N = 1 << 19


def score(h: np.ndarray) -> tuple[float, int]:
    n = len(h)
    size = 1 << int(np.ceil(np.log2(2 * n)))
    conv = np.fft.irfft(np.fft.rfft(h, size) ** 2, size)[: 2 * n - 1]
    k = int(np.argmax(conv))
    # Recompute the largest FFT values directly, so FFT rounding cannot hide a higher peak.
    def direct(j: int) -> float:
        lo, hi = max(0, j - n + 1), min(j, n - 1)
        return float(np.dot(h[lo:hi + 1], h[j - hi:j - lo + 1][::-1]))
    m = max(float(conv.max()), *(direct(int(j)) for j in np.argsort(conv)[-8:]))
    return 2 * n * m / float(h.sum()) ** 2, k


def main() -> None:
    sys.path.insert(0, ".")
    from construct import construct  # noqa: E402

    started = time.time()
    h = np.asarray(construct(), dtype=np.float64).ravel()
    n = len(h)
    if not 1 <= n <= MAX_N:
        raise SystemExit(f"construct() must return between 1 and {MAX_N} step heights, got {n}")
    if not np.all(np.isfinite(h)) or h.min() < 0 or h.sum() <= 0:
        raise SystemExit("heights must be finite, nonnegative and not all zero")
    s, k = score(h)
    print(json.dumps({"score": s, "info": {"steps": n, "argmax_knot": k, "seconds": round(time.time() - started, 2)}}))


if __name__ == "__main__":
    main()
