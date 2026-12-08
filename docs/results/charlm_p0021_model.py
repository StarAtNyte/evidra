"""Character-level language model. This is the file you edit.

Contract (see README.md):
    train(text, budget_s, seed) -> model
    predict(model, text) -> np.ndarray of shape (len(text), 256)

Model: a learned logit-linear mixture (product of experts) over the 128 ASCII
symbols (codes 128..255 never occur and only receive the uniform floor).
Each position contributes J feature rows over the alphabet:
    0..ORDER   log-probabilities of an interpolated *modified* Kneser-Ney
               recursion (three discounts per order) at orders 0..ORDER, stored
               sparsely (7-bit packed keys, sorted arrays). For orders >= HI the
               weight of the context's own estimate is shrunk by count
               confidence tot/(tot+CONF), so sparse long contexts are blended
               softly instead of being trusted by discount alone;
    ORDER+1    match model: the symbol that followed the last occurrence of the
               current 4-character context, weighted by match length;
    ORDER+2..  within-file adaptive caches of orders CACHE_ORDERS. The cache of
               order m uses the global KN estimate of the same order as its prior
               (a Dirichlet update of the global model by in-file counts r):
                   q_m(c) = (r_c + A_m * p_KN_m(c)) / (sum_c r_c + A_m)
               where p_KN_m is the KN distribution over the ASCII columns
               (renormalised) and A_m is a per-order concentration chosen from
               AGRID on held-out text by the unmixed log-loss of q_m.
    ORDER+2..  identifier-prefix cache "w": the same Dirichlet form, with the counts of the
               characters that followed the current identifier prefix earlier in this file
               and the order-WORD_PRIOR KN estimate as prior;
    last       global corpus match: the symbol that followed the last occurrence of the
               current MG-character context in the training text, weighted by its match
               length (extended backwards by agreement); a long-range predictor that the
               order-8 tables and the in-file match cannot provide;
The mixture is p(c) = softmax_c( sum_j W[b, j] * F_j(c) ), where the weight set b
is selected by (match-length bucket) x (highest KN order whose context was seen).
W is fitted by Adam on a held-out slice of the training text, with the n-gram
counts built from the rest of the text, so the weights see realistic estimates.
In predict(), W is adapted within the file: the text is scored in causal chunks of
DYN_CHUNK characters, and after each chunk one RMS-normalised gradient step is taken on
W (pulled back toward the trained W_0), so mixer trust adapts to each file.
"""
import time
import numpy as np

ORDER = 8          # longest Kneser-Ney context, in characters
HI = 5             # orders >= HI get count-confidence shrinkage
CONF = 0.7         # count-confidence constant c in tot/(tot+CONF)
V = 256            # alphabet: character codes 0..255
VA = 128           # ASCII part of the alphabet that is actually modelled
MATCH_MIN = 4      # context length used to find match candidates
CACHE_ORDERS = (1, 2, 3, 5)
WORD_PRIOR = 3    # KN order whose estimate is the prior of the identifier-prefix cache "w"
ALL_CACHE = CACHE_ORDERS + ("w",)   # every within-file cache feature, in feature order
_IDC = frozenset(chr(c) for c in range(VA) if chr(c).isalnum() or chr(c) == "_")
AGRID = (0.5, 2.0, 8.0)   # candidate Dirichlet concentrations for the KN-prior caches
A_DEFAULT = 2.0           # used when there is no held-out text to tune on
NMB = 3            # match buckets: none / short / long
NHB = 3            # highest-seen-order buckets: <=ORDER-2 / ORDER-1 / ORDER
NB = NMB * NHB
MG = 9             # global match: exact context length over the training corpus (7*9 = 63 bits)
MG_EXT = 24        # global match: how far back the match length is extended by agreement
J = (ORDER + 1) + 1 + len(ALL_CACHE) + 1   # features per symbol (last: global corpus match)
HOLD = 40000       # characters of training text held out for fitting W
CHUNK = 2000       # held-out text is featurised in chunks of this size
STRIDE = 3         # use every STRIDE-th held-out position when fitting
EPS = 1e-4         # uniform smoothing of the final distribution
FIT_STEPS = 200
FIT_LR = 0.05
DYN_LR = 0.02      # dynamic evaluation: step size on W after each scored chunk
DYN_DECAY = 0.005  # dynamic evaluation: pull of W back toward the trained W_0 per chunk
DYN_CHUNK = 128    # dynamic evaluation: causal chunk length in predict()
DYN_BETA = 0.9     # RMS-normalisation decay for the dynamic step


def _codes(text: str) -> np.ndarray:
    x = np.frombuffer(text.encode("latin-1", "replace"), dtype=np.uint8).astype(np.int64)
    return np.minimum(x, VA - 1)


def _grams(x: np.ndarray, m: int) -> np.ndarray:
    """Packed m-grams (7 bits per char, oldest most significant); length len(x)-m+1."""
    n = len(x)
    if n < m:
        return np.zeros(0, dtype=np.int64)
    g = x[:n - m + 1].copy()
    for j in range(1, m):
        g = (g << 7) | x[j:n - m + 1 + j]
    return g


def _ctx_keys(x: np.ndarray, k: int) -> np.ndarray:
    n = len(x)
    keys = np.full(n, -1, dtype=np.int64)
    if k == 0:
        keys[:] = 0
        return keys
    if n <= k:
        return keys
    keys[k:] = _grams(x, k)[:n - k]
    return keys


def _discounts(cnt: np.ndarray):
    n1 = float(np.sum(cnt == 1))
    n2 = float(np.sum(cnt == 2))
    n3 = float(np.sum(cnt == 3))
    n4 = float(np.sum(cnt == 4))
    if min(n1, n2, n3, n4) <= 0:
        return 0.5, 1.0, 1.5
    Y = n1 / (n1 + 2 * n2)
    D1 = min(max(1 - 2 * Y * n2 / n1, 0.05), 0.99)
    D2 = min(max(2 - 3 * Y * n3 / n2, 0.05), 1.99)
    D3 = min(max(3 - 4 * Y * n4 / n3, 0.05), 2.99)
    return D1, D2, D3


def _level(grams: np.ndarray, cnt: np.ndarray):
    if len(grams) == 0:
        return {"ctx": np.zeros(0, dtype=np.int64)}
    cnt = cnt.astype(np.float64)
    D1, D2, D3 = _discounts(cnt)
    ctx = grams >> 7
    uctx, start, types = np.unique(ctx, return_index=True, return_counts=True)
    tot = np.add.reduceat(cnt, start)
    d = np.where(cnt == 1, D1, np.where(cnt == 2, D2, D3))
    d = np.minimum(d, cnt)
    gamma = np.add.reduceat(d, start) / tot
    ci = np.repeat(np.arange(len(uctx)), types)
    dv = (cnt - d) / tot[ci]
    return {"ctx": uctx, "start": start.astype(np.int64), "types": types.astype(np.int64),
            "tot": tot, "gamma": gamma, "ch": (grams & (VA - 1)).astype(np.int64), "dv": dv}


def _build(text: str):
    """Sparse modified-KN tables for orders 0..ORDER (continuation counts below ORDER)."""
    x = _codes(text)
    levels = []
    for k in range(ORDER + 1):
        if k == ORDER:
            grams, cnt = np.unique(_grams(x, k + 1), return_counts=True)
        else:
            u = np.unique(_grams(x, k + 2))
            suf = u & ((1 << (7 * (k + 1))) - 1)
            grams, cnt = np.unique(suf, return_counts=True)
        levels.append(_level(grams, cnt))
    return levels


def _kn_logs(levels, x: np.ndarray):
    """Log KN estimate (ASCII columns) at each order, plus highest seen order per position."""
    n = len(x)
    p = np.full((n, V), 1.0 / V)
    hi = np.full(n, -1, dtype=np.int64)
    out = []
    for k, lv in enumerate(levels):
        uctx = lv["ctx"]
        if len(uctx) > 0:
            keys = _ctx_keys(x, k)
            idx = np.minimum(np.searchsorted(uctx, keys), len(uctx) - 1)
            pos = np.nonzero((keys >= 0) & (uctx[idx] == keys))[0]
            if len(pos):
                r = idx[pos]
                g = lv["gamma"][r]
                if k >= HI and CONF > 0:
                    s = lv["tot"][r] / (lv["tot"][r] + CONF)
                else:
                    s = np.ones(len(pos))
                g = 1.0 - (1.0 - g) * s
                p[pos] *= g[:, None]
                lens = lv["types"][r]
                offs = np.cumsum(lens) - lens
                e = (np.arange(int(lens.sum()), dtype=np.int64) - np.repeat(offs, lens)
                     + np.repeat(lv["start"][r], lens))
                rows = np.repeat(pos, lens)
                p[rows, lv["ch"][e]] += lv["dv"][e] * np.repeat(s, lens)
                hi[pos] = k
        out.append(np.log(np.maximum(p[:, :VA], 1e-12)).astype(np.float32))
    return out, hi


def _within(x: np.ndarray):
    """Causal within-file features: match symbol/length and raw cache counts of ALL_CACHE.

    The "w" cache counts the characters that followed each identifier prefix seen so far
    in this file; the prefix is the run of identifier characters ending at i-1.
    """
    xs = x.tolist()
    n = len(xs)
    ck = {m: _ctx_keys(x, m).tolist() for m in CACHE_ORDERS}
    msym = np.zeros(n, dtype=np.int64)
    mlen = np.zeros(n, dtype=np.int64)
    R = {m: np.zeros((n, VA), dtype=np.float32) for m in ALL_CACHE}
    tabs = {m: {} for m in CACHE_ORDERS}
    wtab = {}
    word = ""        # identifier prefix ending at i-1 ("" if text[i-1] is not an identifier char)
    table = {}
    ptr = 0
    L = 0
    for i in range(n):
        for m in CACHE_ORDERS:
            if i >= m:
                row = tabs[m].get(ck[m][i])
                if row is not None:
                    R[m][i] = row
        if word:
            row = wtab.get(word)
            if row is not None:
                R["w"][i] = row
        if L > 0:
            msym[i] = xs[ptr]
            mlen[i] = L
        c = xs[i]
        for m in CACHE_ORDERS:
            if i >= m:
                key = ck[m][i]
                row = tabs[m].get(key)
                if row is None:
                    row = np.zeros(VA, dtype=np.float32)
                    tabs[m][key] = row
                row[c] += 1.0
        if word:
            row = wtab.get(word)
            if row is None:
                row = np.zeros(VA, dtype=np.float32)
                wtab[word] = row
            row[c] += 1.0
        if chr(c) in _IDC:
            word = word + chr(c)
        else:
            word = ""
        if L > 0 and xs[ptr] == c:
            L += 1
            ptr += 1
        else:
            L = 0
        if i + 1 >= MATCH_MIN:
            key = tuple(xs[i + 1 - MATCH_MIN:i + 1])
            if L == 0:
                j = table.get(key)
                if j is not None:
                    ptr = j
                    L = MATCH_MIN
            table[key] = i + 1
    return msym, mlen, R


def _gindex(xc: np.ndarray):
    """Sorted index of the MG-grams of the training codes, each keyed to its following symbol."""
    g = _grams(xc, MG)[:-1]              # grams whose next symbol exists in the corpus
    if len(g) == 0:
        return {"xc": xc, "keys": np.zeros(0, dtype=np.int64), "pos": np.zeros(0, dtype=np.int64)}
    order = np.argsort(g, kind="stable")  # equal keys stay in position order
    return {"xc": xc, "keys": g[order], "pos": order.astype(np.int64)}


def _global_match(gi, x: np.ndarray) -> np.ndarray:
    """Feature rows (n, VA): the symbol after the LAST training-corpus occurrence of the MG
    characters before each position, weighted by match length (MG plus backward agreement)."""
    n = len(x)
    out = np.zeros((n, VA), dtype=np.float32)
    keys = gi["keys"]
    if n <= MG or len(keys) == 0:
        return out
    q = _grams(x, MG)[:n - MG]           # q[b] = x[b:b+MG] is the context of position b+MG
    qs = np.searchsorted(keys, q, side="right") - 1
    qc = np.maximum(qs, 0)
    ok = (qs >= 0) & (keys[qc] == q)
    idx = np.nonzero(ok)[0]              # b values with a corpus match
    if len(idx) == 0:
        return out
    xc = gi["xc"]
    p = gi["pos"][qc[idx]]               # start of the matched gram in the corpus
    sym = xc[p + MG]
    L = np.full(len(idx), MG, dtype=np.int64)
    alive = np.ones(len(idx), dtype=bool)
    for k in range(1, MG_EXT + 1):
        bk = idx - k
        pk = p - k
        valid = (bk >= 0) & (pk >= 0)
        eq = np.zeros(len(idx), dtype=bool)
        eq[valid] = x[bk[valid]] == xc[pk[valid]]
        alive &= eq
        L += alive
        if not alive.any():
            break
    out[idx + MG, sym] = np.minimum(L, MG + MG_EXT) / 8.0
    return out


def _prior(m):
    """Order of the KN estimate that is the Dirichlet prior of cache m."""
    return WORD_PRIOR if m == "w" else m


def _raw(levels, gi, x: np.ndarray):
    """Per-position ingredients: KN logs, highest seen order, match info, raw cache counts,
    and the global corpus-match feature rows."""
    kn, hi = _kn_logs(levels, x)
    msym, mlen, R = _within(x)
    gm = _global_match(gi, x)
    return kn, hi, msym, mlen, R, gm


def _kn_p(kn_m: np.ndarray) -> np.ndarray:
    """KN order-m estimate as a distribution over the ASCII columns (renormalised)."""
    pk = np.exp(kn_m.astype(np.float64))
    return pk / pk.sum(axis=1, keepdims=True)


def _cache_p(pk: np.ndarray, r: np.ndarray, A: float) -> np.ndarray:
    """Dirichlet cache estimate q(c) = (r_c + A * pk(c)) / (sum_c r_c + A); rows sum to one."""
    tot = r.astype(np.float64).sum(axis=1, keepdims=True)
    return (r + A * pk) / (tot + A)


def _log_q(q: np.ndarray) -> np.ndarray:
    return np.log(np.maximum(q, 1e-12)).astype(np.float32)


def _cache_prior(m, kn, Qd):
    """Prior distribution of cache m: the KN order-prior of that cache."""
    return _kn_p(kn[_prior(m)])


def _assemble(kn, hi, msym, mlen, R, A, gm):
    """List of J feature arrays (n, VA) float32 and weight-set index b[n]."""
    n = len(hi)
    feats = list(kn)                                     # ORDER+1 KN feature rows
    fm = np.zeros((n, VA), dtype=np.float32)
    has = np.nonzero(mlen > 0)[0]
    fm[has, msym[has]] = np.minimum(mlen[has], 32) / 8.0
    feats.append(fm)
    Qd = {}
    for m in ALL_CACHE:
        Qd[m] = _cache_p(_cache_prior(m, kn, Qd), R[m], A[m])
        feats.append(_log_q(Qd[m]))
    feats.append(gm)                                     # global corpus match (last feature)
    mb = np.where(mlen == 0, 0, np.where(mlen < 8, 1, 2))
    hb = np.clip(hi - (ORDER - 2), 0, NHB - 1)
    return feats, mb * NHB + hb


def _features(levels, gi, x: np.ndarray, A):
    kn, hi, msym, mlen, R, gm = _raw(levels, gi, x)
    return _assemble(kn, hi, msym, mlen, R, A, gm)


def _softmax_rows(z: np.ndarray) -> np.ndarray:
    z = z - z.max(axis=1, keepdims=True)
    p = np.exp(z)
    return p / p.sum(axis=1, keepdims=True)


def _init_w():
    W = np.zeros((NB, J))
    W[:, ORDER] = 1.0
    return W


def _fit(F: np.ndarray, b: np.ndarray, y: np.ndarray, deadline: float) -> np.ndarray:
    """Adam on the mean log-loss of the mixture. F has shape (J, N, VA)."""
    N = len(y)
    W = _init_w()
    m = np.zeros_like(W)
    s = np.zeros_like(W)
    ar = np.arange(N)
    Fy = F[:, ar, y].astype(np.float64)                 # (J, N)
    cnt = np.maximum(np.bincount(b, minlength=NB), 1)[:, None].astype(np.float64)
    for t in range(1, FIT_STEPS + 1):
        if time.time() > deadline:
            break
        Wb = W[b].astype(np.float32)                      # (N, J)
        z = np.einsum("nj,jnv->nv", Wb, F)
        p = _softmax_rows(z)
        E = np.einsum("nv,jnv->jn", p, F).astype(np.float64)
        G = (E - Fy).T                                     # (N, J)
        grad = np.zeros((NB, J))
        np.add.at(grad, b, G)
        grad /= cnt
        m = 0.9 * m + 0.1 * grad
        s = 0.999 * s + 0.001 * grad * grad
        mh = m / (1 - 0.9 ** t)
        sh = s / (1 - 0.999 ** t)
        W -= FIT_LR * mh / (np.sqrt(sh) + 1e-8)
    return W


def train(text: str, budget_s: float, seed: int):
    t0 = time.time()
    hold = min(HOLD, len(text) // 4)
    A = {m: A_DEFAULT for m in ALL_CACHE}
    W = _init_w()
    if hold > 0:
        fit_levels = _build(text[:-hold])
        fit_gi = _gindex(_codes(text[:-hold]))   # corpus match sees only the non-held-out text
        tb = time.time() - t0
        held = text[-hold:]
        kn_p = [[] for _ in range(ORDER + 1)]
        R_p = {m: [] for m in ALL_CACHE}
        hi_p, ms_p, ml_p, y_p, gm_p = [], [], [], [], []
        for s0 in range(0, len(held), CHUNK):
            x = _codes(held[s0:s0 + CHUNK])
            kn, hi, msym, mlen, R, gm = _raw(fit_levels, fit_gi, x)
            for k in range(ORDER + 1):
                kn_p[k].append(kn[k][::STRIDE])
            for m in ALL_CACHE:
                R_p[m].append(R[m][::STRIDE])
            hi_p.append(hi[::STRIDE])
            ms_p.append(msym[::STRIDE])
            ml_p.append(mlen[::STRIDE])
            y_p.append(x[::STRIDE])
            gm_p.append(gm[::STRIDE])
        del fit_levels, fit_gi
        kn = [np.concatenate(p) for p in kn_p]
        R = {m: np.concatenate(R_p[m]) for m in ALL_CACHE}
        hi = np.concatenate(hi_p)
        msym = np.concatenate(ms_p)
        mlen = np.concatenate(ml_p)
        y = np.concatenate(y_p)
        gm = np.concatenate(gm_p)
        # choose each cache's concentration by the unmixed log-loss of the cache alone
        ar = np.arange(len(y))
        Qd = {}
        for m in ALL_CACHE:
            pk = _cache_prior(m, kn, Qd)
            best = None
            for a in AGRID:
                loss = -float(np.mean(_log_q(_cache_p(pk, R[m], a))[ar, y]))
                if best is None or loss < best[0]:
                    best = (loss, a)
            A[m] = best[1]
            Qd[m] = _cache_p(pk, R[m], A[m])
        feats, b = _assemble(kn, hi, msym, mlen, R, A, gm)
        del kn, R, gm
        F = np.stack(feats)
        del feats
        deadline = t0 + 0.8 * budget_s - 1.5 * tb - 1.0
        W = _fit(F, b, y, deadline)
        del F
    levels = _build(text)
    gidx = _gindex(_codes(text))
    return {"levels": levels, "gidx": gidx, "W": W, "A": A}


def predict(model, text: str) -> np.ndarray:
    """Probabilities of each character of text given the characters before it."""
    n = len(text)
    if n == 0:
        return np.zeros((0, V))
    x = _codes(text)
    feats, b = _features(model["levels"], model["gidx"], x, model["A"])
    F = np.stack(feats)                                  # (J, n, VA)
    W0 = model["W"]
    W = W0.copy()                                        # per-call copy: stateless across calls
    s = np.zeros_like(W)
    z = np.zeros((n, VA), dtype=np.float64)
    for s0 in range(0, n, DYN_CHUNK):
        e = min(n, s0 + DYN_CHUNK)
        bc = b[s0:e]
        Fc = F[:, s0:e, :]
        # score the chunk with the current W (rows use only text[:i])
        z[s0:e] = np.einsum("nj,jnv->nv", W[bc].astype(np.float32), Fc)
        if e >= n or DYN_LR == 0.0 and DYN_DECAY == 0.0:
            continue
        # then one dynamic-evaluation step on W from this chunk's log-loss gradient
        # (the same gradient as _fit, on the chunk's already-computed feature rows)
        p = _softmax_rows(z[s0:e])
        E = np.einsum("nv,jnv->jn", p, Fc.astype(np.float64)).astype(np.float64)
        Fy = Fc[:, np.arange(e - s0), x[s0:e]].astype(np.float64)
        G = (E - Fy).T                                   # (c, J)
        grad = np.zeros_like(W)
        np.add.at(grad, bc, G)
        grad /= np.maximum(np.bincount(bc, minlength=NB), 1)[:, None].astype(np.float64)
        s = DYN_BETA * s + (1.0 - DYN_BETA) * grad * grad
        W = W - DYN_LR * grad / (np.sqrt(s) + 1e-8) - DYN_DECAY * (W - W0)
    p = _softmax_rows(z)
    out = np.full((n, V), EPS / V)
    out[:, :VA] += (1.0 - EPS) * p
    return out
