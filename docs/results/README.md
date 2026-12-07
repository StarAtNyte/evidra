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
from scratch under a 60 s budget. Incumbent carry-over (`"carry"`) was added in response;
see the next run below.
