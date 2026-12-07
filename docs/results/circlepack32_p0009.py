"""Circle packing construction (the program Evidra evolves).

pack() returns an (N, 3) array of circles (x, y, r) inside the unit square,
pairwise non-overlapping, maximizing the sum of radii.

Method: an elite-pool basin-hopping search where every candidate is refined by
a two-level local optimizer.
  1. Penalty continuation (cheap, unconstrained): the quadratic-penalty energy
        E = -sum(r) + mu * (overlap^2 + boundary_violation^2)
     is minimized with box-bounded L-BFGS-B while mu grows by decades. This
     lets circles migrate into new arrangements.
  2. Exact polish: SLSQP on the constrained problem, with analytic Jacobians
     and a *neighbour-pruned* constraint set. Only pairs that are close at the
     start (plus any pair found violated afterwards) enter the problem, which
     keeps each solve small, so many more candidates fit in the time budget.
Candidates come from fresh seeded random starts or from hole-reinsertion moves
(the smallest circle is removed and placed in the largest empty region, then
the packing is re-optimized) applied to elite packings. The elite pool keeps
the best distinct packings. Every result is strictly repaired and validated,
and the best valid packing is never worse than the carried state.

State carry-over: solution.json (written by the parent) seeds the elite pool
and the RNG; the best valid packing is written back for children.
"""
import json
import os
import time
import zlib

import numpy as np
from scipy.optimize import minimize

N = 32
STATE = "solution.json"
TIME_BUDGET = 44.0  # seconds of search, well under the 60 s limit
MUS = (1e1, 1e2, 1e3, 1e4, 1e5, 1e6)
ELITE_SIZE = 6
NEAR_MARGIN = 0.12  # pairs closer than r_i + r_j + margin enter SLSQP

IU, JU = np.triu_indices(N, k=1)
PBOUNDS = [(0.0, 1.0)] * (2 * N) + [(0.0, 0.5)] * N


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
    k = int(np.ceil(np.sqrt(N)))
    r = 1.0 / (2 * k)
    centers = [((2 * i + 1) * r, (2 * j + 1) * r) for j in range(k) for i in range(k)][:N]
    return np.array([(x, y, r) for x, y in centers])


def is_valid(c: np.ndarray) -> bool:
    """Strict check: boundary and pairwise overlap with no tolerance."""
    x, y, r = c[:, 0], c[:, 1], c[:, 2]
    if not np.all(np.isfinite(c)) or np.any(r < 0):
        return False
    if np.any(x - r < 0) or np.any(x + r > 1) or np.any(y - r < 0) or np.any(y + r > 1):
        return False
    d = np.hypot(x[IU] - x[JU], y[IU] - y[JU])
    return bool(np.all(d >= r[IU] + r[JU]))


def repair(c: np.ndarray) -> np.ndarray:
    """Shrink radii minimally until the packing is strictly valid."""
    c = c.copy()
    for _ in range(200):
        x, y = c[:, 0], c[:, 1]
        r = np.minimum.reduce([c[:, 2], x, 1 - x, y, 1 - y])
        c[:, 2] = np.maximum(r, 0.0)
        d = np.hypot(c[IU, 0] - c[JU, 0], c[IU, 1] - c[JU, 1])
        s = c[IU, 2] + c[JU, 2]
        bad = d < s
        if not np.any(bad):
            return c
        ratio = np.where(s > 0, d / np.maximum(s, 1e-300), 0.0) * (1 - 1e-15)
        for k in np.nonzero(bad)[0]:
            i, j = IU[k], JU[k]
            c[i, 2] *= ratio[k]
            c[j, 2] *= ratio[k]
        c[:, 2] = np.maximum(c[:, 2], 0.0)
    return c


def score(c: np.ndarray) -> float:
    return float(c[:, 2].sum())


# ---------------- stage 1: penalty continuation ----------------
def _energy(z, mu):
    x, y, r = z[:N], z[N:2 * N], z[2 * N:]
    dx = x[IU] - x[JU]
    dy = y[IU] - y[JU]
    d = np.sqrt(dx * dx + dy * dy) + 1e-12
    op = np.maximum(r[IU] + r[JU] - d, 0.0)
    bl = np.maximum(r - x, 0.0)
    br = np.maximum(x + r - 1.0, 0.0)
    bb = np.maximum(r - y, 0.0)
    bt = np.maximum(y + r - 1.0, 0.0)
    f = -r.sum() + mu * (np.dot(op, op) + np.dot(bl, bl) + np.dot(br, br)
                         + np.dot(bb, bb) + np.dot(bt, bt))
    c = 2.0 * mu * op
    ux = dx / d
    uy = dy / d
    gx = np.zeros(N)
    gy = np.zeros(N)
    gr = -np.ones(N)
    np.add.at(gx, IU, -c * ux)
    np.add.at(gx, JU, c * ux)
    np.add.at(gy, IU, -c * uy)
    np.add.at(gy, JU, c * uy)
    np.add.at(gr, IU, c)
    np.add.at(gr, JU, c)
    gr += 2.0 * mu * (bl + br + bb + bt)
    gx += 2.0 * mu * (-bl + br)
    gy += 2.0 * mu * (-bb + bt)
    return f, np.concatenate([gx, gy, gr])


def _relax(z0):
    z = z0.copy()
    for mu in MUS:
        res = minimize(_energy, z, args=(mu,), jac=True, method="L-BFGS-B",
                       bounds=PBOUNDS, options={"maxiter": 2000, "ftol": 1e-15,
                                                "gtol": 1e-10})
        z = res.x
    return np.stack([z[:N], z[N:2 * N], z[2 * N:]], axis=1)


# ---------------- stage 2: neighbour-pruned exact SLSQP polish ----------------
def _cons_factory(I, J):
    m = len(I)
    rows_p = np.arange(m)

    def cons(z):
        x, y, r = z[:N], z[N:2 * N], z[2 * N:]
        dx = x[I] - x[J]
        dy = y[I] - y[J]
        rs = r[I] + r[J]
        return np.concatenate([dx * dx + dy * dy - rs * rs,
                               x - r, 1 - x - r, y - r, 1 - y - r])

    def jac(z):
        x, y, r = z[:N], z[N:2 * N], z[2 * N:]
        dx = x[I] - x[J]
        dy = y[I] - y[J]
        rs = r[I] + r[J]
        J_ = np.zeros((m + 4 * N, 3 * N))
        J_[rows_p, I] = 2 * dx
        J_[rows_p, J] = -2 * dx
        J_[rows_p, N + I] = 2 * dy
        J_[rows_p, N + J] = -2 * dy
        J_[rows_p, 2 * N + I] = -2 * rs
        J_[rows_p, 2 * N + J] = -2 * rs
        a = np.arange(N)
        o = m
        J_[o + a, a] = 1.0
        J_[o + a, 2 * N + a] = -1.0
        o += N
        J_[o + a, a] = -1.0
        J_[o + a, 2 * N + a] = -1.0
        o += N
        J_[o + a, N + a] = 1.0
        J_[o + a, 2 * N + a] = -1.0
        o += N
        J_[o + a, N + a] = -1.0
        J_[o + a, 2 * N + a] = -1.0
        return J_

    return cons, jac


def _near_pairs(c, margin=NEAR_MARGIN):
    d = np.hypot(c[IU, 0] - c[JU, 0], c[IU, 1] - c[JU, 1])
    k = d - (c[IU, 2] + c[JU, 2]) < margin
    return IU[k], JU[k]


def _polish(c, rounds=3):
    """SLSQP on the exact problem; the pair set grows if a pair is violated."""
    I, J = _near_pairs(c)
    z = np.concatenate([c[:, 0], c[:, 1], c[:, 2]])
    gobj = np.zeros(3 * N)
    gobj[2 * N:] = -1.0
    best = repair(c)
    for _ in range(rounds):
        cons, jac = _cons_factory(I, J)
        try:
            res = minimize(lambda q: -q[2 * N:].sum(), z, jac=lambda q: gobj,
                           method="SLSQP", bounds=PBOUNDS,
                           constraints=[{"type": "ineq", "fun": cons, "jac": jac}],
                           options={"maxiter": 400, "ftol": 1e-16})
            z = res.x
        except (ValueError, FloatingPointError):
            break
        cand = np.stack([z[:N], z[N:2 * N], z[2 * N:]], axis=1)
        cand = repair(cand)
        if is_valid(cand) and score(cand) > score(best):
            best = cand
        # add any close pair not yet in the constraint set, then re-solve
        dd = np.hypot(cand[IU, 0] - cand[JU, 0], cand[IU, 1] - cand[JU, 1])
        close = dd - (cand[IU, 2] + cand[JU, 2]) < 1e-9
        newI, newJ = IU[close], JU[close]
        have = set(zip(I.tolist(), J.tolist()))
        extra = [(i, j) for i, j in zip(newI.tolist(), newJ.tolist()) if (i, j) not in have]
        if not extra:
            break
        I = np.concatenate([I, [p[0] for p in extra]]).astype(int)
        J = np.concatenate([J, [p[1] for p in extra]]).astype(int)
    return best


SCREEN_MARGIN = 0.03  # polish only candidates whose penalty result is near the pool's worst


def _local_opt(z0, gate=None):
    """Penalty relax, then exact polish; returns None if screened out by `gate`."""
    c = repair(_relax(z0))
    if gate is not None and score(c) < gate:
        return None
    return _polish(c)


# ---------------- candidate generators ----------------
def _random_start(rng):
    x = rng.uniform(0.05, 0.95, N)
    y = rng.uniform(0.05, 0.95, N)
    r = rng.uniform(0.02, 0.08, N)
    return np.concatenate([x, y, r])


ROW_COMPS = (
    (6, 5, 6, 5, 5, 5),
    (5, 6, 5, 6, 5, 5),
    (6, 6, 5, 5, 5, 5),
    (7, 6, 6, 7, 6),
    (6, 5, 5, 6, 5, 5),
)


def _row_counts(rng):
    """A row composition summing to N: a fixed template or a random 5-6 row split."""
    if rng.random() < 0.6:
        return ROW_COMPS[int(rng.integers(len(ROW_COMPS)))]
    k = int(rng.integers(5, 7))
    counts = np.full(k, N // k)
    for _ in range(N - int(counts.sum())):
        counts[int(rng.integers(k))] += 1
    for _ in range(8):  # move single circles between rows, keeping counts in [4, 8]
        a, b = rng.integers(k, size=2)
        if a != b and counts[a] > 4 and counts[b] < 8:
            counts[a] -= 1
            counts[b] += 1
    return tuple(int(v) for v in counts)


def _template_start(rng):
    """Staggered row lattice: row heights follow the row's mean diameter, centres are
    evenly spaced in each row with a half-pitch offset on alternating rows, and radii
    are 0.9 x the local clearance. Returned in the same flat layout as _random_start."""
    comp = _row_counts(rng)
    widths = np.array([1.0 / n for n in comp])  # pitch per row, proportional to diameter
    heights = widths / widths.sum()             # row bands stacked to fill [0, 1]
    tops = np.concatenate([[0.0], np.cumsum(heights)])
    xs, ys, rs = [], [], []
    for i, n in enumerate(comp):
        alt = 1.0 if i % 2 else 0.0
        p = 1.0 / (n + 0.5 * alt)
        yc = 0.5 * (tops[i] + tops[i + 1])
        band = heights[i]
        for k in range(n):
            x = (k + 0.5 + 0.5 * alt) * p
            clear = min(p / 2, band / 2, x, 1 - x, yc, 1 - yc)
            xs.append(x)
            ys.append(yc)
            rs.append(0.9 * clear)
    x = np.clip(np.array(xs) + rng.normal(0, 0.003, N), 0.02, 0.98)
    y = np.clip(np.array(ys) + rng.normal(0, 0.003, N), 0.02, 0.98)
    r = np.maximum(np.array(rs) * rng.uniform(0.9, 1.0, N), 0.005)
    return np.concatenate([x, y, r])


def _hole_reinsert(c, rng, k=1):
    """Remove the k smallest circles and place them in the largest free holes."""
    c = c.copy()
    order = np.argsort(c[:, 2])
    for idx in order[:k]:
        others = np.delete(np.arange(N), idx)
        cand = rng.uniform(0.0, 1.0, size=(3000, 2))
        clear = np.minimum.reduce([cand[:, 0], 1 - cand[:, 0], cand[:, 1], 1 - cand[:, 1]])
        dx = cand[:, None, 0] - c[None, others, 0]
        dy = cand[:, None, 1] - c[None, others, 1]
        gap = np.sqrt(dx * dx + dy * dy) - c[None, others, 2]
        clear = np.minimum(clear, gap.min(axis=1))
        best = int(np.argmax(clear))
        c[idx, 0], c[idx, 1] = cand[best]
        c[idx, 2] = max(clear[best], 0.0) * 0.5
    return c


def _shake(c, rng):
    sigma = rng.choice([0.01, 0.03, 0.06])
    x = np.clip(c[:, 0] + rng.normal(0, sigma, N), 0.0, 1.0)
    y = np.clip(c[:, 1] + rng.normal(0, sigma, N), 0.0, 1.0)
    return np.stack([x, y, c[:, 2] * 0.9], axis=1)


def _make_candidate(elite, rng):
    u = rng.random()
    if u < 0.25 or not elite:
        return _random_start(rng)
    if u < 0.5:
        return _template_start(rng)
    base = elite[int(rng.integers(len(elite)))][1]
    if u < 0.75:
        return _hole_reinsert(base, rng, k=int(rng.integers(1, 4)))
    return _shake(base, rng)


def _update_elite(elite, c):
    s = score(c)
    for cs, _ in elite:
        if abs(cs - s) < 1e-9:
            return
    elite.append((s, c))
    elite.sort(key=lambda t: -t[0])
    del elite[ELITE_SIZE:]


def pack() -> np.ndarray:
    best = grid()
    carried = load_state()
    if carried is not None and is_valid(carried) and score(carried) > score(best):
        best = carried  # never worse than the parent

    seed = zlib.crc32(np.asarray(best).tobytes()) & 0xFFFFFFFF
    rng = np.random.default_rng(seed)
    t0 = time.time()

    elite = []
    _update_elite(elite, best)
    if carried is not None and is_valid(carried):
        _update_elite(elite, repair(carried))

    while time.time() - t0 < TIME_BUDGET:
        z0 = _make_candidate(elite, rng)
        if z0.ndim == 2:
            start = z0
        else:
            start = np.stack([z0[:N], z0[N:2 * N], z0[2 * N:]], axis=1)
        gate = None
        if len(elite) >= ELITE_SIZE:
            gate = elite[-1][0] - SCREEN_MARGIN
        c = _local_opt(np.concatenate([start[:, 0], start[:, 1], start[:, 2]]), gate)
        if c is None:  # screened out: penalty result too weak to enter the pool
            continue
        if is_valid(c):
            _update_elite(elite, c)
            if score(c) > score(best):
                best = c

    best = repair(best)
    if not is_valid(best):
        best = grid()
    save_state(best)
    return best
