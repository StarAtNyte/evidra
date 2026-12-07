"""Evaluator for character-level language modelling. Do not show this file to the agent.

Corpus: the Python standard library's own top-level .py files, chosen
deterministically by sorted name, made ASCII (other characters become '?').
  - validation: 12 files (units), the first UNIT_CHARS characters of each;
  - holdout:    12 other files (--split holdout);
  - train:      the remaining files, in sorted order, up to about TRAIN_CHARS.
No file is in more than one split.

The evaluator never trusts the program's own loss. It calls
model.predict(model, text) -> (len(text), 256) probabilities, checks every row
is a proper distribution, checks causality (row i must not depend on text[i:])
and statelessness (re-scoring a unit gives the same result), and computes the
bits per character itself.

Budgets: train() gets BUDGET_S seconds (env CHARLM_BUDGET_S overrides, for
tests); more than 1.5x is invalid. All predict() calls together get
SCORE_BUDGET_S seconds.

Score: mean bits per character over the units. Lower is better.
`python3 evaluate.py --references` prints gzip / xz numbers on the same units.
"""
import argparse
import ast
import json
import math
import os
import signal
import sys
import sysconfig
import time

import numpy as np

BUDGET_S = float(os.environ.get("CHARLM_BUDGET_S", "20"))
SCORE_BUDGET_S = 25.0
UNIT_CHARS = 6000
TRAIN_CHARS = 1_500_000
N_UNITS = 12
UNIT_MIN, UNIT_MAX = 10_000, 40_000   # unit files are mid-sized source files (bytes)
SEED = 0
V = 256

ALLOWED_IMPORTS = {
    "numpy", "math", "collections", "itertools", "functools", "heapq", "bisect", "array",
    "random", "time", "typing", "dataclasses", "struct", "operator", "copy", "statistics",
    "string", "re", "__future__", "enum", "abc", "numbers", "fractions", "decimal",
}
BANNED_NAMES = {
    "open", "exec", "eval", "compile", "__import__", "globals", "locals", "vars", "getattr",
    "setattr", "delattr", "breakpoint", "input", "memoryview", "__builtins__", "help",
}
BANNED_ATTRS = {
    "load", "save", "savez", "savez_compressed", "fromfile", "tofile", "loadtxt", "savetxt",
    "genfromtxt", "memmap", "DataSource", "fromregex", "lib", "ctypeslib", "ctypes", "f2py",
    "testing", "distutils", "show_config", "modules",
}


class Overrun(Exception):
    pass


def fail(msg: str) -> None:
    raise SystemExit(f"invalid: {msg}")


# ---------------------------------------------------------------- corpus

def stdlib_dir() -> str:
    for cand in (sysconfig.get_paths().get("stdlib"), os.path.dirname(os.__file__),
                 os.path.dirname(json.__file__.rstrip(os.sep).rsplit(os.sep, 1)[0] + os.sep)):
        if cand and os.path.isdir(cand) and len([f for f in os.listdir(cand) if f.endswith(".py")]) >= 50:
            return cand
    fail("cannot locate the Python standard library source directory")


def read_ascii(path: str) -> str:
    with open(path, "rb") as fh:
        text = fh.read().decode("utf-8", "replace")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "".join(ch if ord(ch) < 128 else "?" for ch in text)


def corpus():
    root = stdlib_dir()
    files = sorted(f for f in os.listdir(root) if f.endswith(".py") and os.path.isfile(os.path.join(root, f)))
    if len(files) < 80:  # unusual layout: also take one level of packages
        files = sorted(set(files) | {os.path.join(d, f) for d in os.listdir(root) if os.path.isdir(os.path.join(root, d))
                                     for f in os.listdir(os.path.join(root, d)) if f.endswith(".py")})
    sizes = {f: os.path.getsize(os.path.join(root, f)) for f in files}
    mid = [f for f in files if UNIT_MIN <= sizes[f] <= UNIT_MAX]
    if len(mid) < 4 * N_UNITS:
        mid = sorted(files, key=lambda f: (abs(sizes[f] - 20_000), f))[:4 * N_UNITS]
        mid.sort()
    # Every other mid-sized file is a candidate; alternate them between the two splits.
    val = mid[1::4][:N_UNITS]
    hold = mid[3::4][:N_UNITS]
    held = set(val) | set(hold)
    train_parts, total = [], 0
    for f in files:
        if f in held or total >= TRAIN_CHARS:
            continue
        t = read_ascii(os.path.join(root, f))
        train_parts.append(t)
        total += len(t)
    train = "\n".join(train_parts)[:TRAIN_CHARS]
    unit = lambda f: read_ascii(os.path.join(root, f))[:UNIT_CHARS]
    assert not (set(val) & set(hold)), "split overlap"
    return train, {f: unit(f) for f in val}, {f: unit(f) for f in hold}, root


# ---------------------------------------------------------------- checks

def static_check(path: str) -> None:
    tree = ast.parse(open(path).read(), path)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            mods = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            mods = [node.module or ""] if node.level == 0 else ["<relative>"]
        else:
            mods = []
        for m in mods:
            if m.split(".")[0] not in ALLOWED_IMPORTS:
                fail(f"import of '{m}' is not allowed (numpy and a small set of pure stdlib modules only)")
        if isinstance(node, ast.Name) and node.id in BANNED_NAMES:
            fail(f"use of '{node.id}' is not allowed")
        if isinstance(node, ast.Attribute) and (node.attr in BANNED_ATTRS or node.attr.startswith("__")):
            fail(f"attribute '.{node.attr}' is not allowed (no file, module or dunder access)")


def alarm(seconds: float) -> None:
    signal.setitimer(signal.ITIMER_REAL, max(seconds, 0.01))


def on_alarm(signum, frame):
    raise Overrun()


class Scorer:
    def __init__(self, mod, model, deadline: float):
        self.mod, self.model, self.deadline = mod, model, deadline

    def probs(self, text: str) -> np.ndarray:
        left = self.deadline - time.time()
        if left <= 0:
            fail(f"scoring exceeded {SCORE_BUDGET_S:.0f} s")
        alarm(left)
        try:
            p = self.mod.predict(self.model, text)
        except Overrun:
            fail(f"scoring exceeded {SCORE_BUDGET_S:.0f} s")
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
        p = np.asarray(p, dtype=np.float64)
        if p.shape != (len(text), V):
            fail(f"predict must return shape ({len(text)}, {V}), got {p.shape}")
        if not np.all(np.isfinite(p)) or p.min() < 0:
            fail("probabilities must be finite and non-negative")
        err = np.abs(p.sum(axis=1) - 1.0).max()
        if err > 1e-6:
            fail(f"each row must sum to 1 (worst row off by {err:.3g})")
        return p

    def bits(self, text: str, p: np.ndarray | None = None) -> float:
        p = self.probs(text) if p is None else p
        codes = np.frombuffer(text.encode("ascii"), dtype=np.uint8)
        q = p[np.arange(len(text)), codes]
        if q.min() <= 0:
            fail("a character that occurs was given probability 0")
        return float(-np.log2(q).mean())


def causality_check(sc: Scorer, text: str, p_full: np.ndarray, other: str, rng) -> None:
    """Row k must depend only on text[:k]: replace text[k:] and compare rows 0..k."""
    for k in sorted(rng.choice(np.arange(50, len(text) - 50), size=3, replace=False)):
        alt = text[:k] + other[:300]
        if alt[k] == text[k]:
            alt = text[:k] + chr((ord(text[k]) + 1) % 128) + other[:299]
        p_alt = sc.probs(alt)
        diff = np.abs(p_alt[:k + 1] - p_full[:k + 1]).max()
        if diff > 1e-6:
            fail(f"predict is not causal: rows up to {k} changed by {diff:.3g} when only text[{k}:] changed")


# ---------------------------------------------------------------- main

def references(train: str, units: dict) -> dict:
    import gzip
    import lzma
    out = {"gzip -9": [], "xz -9": [], "xz -9 primed with train": []}
    xz = lambda b: len(lzma.compress(b, preset=9))
    tb = train.encode()
    base = xz(tb)
    for t in units.values():
        b = t.encode()
        out["gzip -9"].append(8 * len(gzip.compress(b, 9, mtime=0)) / len(b))
        out["xz -9"].append(8 * xz(b) / len(b))
        out["xz -9 primed with train"].append(8 * (xz(tb + b) - base) / len(b))
    return {k: round(float(np.mean(v)), 4) for k, v in out.items()}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--split", choices=["train", "holdout"], default="train")
    parser.add_argument("--references", action="store_true")
    args = parser.parse_args()
    started = time.time()
    train, val, hold, root = corpus()
    units = val if args.split == "train" else hold
    if args.references:
        print(json.dumps(references(train, units)))
        return

    static_check("model.py")
    sys.path.insert(0, ".")
    import model as mod  # noqa: E402
    for fn in ("train", "predict"):
        if not callable(getattr(mod, fn, None)):
            fail(f"model.py must define {fn}()")

    signal.signal(signal.SIGALRM, on_alarm)
    t0 = time.time()
    alarm(1.5 * BUDGET_S + 1)
    try:
        model = mod.train(train, BUDGET_S, SEED)
    except Overrun:
        fail(f"train() overran 1.5x its {BUDGET_S:.0f} s budget")
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
    train_s = time.time() - t0
    if train_s > 1.5 * BUDGET_S:
        fail(f"train() took {train_s:.1f} s, over 1.5x its {BUDGET_S:.0f} s budget")

    t1 = time.time()
    sc = Scorer(mod, model, t1 + SCORE_BUDGET_S)
    names = list(units)
    first = units[names[0]]
    p_first = sc.probs(first)
    causality_check(sc, first, p_first, units[names[1]], np.random.default_rng(1234))
    scores = {}
    for i, name in enumerate(names):
        b = sc.bits(units[name], p_first if i == 0 else None)
        if not (math.isfinite(b) and b > 0):
            fail(f"bits per char on {name} is {b}")
        scores[name.removesuffix(".py")] = b
    again = sc.bits(first)
    if abs(again - scores[names[0].removesuffix(".py")]) > 1e-9:
        fail("predict is not stateless: scoring the same text twice gave different results")
    score_s = time.time() - t1

    print(json.dumps({"score": float(np.mean(list(scores.values()))), "units": scores, "info": {
        "train_s": round(train_s, 2), "score_s": round(score_s, 2), "budget_s": BUDGET_S,
        "train_chars": len(train), "unit_chars": UNIT_CHARS, "total_s": round(time.time() - started, 2)}}))


if __name__ == "__main__":
    main()
