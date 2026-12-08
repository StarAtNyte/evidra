"""First autocorrelation inequality: the construction Evidra evolves.

construct() returns the heights h (length N, nonnegative) of a step function f on
[-1/4, 1/4] with N equal steps. The score is

    C(h) = 2N * max(h conv h) / (sum h)^2        (lower is better)

which is exactly max(f*f) / (integral f)^2, an upper bound on the constant C1.
It may optimize internally but must finish within about 90 seconds on one CPU core.

State carry-over: if heights.b64 (written by the parent program) exists, construct() may
start from it (it is kept as the fallback); the result is written there for the children.

Method (al-low-rho-champion-port, hypothesis h22): the small-N multistart of the champion
  (p0054) is shortened to 14 s (three batched N=208 Adam batches, four arms, then the top-32
  polish). The best start is repetition-upsampled 208 -> 416 -> 832, gets one short beta=5e5
  Adam stage, then the epigraph augmented Lagrangian runs for about 55 s. Its penalty is the
  low-rho regime (rho 50, capped at 100) for the first 70% of the AL time, then rho 1e3 -> 1e4
  for the final slice (lam, t and the inner Adam state carry across the switch). No stall-triggered
  upsampling. A 3 s polish ends the run. The carried heights are returned only if better.
"""
import base64
import os
import sys
import time

import numpy as np

STATE = "heights.b64"
TIME_BUDGET = 72.0
MS_N = 208
MS_L = 512
MS_SECS = 14.0
MS_STEPS = 6000
MS_BATCH = 32
MS_BETA = (1e2, 1e5)
MS_LR = (2e-3, 2e-4)
MS_POLISH_ITERS = 30
REFINE_TOP = 1
CONT_TOP = 0              # al-low-rho-champion-port: no batched continuation, time goes to AL
CONT_STEPS = 6000
CONT_BETA = (1e4, 1e6)
CONT_LR = (5e-4, 1e-4)
REFINE_STAGES = [(2e4, 5e-4), (1e5, 3e-4), (5e5, 2e-4)]
LOG = True
POLISH_SECS = 3.0
BAND = 0.02               # active set: breakpoints within 2% of the max
ACTIVE_K = 200            # dense dual system size cap (cost ~ K^2 N)
ITERS_REF_N = 8192
AL_SECS = 55.0            # one epigraph AL run (the rest of the budget minus polish)
AL_LOW_FRAC = 0.7         # first 70% of the AL time: low-penalty regime
AL_LOW_RHO0 = 50.0        # low regime: rho starts at 50, capped at 100
AL_LOW_RHO_MAX = 100.0
AL_HI_RHO0 = 1e3          # final slice: rho 1e3 -> 1e4
AL_HI_RHO_MAX = 1e4
AL_INNER = 150            # Adam iterations per multiplier update
AL_LR = 1e-5              # inner Adam step on x (h = x^2, h scaled to sum N)
AL_LR_T = 1e-5            # inner Adam step on the epigraph level t
AL_LAM_BETA = 1e3         # initial multipliers: softmax(AL_LAM_BETA*(u - max u))
POLISH_TAIL = 3.0         # the final polish reserves this many seconds
VIOL_TOL = 1e-9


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


def _fft_len(n: int) -> int:
    return 1 << int(np.ceil(np.log2(2 * n)))


def _conv(h, L):
    H = np.fft.rfft(h, L)
    return np.fft.irfft(H * H, L)[: 2 * len(h) - 1]


def _adam(h0, deadline, stages, iters):
    """LSE smooth-max Adam on h = x^2. Returns (best_h, best_score)."""
    h = np.asarray(h0, dtype=float)
    h = h / h.sum()
    N = len(h)
    if N > ITERS_REF_N:
        iters = max(500, int(iters * ITERS_REF_N / N))
    L = _fft_len(N)
    x = np.sqrt(h * N)
    best_h, best = h.copy(), score(h)
    m1 = np.zeros(N)
    m2 = np.zeros(N)
    t = 0
    for beta, lr in stages:
        for _ in range(iters):
            if time.time() > deadline:
                return best_h, best
            g = x * x
            S = g.sum()
            G = np.fft.rfft(g, L)
            c = np.fft.irfft(G * G, L)[: 2 * N - 1]
            u = N * c / (S * S)
            mx = u.max()
            sc = 2.0 * mx
            if sc < best:
                best, best_h = sc, g / S
            e = np.exp(beta * (u - mx))
            p = e / e.sum()
            r = np.fft.irfft(np.conj(G) * np.fft.rfft(p, L), L)[:N]
            grad = ((2.0 * N / (S * S)) * r - (2.0 / S) * (p @ u)) * 2.0 * x
            t += 1
            m1 = 0.9 * m1 + 0.1 * grad
            m2 = 0.999 * m2 + 0.001 * grad * grad
            x -= lr * (m1 / (1 - 0.9 ** t)) / (np.sqrt(m2 / (1 - 0.999 ** t)) + 1e-12)
    return best_h, best


def _al(h0, deadline, secs):
    """Epigraph augmented Lagrangian (PHR form) on (h, t): min t s.t. u_k(h) <= t, h >= 0.

    u_k = N*(h*h)_k/S^2 is scale-invariant, so the score is 2*max(u). The inner solve is Adam
    on x with h = x^2 (no scipy). Multipliers lam are updated after each inner solve, and rho
    doubles only when the max violation fails to halve. Returns the best exact iterate.
    """
    h = np.asarray(h0, dtype=float)
    N = len(h)
    h = h * (N / h.sum())
    L = _fft_len(N)
    M = 2 * N - 1
    t_start = time.time()
    stop = min(deadline, t_start + secs)
    t_switch = t_start + AL_LOW_FRAC * (stop - t_start)
    switched = False

    def evalu(hh):
        S = hh.sum()
        G = np.fft.rfft(hh, L)
        c = np.fft.irfft(G * G, L)[:M]
        return G, S, N * c / (S * S)

    G, S, u = evalu(h)
    best_h, best = h.copy(), 2.0 * u.max()
    t = float(u.max())
    e = np.exp(AL_LAM_BETA * (u - u.max()))
    lam = e / e.sum()
    rho, rho_max = AL_LOW_RHO0, AL_LOW_RHO_MAX
    prev_viol = np.inf
    x = np.sqrt(h)
    m1x = np.zeros(N)
    m2x = np.zeros(N)
    m1t = 0.0
    m2t = 0.0
    tk = 0
    while time.time() < stop:
        if not switched and time.time() >= t_switch:
            # final slice: keep lam, t and the inner Adam state, raise the penalty regime
            switched = True
            rho, rho_max = AL_HI_RHO0, AL_HI_RHO_MAX
            prev_viol = np.inf
        for _ in range(AL_INNER):
            if time.time() > stop:
                break
            hh = x * x
            G, S, u = evalu(hh)
            sc = 2.0 * u.max()
            if sc < best:
                best, best_h = sc, hh / S * N
            s = np.maximum(lam + rho * (u - t), 0.0)
            gt = 1.0 - s.sum()
            r = np.fft.irfft(np.conj(G) * np.fft.rfft(s, L), L)[:N]
            gx = ((2.0 * N / (S * S)) * r - (2.0 / S) * (s @ u)) * 2.0 * x
            tk += 1
            m1x = 0.9 * m1x + 0.1 * gx
            m2x = 0.999 * m2x + 0.001 * gx * gx
            x -= AL_LR * (m1x / (1 - 0.9 ** tk)) / (np.sqrt(m2x / (1 - 0.999 ** tk)) + 1e-12)
            m1t = 0.9 * m1t + 0.1 * gt
            m2t = 0.999 * m2t + 0.001 * gt * gt
            t -= AL_LR_T * (m1t / (1 - 0.9 ** tk)) / (np.sqrt(m2t / (1 - 0.999 ** tk)) + 1e-12)
        hh = x * x
        G, S, u = evalu(hh)
        sc = 2.0 * u.max()
        if sc < best:
            best, best_h = sc, hh / S * N
        viol = float((u - t).max())
        lam = np.maximum(lam + rho * (u - t), 0.0)
        if viol > VIOL_TOL and viol > 0.5 * prev_viol:
            rho = min(2.0 * rho, rho_max)
        prev_viol = viol
    return best_h, best


def _polish(h, deadline, max_iters=10**9):
    """Active-set min-norm push-down in the breakpoint (dual) space, exact acceptance.

    Rows k in A (top-K breakpoints with c_k >= (1-BAND)*max) get J_k dh = T - c_k with
    target T = (1-gamma)*max, plus sum(dh) = 0. The min-norm step in the metric W = diag(h + eps)
    is dh = W J^T y with (J W J^T) y = b, a (K+1) system. Steps are accepted only on an exact
    score decrease; gamma adapts.
    """
    h = h / h.sum()
    N = len(h)
    L = _fft_len(N)
    ar = np.arange(N)
    cur = 2 * N * _conv(h, L).max()
    gamma, lam = 1e-5, 1e-6
    it = 0
    while time.time() < deadline and it < max_iters:
        it += 1
        c = _conv(h, L)
        cmax = c.max()
        T = (1.0 - gamma) * cmax
        idx = np.nonzero(c >= (1.0 - BAND) * cmax)[0]
        if len(idx) > ACTIVE_K:
            idx = idx[np.argsort(c[idx])[-ACTIVE_K:]]
        ks = idx[:, None] - ar[None, :]
        valid = (ks >= 0) & (ks < N)
        J = np.where(valid, 2.0 * h[np.clip(ks, 0, N - 1)], 0.0)
        d = h + 1e-3 / N
        Ja = np.vstack([J, np.ones((1, N))])
        ra = np.concatenate([T - c[idx], [0.0]])
        Jd = Ja * d[None, :]
        M = Jd @ Ja.T
        M[np.diag_indices_from(M)] += lam * np.trace(M) / len(M)
        try:
            y = np.linalg.solve(M, ra)
        except np.linalg.LinAlgError:
            lam *= 10.0
            continue
        cand = np.maximum(h + Jd.T @ y, 0.0)
        if not np.all(np.isfinite(cand)) or cand.sum() <= 0:
            gamma *= 0.5
            continue
        cand /= cand.sum()
        s = 2 * N * _conv(cand, L).max()
        if s < cur:
            h, cur = cand, s
            gamma = min(gamma * 1.3, 1e-3)
        else:
            gamma *= 0.5
        if gamma < 1e-12:
            break
    return h, cur



def _log(msg):
    if LOG:
        print(msg, file=sys.stderr, flush=True)


def _batch_adam(H0, deadline, steps=None, beta=None, lr=None):
    """Batched LSE-Adam on x (h = x^2) for B starts at once. Rows of H0 are the starts.

    beta and lr are annealed geometrically over MS_STEPS steps. Returns the best exact
    iterate (rows normalised to sum 1) and its score for every row.
    """
    H0 = np.asarray(H0, dtype=float)
    B, N = H0.shape
    L = MS_L
    M = 2 * N - 1
    X = np.sqrt(H0 * (N / H0.sum(axis=1, keepdims=True)))
    best = np.full(B, np.inf)
    best_h = H0 / H0.sum(axis=1, keepdims=True)
    m1 = np.zeros_like(X)
    m2 = np.zeros_like(X)
    steps = steps or MS_STEPS
    beta = beta or MS_BETA
    lr = lr or MS_LR
    betas = np.geomspace(beta[0], beta[1], steps)
    lrs = np.geomspace(lr[0], lr[1], steps)
    for t in range(1, steps + 1):
        if time.time() > deadline:
            break
        g = X * X
        S = g.sum(axis=1, keepdims=True)
        G = np.fft.rfft(g, L, axis=1)
        c = np.fft.irfft(G * G, L, axis=1)[:, :M]
        u = N * c / (S * S)
        mx = u.max(axis=1, keepdims=True)
        sc = 2.0 * mx[:, 0]
        imp = sc < best
        if imp.any():
            best[imp] = sc[imp]
            best_h[imp] = g[imp] / S[imp]
        e = np.exp(betas[t - 1] * (u - mx))
        p = e / e.sum(axis=1, keepdims=True)
        r = np.fft.irfft(np.conj(G) * np.fft.rfft(p, L, axis=1), L, axis=1)[:, :N]
        pu = (p * u).sum(axis=1, keepdims=True)
        grad = ((2.0 * N / (S * S)) * r - (2.0 / S) * pu) * 2.0 * X
        m1 = 0.9 * m1 + 0.1 * grad
        m2 = 0.999 * m2 + 0.001 * grad * grad
        X -= lrs[t - 1] * (m1 / (1 - 0.9 ** t)) / (np.sqrt(m2 / (1 - 0.999 ** t)) + 1e-12)
    # final iterate
    g = X * X
    S = g.sum(axis=1, keepdims=True)
    for b in range(B):
        s = score(g[b])
        if s < best[b]:
            best[b], best_h[b] = s, g[b] / S[b]
    return best_h, best


def _arcsine(N):
    x = (np.arange(N) + 0.5) / N - 0.5          # in (-1/2, 1/2), support rescaled
    a = 1.0 / np.sqrt(np.maximum(1.0 - (2.0 * x) ** 2, 1e-12))
    return np.minimum(a, 20.0 * np.median(a))


def _block_average(h, N):
    """Average h onto N cells (piecewise-constant resampling, mass preserving)."""
    n = len(h)
    edges = np.linspace(0.0, n, N + 1)
    cs = np.concatenate([[0.0], np.cumsum(h)])
    def F(z):
        i = np.minimum(np.floor(z).astype(int), n - 1)
        return cs[i] + (z - i) * h[i]
    return np.maximum(np.diff(F(edges)), 0.0)


def _make_starts(arm, B, rng, carried):
    N = MS_N
    if arm == "R":
        base = np.ones(N)
        return base * np.exp(0.5 * rng.standard_normal((B, N)))
    if arm == "A":
        base = _arcsine(N)
        return base * np.exp(0.5 * rng.standard_normal((B, N)))
    if arm == "C":
        if carried is not None:
            base = _block_average(carried, N) + 1e-3 * carried.mean()
            return base * np.exp(0.1 * rng.standard_normal((B, N)))
        return np.ones(N) * np.exp(1.0 * rng.standard_normal((B, N)))
    return rng.uniform(1e-3, 1.0, (B, N))


def _hist(name, vals):
    v = np.sort(np.asarray(vals))
    if v.size == 0:
        return
    q = np.quantile(v, [0.0, 0.1, 0.5, 0.9, 1.0])
    bins = [1.505, 1.510, 1.5130, 1.5145, 1.517, 1.52, 1.53, 1.55, np.inf]
    cnt = np.histogram(v, bins=[0.0] + bins)[0]
    _log(f"[ms] arm {name}: n={v.size} min={q[0]:.6f} p10={q[1]:.6f} med={q[2]:.6f} "
         f"p90={q[3]:.6f} max={q[4]:.6f} span={q[4]-q[0]:.4g} hist(<=edges {bins}) {cnt.tolist()}")


def construct() -> np.ndarray:
    t0 = time.time()
    deadline = t0 + TIME_BUDGET
    carried = load_state()
    base = score(carried) if carried is not None else np.inf
    rng = np.random.default_rng(20261208)

    # Phase 1: small-N multistart, arms cycled batch by batch
    ms_deadline = t0 + MS_SECS
    arms = ["R", "A", "C", "U"]
    results = {a: [] for a in arms}
    pool = []                                     # (score, h, arm)
    bi = 0
    while time.time() < ms_deadline - 0.3:
        arm = arms[bi % len(arms)]
        bi += 1
        H0 = _make_starts(arm, MS_BATCH, rng, carried)
        Hb, sb = _batch_adam(H0, ms_deadline)
        for b in range(len(sb)):
            hp, sp = _polish(Hb[b], ms_deadline + 2.0, MS_POLISH_ITERS)
            if sb[b] < sp:
                hp, sp = Hb[b], sb[b]
            results[arm].append(sp)
            pool.append((sp, hp, arm))
    total = sum(len(v) for v in results.values())
    _log(f"[ms] {total} starts at N={MS_N} in {time.time() - t0:.1f}s "
         f"(carried {'yes' if carried is not None else 'no'}, carried score {base:.6f})")
    for a in arms:
        _hist(a, results[a])
    pool.sort(key=lambda z: z[0])
    if pool:
        _log(f"[ms] best N={MS_N}: {pool[0][0]:.7f} (arm {pool[0][2]}); top arms "
             f"{[p[2] for p in pool[:10]]}")

    # Phase 1b: continue the top CONT_TOP N=208 optima together (batched, higher beta)
    top = pool[:CONT_TOP]
    if top:
        Hc = np.array([p[1] for p in top])
        Hb, sb = _batch_adam(Hc, t0 + MS_SECS + 8.0, CONT_STEPS, CONT_BETA, CONT_LR)
        cont = []
        for b, (s0, h0, arm) in enumerate(top):
            hp, sp = _polish(Hb[b], time.time() + 0.3, 200)
            if sb[b] < sp:
                hp, sp = Hb[b], sb[b]
            if s0 < sp:
                hp, sp = h0, s0
            cont.append((sp, hp, arm))
        cont.sort(key=lambda z: z[0])
        _log(f"[cont] N={MS_N} top {len(cont)} after continuation: "
             f"{[(round(c[0], 6), c[2]) for c in cont[:6]]}")
        pool = cont + pool[CONT_TOP:]
        pool.sort(key=lambda z: z[0])

    # Phase 2: upsample the top few to 416 and 832, refine to the deadline
    best_h, best = (carried / carried.sum(), base) if carried is not None else (None, np.inf)
    # al-low-rho-champion-port: one candidate, repetition upsample 208 -> 416 -> 832 (no stall
    # upsampling), one short beta=5e5 Adam stage, the epigraph AL on the low-rho schedule, then
    # the 3 s polish at the end.
    tops = pool[:REFINE_TOP]
    for s0, h0, arm in tops:
        h, s = h0, s0
        for _ in range(2):
            h = np.repeat(h, 2) / 2.0
        s = score(h)
        ha, sa = _adam(h, time.time() + 2.0, [(5e5, 2e-4)], 300)
        if sa < s:
            h, s = ha, sa
        al_deadline = deadline - POLISH_TAIL - 0.5
        ha, sa = _al(h, al_deadline, AL_SECS)
        if sa < s:
            h, s = ha, sa
        hp, sp = _polish(h, min(deadline - 0.2, time.time() + POLISH_TAIL))
        if sp < s:
            h, s = hp, sp
        _log(f"[refine] arm {arm}: {s0:.6f} @208 -> {s:.6f} @{len(h)}")
        if s < best:
            best_h, best = h, s
    if best_h is None:                           # nothing ran (should not happen)
        best_h = np.ones(MS_N)
    result = np.asarray(best_h, dtype=float)
    result = result / result.sum() * len(result)
    if carried is not None and score(result) >= base:
        result = carried
    _log(f"[final] N={len(result)} score {score(result):.7f} in {time.time() - t0:.1f}s")
    save_state(result)
    return result
