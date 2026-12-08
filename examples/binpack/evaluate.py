"""Evaluator for online bin packing. Do not show this file to the agent.

Instances: items drawn from Weibull(shape=3, scale=45), clipped to [1, 100],
rounded to integers, bin capacity 100 (the FunSearch Weibull setting).
Score per instance: excess bins over the L1 lower bound ceil(sum/capacity), in %.
Lower is better. Prints one JSON line: {"score", "units", "info"}.
"""
import argparse
import json
import math
import sys
import time

import numpy as np

CAPACITY = 100


def instance(seed: int, n: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return np.clip(np.round(rng.weibull(3.0, n) * 45), 1, CAPACITY).astype(float)


def pack(items: np.ndarray, priority) -> int:
    remaining = np.empty(len(items))
    used = 0
    for item in items:
        open_bins = remaining[:used]
        fits = np.nonzero(open_bins >= item)[0]
        if fits.size:
            scores = np.asarray(priority(float(item), open_bins[fits].copy()), dtype=float)
            if scores.shape != fits.shape or not np.all(np.isfinite(scores)):
                raise ValueError(f"priority must return {fits.size} finite scores, got shape {scores.shape}")
            choice = fits[int(np.argmax(scores))]
            remaining[choice] -= item
        else:
            remaining[used] = CAPACITY - item
            used += 1
    return used


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--split", choices=["train", "holdout"], default="train")
    args = parser.parse_args()
    sys.path.insert(0, ".")
    from heuristic import priority  # noqa: E402

    if args.split == "train":
        # mixed sizes so a heuristic must generalize across scale, not fit n=1000
        specs = [(seed, 1000) for seed in range(100)] + [(5_000 + seed, 5000) for seed in range(12)]
    else:  # unseen seeds, plus a size (n=10000) the search never evaluates on
        specs = [(10_000 + seed, 1000) for seed in range(60)] + [(20_000 + seed, 5000) for seed in range(12)] + [(30_000 + seed, 10000) for seed in range(4)]
    units = {}
    started = time.time()
    for seed, n in specs:
        items = instance(seed, n)
        bound = math.ceil(items.sum() / CAPACITY)
        bins = pack(items, priority)
        units[f"s{seed}-n{n}"] = 100.0 * (bins - bound) / bound
    score = float(np.mean(list(units.values())))
    print(json.dumps({"score": score, "units": units, "info": {"instances": len(specs), "seconds": round(time.time() - started, 2)}}))


if __name__ == "__main__":
    main()
