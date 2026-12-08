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


def _weibull_cdf(x):
    x = np.maximum(np.asarray(x, dtype=float), 0.0)
    return 1.0 - np.exp(-((x / 45.0) ** 3))


# w(g) = max(pmf(g), 1e-3) / max_g pmf(g), pmf(g) = F(g+0.5) - F(g-0.5)
_G = np.arange(101, dtype=float)
_PMF = _weibull_cdf(_G + 0.5) - _weibull_cdf(_G - 0.5)
_W = np.maximum(_PMF, 1e-3) / _PMF.max()

# Supply/demand-adaptive dead-zone threshold (h10).
# Demand R: expected small-item (< D) mass among the next 200 items, under the
# integer Weibull(3,45) item distribution (sizes 1..100, renormalised).
_SZ = np.arange(1, 101, dtype=float)
_P_INT = _weibull_cdf(_SZ + 0.5) - _weibull_cdf(_SZ - 0.5)
_P_INT = _P_INT / _P_INT.sum()
R_DEMAND = 200.0 * float(np.sum(_SZ * _P_INT * (_SZ < D)))
T_AMP = 6.0
# Module-level dead-supply estimate S (sum of gaps < D), refreshed only on
# small-item calls, where every dead bin with gap >= item is visible.
_STATE = {"S": 0.0}
STATS = {"calls": 0, "t_near_21": 0, "updates": 0, "resets": 0}


def _t_eff(item, bins):
    # New instance: nothing but fresh (empty) bins visible -> no dead supply.
    if bins.size == 0 or np.all(bins >= 100.0):
        _STATE["S"] = 0.0
        STATS["resets"] += 1
    elif item < D:
        _STATE["S"] = float(np.sum(bins[bins < D]))
        STATS["updates"] += 1
    s = _STATE["S"]
    t = T + T_AMP * float(np.tanh((s - R_DEMAND) / R_DEMAND))
    STATS["calls"] += 1
    if 20.0 <= t <= 22.0:
        STATS["t_near_21"] += 1
    return t


# Time-keyed regime switch. The parent rule wins early (n<=1000) but loses
# ground to ab-WorstFit over long runs, so after N_SWITCH items of the current
# instance we play ab-WorstFit (perfect fit, else worst fit among slack >= 21,
# else best fit). Instance progress is tracked with a mirror of the gap
# histogram of open bins: gaps never grow within an instance, so for every
# g >= item the visible count must be >= the mirrored count; a shortfall means
# a new instance started. Visible surpluses are newly opened bins (one unseen
# item each), which also advance the item counter.
N_SWITCH = 1000
T_AB = 21.0
_MIR = {"h": np.zeros(102, dtype=np.int64), "n": 0, "last": None,
        "fresh": False}
STATS.update({"late": 0, "mirror_resets": 0, "nonint": 0})


def _abwf(item, bins):
    slack = bins - item
    score = np.where(slack >= T_AB, 1000.0 + slack, -slack)
    score = np.where(slack == 0, 1e6, score)
    return score


def _track(item, bins):
    """Update the mirror for this call; return items seen this instance."""
    _MIR["fresh"] = False
    gi = np.rint(bins)
    if (not np.all(np.abs(gi - bins) < 1e-9)) or abs(round(item) - item) > 1e-9 \
            or np.any(gi < 0) or np.any(gi > 101):
        STATS["nonint"] += 1
        return 0  # unknown input format: stay in the parent regime
    key = (item, bins.tobytes())
    if key == _MIR["last"]:
        return _MIR["n"]  # duplicate call for the same item: do not re-apply
    _MIR["last"] = key
    _MIR["fresh"] = True
    gi = gi.astype(np.int64)
    s = int(round(item))
    vis = np.bincount(gi, minlength=102)[:102]
    h = _MIR["h"]
    lo = max(s, 0)
    if np.any(vis[lo:] < h[lo:]):
        h[:] = 0
        _MIR["n"] = 0
        STATS["mirror_resets"] += 1
    extra = np.maximum(vis[lo:] - h[lo:], 0)
    h[lo:] += extra
    _MIR["n"] += int(extra.sum()) + 1
    return _MIR["n"]


def _commit(item, bins, score):
    if not _MIR["fresh"]:
        return
    _MIR["fresh"] = False
    j = int(np.argmax(score))
    g = int(round(bins[j]))
    r = int(round(bins[j] - item))
    h = _MIR["h"]
    if 0 <= g < h.size and h[g] > 0:
        h[g] -= 1
    if 0 < r < h.size:
        h[r] += 1


def priority(item: float, bins: np.ndarray) -> np.ndarray:
    """Return one priority score per candidate bin (higher is chosen)."""
    bins = np.asarray(bins, dtype=float)
    item = float(item)
    if bins.size == 0:
        return np.zeros(0)
    n_seen = _track(item, bins)
    if n_seen > N_SWITCH:
        STATS["late"] += 1
        score = np.nan_to_num(_abwf(item, bins), nan=-1e9, posinf=1e9,
                              neginf=-1e9)
        _commit(item, bins, score)
        return score
    score = _parent(item, bins)
    if n_seen > 0:
        _commit(item, bins, score)
    return score


def _parent(item, bins):
    t_eff = _t_eff(item, bins)
    slack = bins - item
    score = -slack  # best fit among small-slack bins (range [-T, 0])
    big = slack >= t_eff
    if np.any(big) and bins.size > 1:
        # N(g): number of visible bins sharing this bin's gap (incl. itself)
        n_old = (bins[:, None] == bins[None, :]).sum(axis=1) - 1.0
        # N(g - s): number of visible bins already having the new gap
        n_new = (bins[None, :] == slack[:, None]).sum(axis=1).astype(float)
        # Demand-weighted imbalance: target N(g) proportional to the demand
        # for gap g (the item-size pmf), so the penalty is N(g)/w(g).
        # (demand weighting was refuted: use the raw count imbalance)
        ss = n_old - n_new
        # Scale-aware weight: with many open bins, the same gap class holds
        # many bins, so the raw count imbalance grows and would swamp the
        # worst-fit slack ordering. Normalise by sqrt(visible bins) so the
        # balancing term keeps a comparable influence at n=5000/10000.
        lam = LAM / np.sqrt(max(1.0, float(bins.size)) / 4.0)
        usable = 1000.0 + 50.0 * np.tanh(slack / 50.0) + lam * ss
        # Window: SS may only reorder bins near the worst-fit choice, so
        # headroom erosion cannot compound at large n.
        smax = np.max(np.where(big, slack, -np.inf))
        n_big = float(np.count_nonzero(big))
        w = 12.0 / np.sqrt(1.0 + n_big / 40.0)
        usable = np.where(slack < smax - w, usable - 200.0, usable)
    else:
        usable = 1000.0 + 50.0 * np.tanh(slack / 50.0)
    score = np.where(big, usable, score)
    # Small-item cluster branch: bins whose gap is already below D can only
    # ever be used by rare small items; route small items there (best fit)
    # instead of eroding a still-usable bin, which cuts final dead waste.
    dead = bins < D
    score = np.where(dead, 1e5 - slack, score)
    score = np.where(slack == 0, 1e6, score)
    return np.nan_to_num(score, nan=-1e9, posinf=1e9, neginf=-1e9)
