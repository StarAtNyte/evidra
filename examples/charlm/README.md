# Character-level language modelling of Python source

Build the best character-level language model you can in pure numpy. It trains for a fixed
20 seconds of wall clock on one CPU core, on about 1.5 MB of Python source code, and is then
scored on other, unseen Python source files.

## Contract

`model.py` must define two functions:

```python
def train(text: str, budget_s: float, seed: int) -> object: ...
def predict(model, text: str) -> np.ndarray: ...
```

- `train` receives the training text (about 1.5 million characters), the training budget in
  seconds (20) and a seed. It returns any Python object. Read the clock yourself with
  `time.time()` and stop in time: going past 1.5 × `budget_s` makes the program invalid.
- `predict` receives one unseen file (a few thousand characters) and returns an array of shape
  `(len(text), 256)`. Row `i` is your probability distribution over `ord(text[i])` given only
  `text[:i]`; row 0 sees an empty context. Every row must be finite, non-negative and sum to 1.
- The score of a file is the mean of `-log2 p[i, ord(text[i])]` over its characters, i.e. bits
  per character. The task score is the mean over the files. Lower is better.
- `predict` must be causal: row `i` may not depend on `text[i]` or anything after it. It must
  also be stateless across calls: predicting the same text twice must give the same result.
  Adapting to the file *within* one call (caches, online updates, dynamic evaluation) is fine,
  as long as row `i` only uses `text[:i]`.
- All `predict` calls together have about 25 seconds, roughly 2 ms per character. Batch the
  work (vectorise over positions, or run a recurrent model in a tight loop).
- All text is ASCII; non-ASCII characters were replaced by `?` and line endings are `\n`.
  Codes 128 to 255 never occur, but they are part of the alphabet.

## Rules

- numpy and pure standard-library modules only (`math`, `collections`, `itertools`,
  `functools`, `heapq`, `bisect`, `array`, `random`, `time`, `re`, `struct`, `typing`,
  `dataclasses`, and the like). No file, network, OS, subprocess or module-introspection
  access: no `open`, `eval`, `exec`, `getattr`, `__import__`, dunder attributes or
  `np.load`-style I/O. All knowledge must come from the training text passed to `train`.
- Single thread, about 2 GB of memory in total.
- Deterministic given the seed.

## Baseline

An interpolated Kneser–Ney character n-gram with up to 3 characters of context. It is pure
counting, trains in about a second and leaves almost all of the budget unused.

| Reference (validation files) | bits/char |
|---|---|
| order-3 Kneser–Ney baseline (`model.py`) | 2.529 |
| gzip -9, each file alone | 2.878 |
| xz -9, each file alone | 2.937 |
| xz -9, primed with the training text | 1.921 |

The primed xz number is a general-purpose compressor that sees the training text first. A good
model should beat it clearly.

## Ideas

- Higher orders with better smoothing: modified Kneser–Ney (three discounts), PPM with
  escape-method choices (PPMC, PPMD, PPM*, SEE), hashed contexts to fit long orders in memory.
- Within-file adaptation: cache models, recency weighting, identifier and indentation models,
  dynamic evaluation of a neural model.
- Context mixing: logistic mixing of many predictors (orders, word-level and
  column/indentation contexts, bracket depth), learned mixing weights, secondary estimation.
- Learned interpolation weights tuned on a held-out slice of the training text.
- Small neural models with hand-written backprop: an MLP over embedded context characters,
  a GRU or LSTM trained with truncated BPTT, mixed with n-gram predictions. 20 s on one core
  is enough for a few million parameter updates if the code is vectorised.
- Ensembles and mixtures of all of the above.
