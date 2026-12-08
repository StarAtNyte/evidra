"""Circle packing construction (the program Evidra evolves).

pack() returns an (N, 3) array of circles (x, y, r) inside the unit square,
pairwise non-overlapping, maximizing the sum of radii. It may search or
optimize internally but must finish within about 60 seconds on one CPU core.

Method (crossover): three start generators feed one local optimizer.

  * Starts. (a) SRP-style multistart: from random layouts, alternate a
    random displacement with a few normalized-gradient steps on a penalty
    energy while the step sizes shrink. (b) Hex-row lattice starts with
    several row-count patterns summing to 26. (c) The carried incumbent
    and its largest-hole relocations.
  * Local optimizer. Penalty continuation (L-BFGS-B with exact gradients,
    K from 1e2 to 1e6) relaxes each start. Promising candidates are then
    polished by joint SLSQP over (x, y, r) with analytic Jacobians.
  * Search. A Metropolis basin-hopping chain perturbs the incumbent
    (largest-hole move, jitter, radius shrink), re-relaxes and polishes.

Every candidate is repaired to strict feasibility before comparison, so only
valid packings can win.

State carry-over: if solution.json (written by the parent program) exists in
the working directory, pack() starts from it. pack() writes its result to
solution.json so its children can continue from there.
"""
import json
import math
import os
import time

import numpy as np
from scipy.optimize import minimize

N = 26
STATE = "solution.json"
TIME_BUDGET = 40.0  # seconds, soft guard well under the 60 s limit
MARGIN = 1e-12
K_SCHEDULE = (1e2, 1e3, 1e4, 1e5, 1e6)
SEED = 12345
SRP_SHARE = 0.55      # fraction of the budget for SRP multistart
LATTICE_SHARE = 0.10  # fraction of the budget for lattice starts
HOP_STOP = 0.95       # basin hopping runs until this fraction of the budget
T0 = 0.003            # Metropolis temperature for the hop chain (in sum-r units)

_I, _J = np.triu_indices(N, k=1)
_P = len(_I)
_BOUNDS = [(0.0, 1.0)] * (2 * N) + [(0.0, 0.5)] * N
_GRID = np.stack(np.meshgrid(np.linspace(0, 1, 121), np.linspace(0, 1, 121)), -1).reshape(-1, 2)

_LATTICE_PATTERNS = [
    (5, 5, 6, 5, 5),
    (6, 5, 5, 5, 5),
    (5, 6, 5, 5, 5),
    (4, 5, 4, 5, 4, 4),
    (5, 4, 5, 4, 4, 4),
]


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
    r = 1.0 / 12.0
    centers = [((2 * i + 1) * r, (2 * j + 1) * 0.1) for j in range(5) for i in range(6)][:N]
    return np.array([(x, y, r) for x, y in centers])


def repair(c: np.ndarray) -> np.ndarray:
    """Shrink radii until every wall and pair constraint holds strictly."""
    x = np.clip(c[:, 0], 0.0, 1.0)
    y = np.clip(c[:, 1], 0.0, 1.0)
    r = np.maximum(c[:, 2], 0.0)
    for _ in range(500):
        r = np.minimum.reduce([r, x, 1 - x, y, 1 - y])
        r = np.maximum(r, 0.0)
        d = np.hypot(x[_I] - x[_J], y[_I] - y[_J])
        excess = r[_I] + r[_J] - d
        if np.all(excess <= 0):
            break
        bad = excess > 0
        ex = np.zeros(N)
        np.add.at(ex, _I[bad], excess[bad] / 2)
        np.add.at(ex, _J[bad], excess[bad] / 2)
        r = np.maximum(r - ex - MARGIN, 0.0)
    r = np.maximum(r - MARGIN, 0.0)
    return np.column_stack([x, y, r])


def score(c: np.ndarray) -> float:
    return float(np.sum(c[:, 2]))


def _energy(z, K):
    """Penalty energy and its exact gradient."""
    x = z[:N]
    y = z[N:2 * N]
    r = z[2 * N:]
    gx = np.zeros(N)
    gy = np.zeros(N)
    gr = -np.ones(N)  # from the objective -sum(r)
    f = -np.sum(r)

    dx = x[_I] - x[_J]
    dy = y[_I] - y[_J]
    d = np.sqrt(dx * dx + dy * dy + 1e-18)
    p = np.maximum(r[_I] + r[_J] - d, 0.0)
    f += K * np.dot(p, p)
    coef = 2.0 * K * p
    gr += np.bincount(_I, coef, N) + np.bincount(_J, coef, N)
    px = -coef * dx / d
    py = -coef * dy / d
    gx += np.bincount(_I, px, N) - np.bincount(_J, px, N)
    gy += np.bincount(_I, py, N) - np.bincount(_J, py, N)

    for u, g_u in ((x, gx), (y, gy)):
        a = np.maximum(r - u, 0.0)  # left/bottom overlap
        b = np.maximum(u + r - 1.0, 0.0)  # right/top overlap
        f += K * (np.dot(a, a) + np.dot(b, b))
        g_u += K * (-2.0 * a + 2.0 * b)
        gr += K * (2.0 * a + 2.0 * b)

    return f, np.concatenate([gx, gy, gr])


def _relax(z, schedule=K_SCHEDULE):
    z = np.asarray(z, dtype=float).copy()
    for K in schedule:
        res = minimize(_energy, z, args=(K,), jac=True, method="L-BFGS-B",
                       bounds=_BOUNDS,
                       options={"maxiter": 800, "maxfun": 1200,
                                "ftol": 1e-15, "gtol": 1e-10})
        z = res.x
    return z


def _to_circles(z):
    return np.column_stack([z[:N], z[N:2 * N], z[2 * N:]])


def _cons(z):
    """Strict constraints g(z) >= 0: pair |c_i-c_j|^2-(r_i+r_j)^2 and walls."""
    x, y, r = z[:N], z[N:2 * N], z[2 * N:]
    dx = x[_I] - x[_J]
    dy = y[_I] - y[_J]
    rs = r[_I] + r[_J]
    pair = dx * dx + dy * dy - rs * rs
    wall = np.concatenate([x - r, 1 - x - r, y - r, 1 - y - r])
    return np.concatenate([pair, wall])


def _cons_jac(z):
    """Analytic Jacobian of _cons, shape (P + 4N, 3N)."""
    x, y, r = z[:N], z[N:2 * N], z[2 * N:]
    dx = x[_I] - x[_J]
    dy = y[_I] - y[_J]
    rs = r[_I] + r[_J]
    jac = np.zeros((_P + 4 * N, 3 * N))
    k = np.arange(_P)
    jac[k, _I] = 2 * dx
    jac[k, _J] = -2 * dx
    jac[k, N + _I] = 2 * dy
    jac[k, N + _J] = -2 * dy
    jac[k, 2 * N + _I] = -2 * rs
    jac[k, 2 * N + _J] = -2 * rs
    idx = np.arange(N)
    w = _P
    jac[w + idx, idx] = 1.0
    jac[w + idx, 2 * N + idx] = -1.0
    jac[w + N + idx, idx] = -1.0
    jac[w + N + idx, 2 * N + idx] = -1.0
    jac[w + 2 * N + idx, N + idx] = 1.0
    jac[w + 2 * N + idx, 2 * N + idx] = -1.0
    jac[w + 3 * N + idx, N + idx] = -1.0
    jac[w + 3 * N + idx, 2 * N + idx] = -1.0
    return jac


def _polish(c, maxiter=300):
    """Joint SLSQP over (x, y, r) from a relaxed layout; returns a candidate."""
    z0 = np.concatenate([c[:, 0], c[:, 1], c[:, 2]])
    res = minimize(lambda z: -np.sum(z[2 * N:]),
                   z0,
                   jac=lambda z: np.concatenate([np.zeros(2 * N), -np.ones(N)]),
                   method="SLSQP",
                   bounds=_BOUNDS,
                   constraints=[{"type": "ineq", "fun": _cons, "jac": _cons_jac}],
                   options={"maxiter": maxiter, "ftol": 1e-15})
    return _to_circles(res.x)


def _is_valid(c):
    x, y, r = c[:, 0], c[:, 1], c[:, 2]
    if np.any(r < 0) or np.any(x - r < 0) or np.any(x + r > 1) \
            or np.any(y - r < 0) or np.any(y + r > 1):
        return False
    d = np.hypot(x[_I] - x[_J], y[_I] - y[_J])
    return bool(np.all(r[_I] + r[_J] <= d))


def _largest_hole(c, skip, rng):
    """Point of the square with the largest clearance to other circles and walls."""
    pts = np.vstack([_GRID, rng.uniform(0, 1, (400, 2))])
    others = np.delete(np.arange(N), skip)
    d = np.hypot(pts[:, None, 0] - c[others, 0][None], pts[:, None, 1] - c[others, 1][None])
    clear = np.min(d - c[others, 2][None], axis=1)
    wall = np.minimum.reduce([pts[:, 0], 1 - pts[:, 0], pts[:, 1], 1 - pts[:, 1]])
    clear = np.minimum(clear, wall)
    return tuple(pts[int(np.argmax(clear))])


def _srp_start(rng):
    """SRP-style start: perturb, then normalized-gradient steps with shrinking scale.

    Each round displaces all centers by sigma, runs a few normalized-gradient
    steps (step = eta * g/|g|) on the penalty energy at a moderate K, and
    shrinks sigma and eta geometrically. The result is a layout that has
    been stirred out of its initial arrangement before the exact relaxation.
    """
    x = rng.uniform(0.05, 0.95, N)
    y = rng.uniform(0.05, 0.95, N)
    r = np.full(N, 0.02)
    z = np.concatenate([x, y, r])
    sigma, eta = 0.06, 0.02
    n_rounds = 120
    decay = (0.01 / 0.06) ** (1.0 / n_rounds)
    for _ in range(n_rounds):
        z[:2 * N] += rng.normal(0.0, sigma, 2 * N)
        z[:2 * N] = np.clip(z[:2 * N], 0.0, 1.0)
        for _ in range(5):
            _, g = _energy(z, 1e3)
            gn = np.linalg.norm(g)
            if gn < 1e-12:
                break
            z = z - eta * g / gn
            z = np.clip(z, np.array(_BOUNDS)[:, 0], np.array(_BOUNDS)[:, 1])
        sigma *= decay
        eta *= decay
    return _relax(z)


def _lattice_start(pattern, rng):
    """Hex-like row lattice: rows at equal heights, centers staggered between rows."""
    rows = len(pattern)
    pts = []
    for j, n in enumerate(pattern):
        y = (j + 0.5) / rows
        shift = 0.5 * (j % 2) / n
        xs = (np.arange(n) + 0.5) / n + shift
        xs = np.clip(xs, 0.05, 0.95)
        for x in xs:
            pts.append((x, y))
    p = np.array(pts) + rng.normal(0.0, 0.005, (N, 2))
    p = np.clip(p, 0.02, 0.98)
    r0 = 0.9 * min(0.5 / max(pattern), 0.5 / rows)
    z = np.concatenate([p[:, 0], p[:, 1], np.full(N, r0)])
    return z


def pack() -> np.ndarray:
    t0 = time.time()
    carried = load_state()
    candidates = [grid()]
    if carried is not None:
        candidates.append(carried)
    best = max((repair(c) for c in candidates), key=score)
    best_val = score(best)
    seed = SEED + int(round(best_val * 1e9)) % (2 ** 31)
    rng = np.random.default_rng(seed)

    def consider(c):
        nonlocal best, best_val
        c = repair(c)
        if _is_valid(c) and score(c) > best_val:
            best, best_val = c, score(c)

    def polish_into(c):
        try:
            consider(_polish(repair(c)))
        except (ValueError, FloatingPointError, np.linalg.LinAlgError):
            pass

    # Phase 0: exact polish of the carried incumbent.
    polish_into(best)

    # Phase 1: hex-row lattice starts (patterns x 3 jitter seeds).
    for pat in _LATTICE_PATTERNS:
        for _ in range(3):
            if time.time() - t0 > LATTICE_SHARE * TIME_BUDGET:
                break
            hop = repair(_to_circles(_relax(_lattice_start(pat, rng))))
            consider(hop)
            if score(hop) > best_val - 0.03:
                polish_into(hop)

    # Phase 2: SRP-style multistart over random layouts.
    while time.time() - t0 < (LATTICE_SHARE + SRP_SHARE) * TIME_BUDGET:
        hop = repair(_to_circles(_srp_start(rng)))
        consider(hop)
        if score(hop) > best_val - 0.03:
            polish_into(hop)

    # Phase 3: Metropolis basin-hopping chain from the incumbent, with
    # largest-hole relocation, jitter and radius shrink moves.
    cur, cur_val = best.copy(), best_val
    while time.time() - t0 < HOP_STOP * TIME_BUDGET:
        c = cur.copy()
        mode = int(rng.integers(3))
        if mode == 0:  # move a small circle into the largest empty hole
            small = np.argsort(c[:, 2])[:4]
            idx = int(rng.choice(small))
            c[idx, 0], c[idx, 1] = _largest_hole(c, idx, rng)
            c[idx, 2] = 0.02
        elif mode == 1:  # global jitter
            c[:, :2] += rng.normal(0.0, 0.02, (N, 2))
        else:  # shrink-and-jitter the radii
            c[:, 2] *= 0.8
            c[:, :2] += rng.normal(0.0, 0.01, (N, 2))
        c[:, :2] = np.clip(c[:, :2], 0.0, 1.0)
        z = np.concatenate([c[:, 0], c[:, 1], c[:, 2]])
        hop = repair(_to_circles(_relax(z, K_SCHEDULE[1:])))
        if score(hop) > cur_val - 0.02:
            try:
                hop = repair(_polish(hop))
            except (ValueError, FloatingPointError, np.linalg.LinAlgError):
                pass
        consider(hop)
        hv = score(hop)
        frac = (time.time() - t0) / TIME_BUDGET
        T = T0 * (1.0 - frac) + 1e-5
        if hv > cur_val or rng.random() < math.exp(min(0.0, (hv - cur_val) / T)):
            cur, cur_val = hop, hv

    save_state(best)
    return best
