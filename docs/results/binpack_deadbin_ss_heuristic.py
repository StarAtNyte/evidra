"""Online bin packing priority function (the program Evidra evolves).

Perfect fit first; else, among bins that stay usable (slack >= T), a
sum-of-squares-style gap-balancing score plus worst fit; else best fit.

Sum-of-squares idea (Csirik et al.): keep the multiset of open-bin gaps
diverse so that future items find exact/near fits. Moving a bin out of a gap
class that is duplicated, into a gap class that is not yet represented, lowers
sum_g N(g)^2 and is preferred. Only bins that can hold the item are visible,
so N is counted over the visible bins (unknown classes count as empty).
"""
import numpy as np

T = 21.0
LAM = 15.0  # weight of one unit of gap-count imbalance, in slack units
D = 21.0  # gaps below D are "dead": only the rare small-item cluster fits


def priority(item: float, bins: np.ndarray) -> np.ndarray:
    """Return one priority score per candidate bin (higher is chosen)."""
    bins = np.asarray(bins, dtype=float)
    slack = bins - item
    score = -slack  # best fit among small-slack bins (range [-T, 0])
    big = slack >= T
    if np.any(big) and bins.size > 1:
        # N(g): number of visible bins sharing this bin's gap (incl. itself)
        n_old = (bins[:, None] == bins[None, :]).sum(axis=1) - 1.0
        # N(g - s): number of visible bins already having the new gap
        n_new = (bins[None, :] == slack[:, None]).sum(axis=1).astype(float)
        ss = n_old - n_new
        usable = 1000.0 + slack + LAM * ss
    else:
        usable = 1000.0 + slack
    score = np.where(big, usable, score)
    # Small-item cluster branch: bins whose gap is already below D can only
    # ever be used by rare small items; route small items there (best fit)
    # instead of eroding a still-usable bin, which cuts final dead waste.
    dead = bins < D
    score = np.where(dead, 1e5 - slack, score)
    score = np.where(slack == 0, 1e6, score)
    return np.nan_to_num(score, nan=-1e9, posinf=1e9, neginf=-1e9)
