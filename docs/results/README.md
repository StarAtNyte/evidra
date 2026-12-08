# Results

Real Evidra runs on small, CPU-only challenges. Every number was measured on this repo's
evaluators. Claims are checked on data that neither the search nor the gates saw.

## Online bin packing (Weibull 3/45, capacity 100), `examples/binpack`

Metric: % bins above the L1 lower bound (lower is better). Train is 120 instances of n=1000;
the hidden holdout is 100 × n=1000 plus 5 × n=5000.

| Arm (40 attempts evolve, 30 control) | train | holdout | spend |
|---|---|---|---|
| best fit (baseline) | 4.542 | 4.632 | — |
| independent sampling (control arm) | 4.178 | 4.275 | $1.3 |
| ab-WorstFit a=1, b=21 ([Herrmann & Pallez 2025](https://arxiv.org/html/2510.27353)), rediscovered by Evidra at attempt 2 | 3.696 | 3.747 | — |
| **Evidra evolve champion p0031** | **3.609** | **3.681** | $2.9 |

Independent confirmation on fresh seeds (`binpack_confirm.py`):

| fresh set | ab-WorstFit | p0031 | difference (95% CI) |
|---|---|---|---|
| 300 × n=1000 | 3.762 | **3.717** | +0.046 ± 0.031, significant |
| 20 × n=5000 | 2.952 | 2.985 | −0.032 ± 0.040, inconclusive |

The champion is `binpack_deadbin_ss_heuristic.py`. It combines three rules:
- the ab-WorstFit thresholds;
- a Sum-of-Squares gap-balancing term (after Csirik et al.) over the visible open bins;
- a new **dead-bin tier**: small items go best-fit into bins whose remaining space can no
  longer take a typical item, rather than eroding a usable bin.

**Verdict:** a small, statistically real improvement over the 2025 heuristic at n=1000 that
does not carry over to n=5000. It is a modest, scale-dependent advance, not a general one.

What the run taught us about the harness (all now fixed):
- 20 evaluation units were too few. The paired gate correctly refused three "improvements"
  that a 200-instance check showed were noise.
- Agents re-proposed the same change from the same parent; prompts now list what has
  already been tried from that parent.
- The control arm found essentially nothing (best 4.178). Evolve plus literature cards
  clearly beat independent sampling on this task (paired, 18 of 20 units in the first run).

## Circle packing, n=26 (sum of radii), `examples/circlepack`

| | sum of radii |
|---|---|
| grid baseline | 2.1667 |
| Evidra, 20 attempts, cold restarts | 2.6306 |
| AlphaEvolve (2025) | 2.63586 |
| best known (ShinkaEvolve / ThetaEvolve 2025) | 2.635983 |

Every attempt plateaued around 2.626–2.631, because each program restarted its optimizer
from scratch under a 60 s budget. Incumbent carry-over (`"carry"`) was added in response.

**With carry-over, Evidra reached 2.6359830848 at attempt 10, for $0.76 of agent spend.** This
matches the best-known 2.635983084917… to about 1e-10. The remaining difference is a
deliberate 3e-12 safety margin, and the result is above AlphaEvolve's 2.63586.
- The packing (`circlepack26_solution.json`) passes an exact rational-arithmetic check: no
  overlaps, no wall violations, minimum gap +6e-12. It does not rely on the checker's 1e-9
  tolerance.
- The winning program (`circlepack26_p0010.py`) came from a Haiku crossover. It combines a
  literature card (SRP: perturb, normalized-gradient relaxation, then an L-BFGS-B polish) with
  a lattice-initialization lineage, continuing from its parent's carried solution (2.63429).

| | sum of radii | attempts | spend |
|---|---|---|---|
| Evidra, cold restarts | 2.630624 | 20 | $1.20 |
| **Evidra, carry-over + director** | **2.635983085** | **10** | **$0.76** |
| AlphaEvolve 2025 | 2.63586 | — | — |
| best known 2025 | 2.635983085 | — | — |

## Single-core SGEMM, sizes up to 256, `examples/matmul`

Score: geometric-mean speedup over a fixed i-k-j reference kernel, timed interleaved on the
same pinned core, so machine load cancels out. The naive baseline is 0.13×, and single-thread
OpenBLAS via numpy is 2.59×.

Evidra reached **3.64× at attempt 14** (`matmul_p0014_kernel.c`; about $1.5 of agent spend).
That attempt was a Haiku explore attempt on literature cards: packing, register tiling, AVX2
FMA micro-kernel and edge handling.

**Head-to-head check against OpenBLAS:** same pinned core, interleaved, min of 7, compiled
`-O3 -march=native`. Single-thread `OPENBLAS_NUM_THREADS=1`:

| shapes | Evidra kernel vs OpenBLAS sgemm (via numpy) |
|---|---|
| 7 train shapes (64–256) | 1.06–1.10× |
| 5 holdout shapes (never seen by the search) | 1.02–1.09× |
| geometric mean, all 12 | **1.061×** |
| 512³ (outside the task's range) | 0.91× |

**Verdict:** on this CPU (i7-13620H), for single-thread matrices up to 256, the evolved kernel
is about 6% faster than OpenBLAS, holdout shapes included. numpy's ~1 µs call overhead flatters
the smallest shapes, but the 128–256 shapes, where overhead is negligible, still show 1.03–1.07×.
OpenBLAS stays ahead on large matrices. The result is real but narrow: small matrices on one core.

## Character-level language modelling in numpy (20 s CPU training budget), `examples/charlm`

Metric: bits per character, lower is better. The training text is about 1.5 MB of Python
standard-library source. Validation and holdout are 12 files each, disjoint from training. The
evaluator computes the bits itself from normalized, causal per-position distributions.

| bits/char | validation | holdout | fresh: 12 numpy source files (never in any split) |
|---|---|---|---|
| baseline (order-3 Kneser-Ney) | 2.529 | 2.812 | 3.008 |
| gzip -9 | 2.878 | 2.612 | 2.590 |
| xz -9 primed with the training text | 1.921 | 1.795 | 1.960 |
| **Evidra champion p0021** | **1.586** | **1.522** | **1.653** |

Evidra reached this in 21 attempts for $1.82, mostly Haiku-routed. The model
(`charlm_p0021_model.py`) is a learned logit-linear mixture (product of experts) over:
- sparse modified Kneser-Ney orders 0–8 with count-confidence shrinkage;
- a match model;
- within-file adaptive caches that use the global KN estimate as a Dirichlet prior;
- an identifier-prefix cache;
- a 9-gram corpus match model;
- dynamic evaluation (online updates of the mixer weights while scoring).

Three of its lineage steps tested **director hypotheses**:
- h01: dynamic evaluation;
- h02: Dirichlet-prior caches;
- h05: an identifier-token cache.

**Verdict:** under a 20-second numpy budget, it beats xz primed with the same training text
by about 0.3 bits/char on validation, holdout and an unseen codebase. It is a strong
classical-plus-learned compressor-style model. It is not compared here to PAQ or cmix, which
use far more compute.

### Follow-up: seeded mixed-scale campaign, bin packing (a negative result)

This campaign started from the n=1000 champion, used the mixed-scale evaluation (train: n=1000
and n=5000; holdout adds n=10000), and had a steering note naming the large-instance weakness.
It ran 36 attempts for $6.27 and produced **no new champion**.

| holdout bins over L1 bound, % | n=1000 | n=5000 | n=10000 |
|---|---|---|---|
| ab-WorstFit a=1 b=21 (2025) | 3.743 | **3.013** | 2.957 |
| seed (p0031 from the first run) | **3.694** | 3.050 | 2.982 |
| best attempt p0036 (windowed SS + worst fit) | **3.694** | 3.050 | **2.945** |

- The best attempt beats ab-WorstFit at n=1000 and n=10000, but still loses at n=5000.
- Its training gain (−0.006) did not clear the paired gate, so the champion did not change.
- The director tested 6 hypotheses; 5 were refuted, each with a valid implementation.
- **Lesson:** the seed sits on a plateau that single edits do not escape. Beating ab-WorstFit
  at every scale stays open.
- The director had kept writing new agendas faster than explore attempts could test them
  (20 hypotheses, 14 untested). It now waits until the open agenda is mostly tested.

### Follow-up 2: a structural-redesign campaign, checked on fresh seeds

This campaign allowed whole redesigns: 45% of attempts were exploratory and constant tweaks
were steered against. It ran 36 attempts for $6.63 with no gated champion. The two best
attempts were checked on fresh seeds at every scale with `binpack_confirm.py`. Values are
improvement over ab-WorstFit in percentage points of excess bins, mean ± 95% CI:

| | 300 × n=1000 | 40 × n=5000 | 12 × n=10000 |
|---|---|---|---|
| p0036 (follow-up 1's best) | +0.053 ± 0.031 | −0.025 ± 0.030 | **−0.056 ± 0.026** |
| p0032: Weibull-derived adaptive dead-zone threshold | +0.116 ± 0.034 | −0.034 ± 0.037 | **−0.120 ± 0.059** |
| **p0034: regime switch** (evolved rule, then ab-WorstFit after 1000 items) | **+0.118 ± 0.034** | +0.008 ± 0.026 | −0.004 ± 0.029 |

- **p0034** (`binpack_regime_switch_p0034.py`) is significantly better than ab-WorstFit at
  n=1000 and statistically tied at n=5000 and n=10000. It never loses significantly, but it ties
  at scale by construction, since after 1000 items it *is* ab-WorstFit. So it is not a new
  large-scale algorithm.
- The fresh seeds also reversed one holdout finding. p0036's n=10000 holdout win (4 instances)
  is a significant **loss** on 12 fresh instances. This is why every claim here is re-checked.
- **Verdict:** ab-WorstFit remains the best rule we know of for large instances on this
  distribution. Evidra's evolved rules beat it only during the first ~1000 items.

### Circle packing, n=32

The same task with N=32 (the other size AlphaEvolve reported), 14 attempts, **$0.86**:

| | sum of radii |
|---|---|
| AlphaEvolve 2025 | 2.937944 |
| best known (Packomania csqv; also AlphaEvolve v2, CodeEvolve, FICO Xpress) | 2.939572771205 |
| **Evidra p0009** (`circlepack32_solution.json`) | **2.9395727712062625** |

- **Valid as is:** the packing passes an exact rational-arithmetic check with no shrinking.
- **A match, not a new record:** it agrees with the record to 12 digits, and the 1.3e-12
  excess is within the published 12-decimal rounding.
- **Lineage:** Haiku did most of the work: penalty continuation, then an elite pool with basin
  hopping, then lattice-template starts. Opus contributed one crossover. Every step carried the
  incumbent forward.
- **Records for n ≤ 40 are probably optimal.** Matching them shows the method finds optima
  cheaply. Beating them is likely impossible.

## First autocorrelation inequality (upper bound on C1), `examples/autocorr`, a negative result

The score is exact for step functions: 2N·max(h⊛h)/(Σh)², lower is better. The run started from
the constant function (2.0) and took 24 attempts for $1.60.

| | upper bound on C1 |
|---|---|
| Matolcsi–Vinuesa 2010 | 1.50992 |
| AlphaEvolve 2025 | 1.5053 |
| TTT-Discover 2026 | 1.50286 |
| best known (late 2026, 262,144 steps) | ≈1.50266 |
| **Evidra p0023** (32,768 steps) | **1.513809** |

- **Fast start, then a plateau:** 2.0 → 1.5147 in one attempt. After attempt 7, the score crept
  from 1.513817 to only 1.513809.
- **The director's agenda worked as intended:** three hypotheses were supported, all of them
  optimizer changes (sequential LP, an inequality-correct polish, an augmented Lagrangian on
  the epigraph form). Each produced a champion, but only within the same basin.
- **Why it stalled:** carry-over polishes one basin. Every attempt inherited the incumbent's
  heights, so no attempt explored a different basin. The two fresh-basin hypotheses (h03, h08)
  were still untested when the budget ran out. Carry-over is right for polishing (it reached
  the circle-packing optima) but wrong for this landscape. The good constructions here are
  highly irregular, and they come from many independent long runs.

**Continuation with fresh-basin explore attempts** (20 more attempts, $1.32, total $2.92). This
added `search.freshExplore`, where half of the explore attempts start without the carried state.
It **did not help**:
- Seven fresh attempts reached 1.5169–1.5779 within one 90-second evaluation each. All were worse
  than the incumbent, which had accumulated about 30 evaluations of polishing.
- Rank-weighted parent sampling then never picked a fresh lineage to continue.
- The incumbent moved from 1.513809 to 1.5138085.

Two weaknesses of Evidra this exposed, both still open:
1. **New lineages get no protected time.** A fresh basin is judged against an incumbent with 30×
   more compute behind it. It would need a few guaranteed refine steps (an age- or
   compute-matched comparison, as in age-layered population search) before competing.
2. **Tiny gains hide a stall.** Gains of 1e-9 count as new champions, so the router's stall
   detector never fires and everything stays on the cheapest model. Champions need a minimum
   meaningful improvement.

The record constructions (≈1.50266) use 262,144 steps and long dedicated optimization runs.
One-minute single-core evaluations are not the right budget for this problem.

**After both fixes** (protected fresh lineages; micro-gains no longer count as progress), 11 more
attempts for $2.92 (total $5.84), stopped at attempt 55:
- The stall detector fired and the router started using **Opus**.
- **Two fresh-basin attempts in a row became champion,** the first real movement since attempt 7:
  - p0054 (Opus): a 40-second batched multistart at N=208, then upsampling and polish → 1.51134.
  - p0055 (Haiku, refining that idea): a shorter multistart, then upsampling 208 → 416 → 832
    with an augmented Lagrangian → **1.510378**.
- The bound was checked by direct convolution, without FFT: 1.5103782624704598, with 832 steps
  (`autocorr_p0055_heights.b64`).

| | upper bound on C1 |
|---|---|
| Matolcsi–Vinuesa 2010 | 1.50992 |
| **Evidra p0055** (832 steps, $5.84) | **1.510378** |
| AlphaEvolve 2025 | 1.5053 |
| best known (late 2026) | ≈1.50266 |

**Verdict:** the fixes worked as designed. A fresh basin beat 30 generations of polishing, and the
bound fell by 0.0034. But 1.5104 is still short of the 2010 bound, let alone current records.
The construction is small (832 steps against the record's 262,144), and the campaign stopped
while still improving.
