# Resuming on another machine

State lives in each run's `.evidra/` directory, which is not in git. What is needed to continue
is in the repo:

```bash
git clone … && cd evidra && git checkout lean-core && npm ci && npm test
ln -s "$PWD/dist/cli.js" ~/.local/bin/evidra   # or: npm link
```

Requirements: Node ≥ 22, Python 3 with numpy, `bwrap` (bubblewrap) for the sandbox, and the
`claude` CLI logged in.

## Autocorrelation C1: continue from the best construction (1.510378, 832 steps)

```bash
evidra init ~/runs/autocorr --example autocorr
cp docs/results/autocorr_p0055_construct.py ~/runs/autocorr/construct.py
cp docs/results/autocorr_p0055_heights.b64  ~/runs/autocorr/heights.b64   # carried state for the seed
evidra research ~/runs/autocorr            # optional literature review, about $0.3
evidra run ~/runs/autocorr -n 30 -j 1 --budget 8 --detach
evidra gui ~/runs/autocorr                 # steer the run from the composer (paste the note below)
```

The seed's heights are the carried state, so the first attempts continue from 1.510378. The
example now allows about 180 s per evaluation; it was 90 s.

Steering used at the end of the last session:

> Targets, lower is better: champion 1.510378 (832 steps). Matolcsi–Vinuesa 2010: 1.50992.
> AlphaEvolve 2025: 1.5053. Best known: ~1.50266 (262,144 steps). The gap is mostly
> resolution and accumulated optimization: the records use 100–300× more steps. Compute
> accumulates through heights.b64, so a lineage should grow N across generations (upsample
> ×2–×4 per generation and polish) instead of restarting at small N. A fresh-basin attempt is
> only worth it if its small-N basin beats the champion downsampled to the same N.

## Other results to build on

See `docs/results/README.md`: circle packing n=26 and n=32 (best known matched), single-core
SGEMM, char-level LM, bin packing. Each has its champion program and a verification script.

## Known open issues (found by review, not yet fixed)

With `-j` above 1, two things are only counted once an attempt finishes:
- **Extra protected refines:** a young fresh lineage can get up to `freshRefines + j − 1` refines
  (`youngFreshLineage`).
- **Repeated hypothesis tests:** attempts running at the same time can all test the same
  hypothesis (`nextHypothesis`).

The fix for both is to track running attempts per `freshRoot` and per hypothesis. Neither
matters with `-j 1`.
