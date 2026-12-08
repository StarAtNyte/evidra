"""Character-level language model. This is the file you edit.

Contract (see README.md):
    train(text, budget_s, seed) -> model
    predict(model, text) -> np.ndarray of shape (len(text), 256)
        Row i is the probability distribution over the next character code
        ord(text[i]) given only text[:i]. Rows must be non-negative and sum to 1.

Baseline: an interpolated Kneser-Ney character n-gram with contexts of up to
ORDER previous characters (a 4-gram model). Training is counting, so it uses
about a second of the 20 s budget.

Interpolated Kneser-Ney, for a context h of length k and its suffix h' of
length k-1:

    P_k(c | h) = max(N(h, c) - D_k, 0) / N(h)  +  D_k * T(h) / N(h) * P_{k-1}(c | h')

    N(h, c)  count of c after h (for the highest order), or the number of
             distinct characters seen before the n-gram "h c" (the
             continuation count, for lower orders);
    N(h)     sum over c of N(h, c);
    T(h)     number of distinct c with N(h, c) > 0;
    D_k      absolute discount, estimated as n1 / (n1 + 2 n2) from the
             counts-of-counts of order k.

If h was never seen, P_k = P_{k-1}. The recursion bottoms out in the uniform
distribution over 256 codes, so every character gets non-zero probability.
"""
import numpy as np

ORDER = 3      # longest context, in characters
V = 256        # alphabet: character codes 0..255


def _codes(text: str) -> np.ndarray:
    return np.frombuffer(text.encode("latin-1", "replace"), dtype=np.uint8).astype(np.int64)


def _context_keys(x: np.ndarray, k: int) -> np.ndarray:
    """Key of the k characters before each position (positions < k get -1)."""
    keys = np.full(len(x), -1, dtype=np.int64)
    if k == 0:
        keys[:] = 0
        return keys
    if len(x) <= k:
        return keys
    key = np.zeros(len(x) - k, dtype=np.int64)
    for j in range(k):  # x[i-k] .. x[i-1], oldest character most significant
        key = key * V + x[j:len(x) - k + j]
    keys[k:] = key
    return keys


def _table(ctx: np.ndarray, nxt: np.ndarray):
    """Dense count table over the distinct contexts: (sorted context keys, counts[n_ctx, V])."""
    uniq, row = np.unique(ctx, return_inverse=True)
    flat = np.bincount(row.ravel() * V + nxt, minlength=len(uniq) * V)
    return uniq, flat.reshape(len(uniq), V).astype(np.float32)


def _discount(counts: np.ndarray) -> float:
    n1 = float(np.sum(counts == 1))
    n2 = float(np.sum(counts == 2))
    return n1 / (n1 + 2 * n2) if n1 + n2 > 0 else 0.75


def train(text: str, budget_s: float, seed: int):
    """Count n-grams. budget_s and seed are unused: counting is deterministic and fast."""
    x = _codes(text)
    levels = []
    for k in range(ORDER + 1):
        keys = _context_keys(x, k)
        valid = keys >= 0
        ctx, nxt = keys[valid], x[valid]
        if k < ORDER:
            # Continuation counts: N(h, c) = number of distinct characters a that
            # precede "h c". Collect the distinct (k+1)-gram "a h c" first.
            prev = np.full(len(x), -1, dtype=np.int64)
            prev[k + 1:] = x[:len(x) - k - 1]
            ok = valid & (prev >= 0)
            # Pack "a h c" into one integer (at most ORDER + 1 = 4 bytes) and dedupe.
            gram = np.unique((prev[ok] * V ** (k + 1)) + keys[ok] * V + x[ok])
            ctx, nxt = (gram // V) % V ** k, gram % V
        uniq, counts = _table(ctx, nxt)
        total = counts.sum(axis=1)
        types = (counts > 0).sum(axis=1).astype(np.float32)
        levels.append({"keys": uniq, "counts": counts, "total": total, "types": types,
                       "d": _discount(counts)})
    return {"levels": levels}


def predict(model, text: str) -> np.ndarray:
    """Probabilities of each character of text given the characters before it."""
    x = _codes(text)
    n = len(x)
    p = np.full((n, V), 1.0 / V)                 # order -1: uniform
    for k, lv in enumerate(model["levels"]):
        keys = _context_keys(x, k)
        idx = np.searchsorted(lv["keys"], keys)
        idx = np.minimum(idx, len(lv["keys"]) - 1)
        seen = (keys >= 0) & (lv["keys"][idx] == keys)
        if not seen.any():
            continue
        r = idx[seen]
        c = lv["counts"][r].astype(np.float64)
        tot = lv["total"][r].astype(np.float64)[:, None]
        typ = lv["types"][r].astype(np.float64)[:, None]
        d = lv["d"]
        p[seen] = (np.maximum(c - d, 0.0) + d * typ * p[seen]) / tot
    return p
